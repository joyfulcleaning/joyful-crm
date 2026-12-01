import { prisma } from './prisma'
import { logAudit } from './audit'
import { type ToolResult, fail, isYmd, num, ok, ymd } from './assistant-common'
import type { WriteContext } from './assistant-write'
import {
  LOAN_INTEREST_CATEGORY,
  findLikelyDuplicateExpenses,
  parseDay,
  parseSplit,
  recordLoanPayment,
  renameInterestExpenses,
  summarizeLoan,
  toPaymentMethod,
  updateLoanPayment,
} from './loans'

/**
 * Loan tools for the ChatGPT connector.
 *
 * The accounting rule they protect: only the interest of a loan payment is an
 * expense; the principal lowers the loan balance. The interest is stored as a
 * linked "Loan Interest" expense, so the P&L (business_summary, list_expenses,
 * the web reports) picks it up with no special handling.
 *
 * Moving a payment that was logged whole as an expense goes through
 * reclassify_expense_to_loan_payment, which turns that same expense row into
 * the interest — never a second record — so nothing is counted twice.
 * record_loan_payment refuses to create a payment when such an expense exists.
 */

const PAYMENT_METHODS = ['cash', 'zelle', 'venmo', 'paypal', 'cashapp', 'check', 'ach', 'card', 'credit_card', 'eft']
const money = (n: number) => Number(n.toFixed(2))

async function audit(ctx: WriteContext, action: 'create' | 'update' | 'delete', entity: string, entityId: string | null, details: Record<string, unknown>) {
  await logAudit(ctx.actor, action, entity, entityId, { via: 'assistant', assistant: ctx.clientName, ...details })
}

function needsConfirmation(summary: string, preview: Record<string, unknown>): ToolResult {
  return ok({
    confirmationRequired: true,
    summary,
    preview,
    howToProceed: 'Read this back to the user, then call the same tool again with confirm: true.',
  })
}

type Summarized = ReturnType<typeof summarizeLoan>

function loanView(l: Summarized, includePayments: boolean, expenseNumbers: Map<string, number>) {
  return {
    id: l.id,
    name: l.name,
    lender: l.lender,
    status: l.status,
    openingBalance: l.openingBalance,
    openingDate: ymd(l.openingDate),
    interestRate: l.interestRate,
    monthlyPayment: l.monthlyPayment,
    currentBalance: l.currentBalance,
    totals: { payments: l.payments.length, totalPaid: l.totalPaid, interestPaid: l.interestPaid, principalPaid: l.principalPaid },
    notes: l.notes,
    ...(includePayments && {
      payments: l.payments.map(p => ({
        id: p.id,
        date: ymd(p.paymentDate),
        amount: p.amount,
        interest: p.interest,
        principal: p.principal,
        balanceAfter: p.balanceAfter,
        paymentMethod: p.paymentMethod,
        notes: p.notes,
        interestExpenseNumber: p.expenseId ? expenseNumbers.get(p.expenseId) ?? null : null,
      })),
    }),
  }
}

async function loadLoan(loanId: string) {
  const loan = await prisma.loan.findUnique({ where: { id: loanId }, include: { payments: true } })
  return loan ? summarizeLoan(loan) : null
}

async function expenseNumbersFor(loans: Summarized[]) {
  const ids = loans.flatMap(l => l.payments.map(p => p.expenseId)).filter((x): x is string => !!x)
  const rows = ids.length ? await prisma.expense.findMany({ where: { id: { in: ids } }, select: { id: true, expenseNumber: true } }) : []
  return new Map(rows.map(r => [r.id, r.expenseNumber]))
}

/** Finds an expense by id or by the number shown in the CRM (#635). */
async function findExpense(args: { expenseId?: unknown; expenseNumber?: unknown }) {
  if (typeof args.expenseId === 'string') {
    return prisma.expense.findUnique({ where: { id: args.expenseId }, include: { loanPayment: { select: { id: true, loanId: true } }, payrollRecord: { select: { id: true } } } })
  }
  const n = typeof args.expenseNumber === 'number' ? args.expenseNumber : Number(String(args.expenseNumber ?? '').replace('#', ''))
  if (!Number.isInteger(n) || n <= 0) return null
  return prisma.expense.findFirst({ where: { expenseNumber: n }, include: { loanPayment: { select: { id: true, loanId: true } }, payrollRecord: { select: { id: true } } } })
}

function readSplit(args: Record<string, unknown>) {
  return parseSplit({ amount: args.amount, interest: args.interest, principal: args.principal })
}

// ─────────────────────────────────────────────
// Reads
// ─────────────────────────────────────────────

export async function listLoans(args: { loanId?: unknown; status?: unknown; includePayments?: unknown }): Promise<ToolResult> {
  const where: Record<string, unknown> = {}
  if (typeof args.loanId === 'string') where.id = args.loanId
  if (args.status === 'active' || args.status === 'paid_off') where.status = args.status
  const rows = await prisma.loan.findMany({ where, include: { payments: true }, orderBy: [{ status: 'asc' }, { createdAt: 'asc' }] })
  const loans = rows.map(summarizeLoan)
  const numbers = await expenseNumbersFor(loans)
  const includePayments = args.includePayments !== false
  const active = loans.filter(l => l.status === 'active')
  return ok({
    // Balance-sheet view: what is still owed is a liability, not an expense.
    liabilities: {
      totalOwed: money(active.reduce((s, l) => s + l.currentBalance, 0)),
      activeLoans: active.length,
    },
    accountingRule: `Only interest is an expense (category "${LOAN_INTEREST_CATEGORY}"). Principal reduces the loan balance.`,
    loans: loans.map(l => loanView(l, includePayments, numbers)),
  })
}

// ─────────────────────────────────────────────
// Loans
// ─────────────────────────────────────────────

export async function createLoan(
  ctx: WriteContext,
  args: { name?: unknown; lender?: unknown; openingBalance?: unknown; openingDate?: unknown; interestRate?: unknown; monthlyPayment?: unknown; notes?: unknown },
): Promise<ToolResult> {
  if (typeof args.name !== 'string' || !args.name.trim()) return fail('name is required (e.g. "Chase Auto — RAV4")')
  if (typeof args.openingBalance !== 'number' || !(args.openingBalance >= 0)) {
    return fail('openingBalance is required: the principal owed right before the first payment you will record on this loan')
  }
  if (!isYmd(args.openingDate)) return fail('openingDate is required (YYYY-MM-DD): the date openingBalance is as of')

  const loan = await prisma.loan.create({
    data: {
      name: args.name.trim(),
      lender: typeof args.lender === 'string' && args.lender.trim() ? args.lender.trim() : null,
      openingBalance: args.openingBalance,
      openingDate: parseDay(args.openingDate)!,
      interestRate: typeof args.interestRate === 'number' && args.interestRate >= 0 ? args.interestRate : null,
      monthlyPayment: typeof args.monthlyPayment === 'number' && args.monthlyPayment > 0 ? args.monthlyPayment : null,
      notes: typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null,
    },
    include: { payments: true },
  })
  await audit(ctx, 'create', 'loan', loan.id, { name: loan.name, openingBalance: args.openingBalance })
  return ok({ created: true, loan: loanView(summarizeLoan(loan), false, new Map()) })
}

export async function updateLoan(
  ctx: WriteContext,
  args: { loanId?: unknown; name?: unknown; lender?: unknown; openingBalance?: unknown; openingDate?: unknown; interestRate?: unknown; monthlyPayment?: unknown; status?: unknown; notes?: unknown },
): Promise<ToolResult> {
  if (typeof args.loanId !== 'string') return fail('loanId is required — use list_loans first')
  const before = await prisma.loan.findUnique({ where: { id: args.loanId } })
  if (!before) return fail(`No loan with id ${args.loanId}`)

  const data: Record<string, unknown> = {}
  if (args.name !== undefined) {
    if (typeof args.name !== 'string' || !args.name.trim()) return fail('name cannot be empty')
    data.name = args.name.trim()
  }
  if (args.lender !== undefined) data.lender = typeof args.lender === 'string' && args.lender.trim() ? args.lender.trim() : null
  if (args.openingBalance !== undefined) {
    if (typeof args.openingBalance !== 'number' || args.openingBalance < 0) return fail('openingBalance must be a number ≥ 0')
    data.openingBalance = args.openingBalance
  }
  if (args.openingDate !== undefined) {
    if (!isYmd(args.openingDate)) return fail('openingDate must be YYYY-MM-DD')
    data.openingDate = parseDay(args.openingDate)
  }
  if (args.interestRate !== undefined) data.interestRate = typeof args.interestRate === 'number' && args.interestRate >= 0 ? args.interestRate : null
  if (args.monthlyPayment !== undefined) data.monthlyPayment = typeof args.monthlyPayment === 'number' && args.monthlyPayment > 0 ? args.monthlyPayment : null
  if (args.status !== undefined) {
    if (args.status !== 'active' && args.status !== 'paid_off') return fail('status must be "active" or "paid_off"')
    data.status = args.status
  }
  if (args.notes !== undefined) data.notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null
  if (Object.keys(data).length === 0) return fail('Nothing to change')

  await prisma.$transaction(async tx => {
    const updated = await tx.loan.update({ where: { id: before.id }, data })
    if (updated.name !== before.name || updated.lender !== before.lender) await renameInterestExpenses(tx, before.id)
  })
  await audit(ctx, 'update', 'loan', before.id, {
    name: before.name,
    before: { openingBalance: num(before.openingBalance), openingDate: ymd(before.openingDate), status: before.status },
    changes: data,
  })
  const fresh = await loadLoan(before.id)
  return ok({ updated: true, loan: loanView(fresh!, false, new Map()) })
}

// ─────────────────────────────────────────────
// Payments
// ─────────────────────────────────────────────

export async function recordLoanPaymentTool(
  ctx: WriteContext,
  args: { loanId?: unknown; paymentDate?: unknown; amount?: unknown; interest?: unknown; principal?: unknown; paymentMethod?: unknown; notes?: unknown; allowDuplicate?: unknown; confirm?: unknown },
): Promise<ToolResult> {
  if (typeof args.loanId !== 'string') return fail('loanId is required — use list_loans first')
  if (!isYmd(args.paymentDate)) return fail('paymentDate is required (YYYY-MM-DD)')
  const split = readSplit(args)
  if ('error' in split) return fail(split.error)
  if (args.paymentMethod !== undefined && !toPaymentMethod(args.paymentMethod)) return fail(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`)

  const loan = await loadLoan(args.loanId)
  if (!loan) return fail(`No loan with id ${args.loanId}`)
  const paymentDate = parseDay(args.paymentDate)!

  // The same payment already logged the old way: recording it again here would
  // count it twice. It has to be reclassified instead.
  const duplicates = await findLikelyDuplicateExpenses(paymentDate, split.amount)
  const samePayment = loan.payments.filter(p => ymd(p.paymentDate) === args.paymentDate && p.amount === split.amount)
  if ((duplicates.length || samePayment.length) && args.allowDuplicate !== true) {
    return fail(
      [
        duplicates.length
          ? `This payment looks already logged as expense ${duplicates.map(d => `#${d.number} (${d.date}, $${d.amount.toFixed(2)}, "${d.description}")`).join(', ')}. Use reclassify_expense_to_loan_payment on that expense instead, so it is not counted twice.`
          : '',
        samePayment.length ? `This loan already has a ${args.paymentDate} payment of $${split.amount.toFixed(2)}.` : '',
        'If it really is a separate payment, call again with allowDuplicate: true.',
      ].filter(Boolean).join(' '),
    )
  }

  const balanceAfter = money(loan.currentBalance - split.principal)
  if (args.confirm !== true) {
    return needsConfirmation(
      `Record a $${split.amount.toFixed(2)} payment on ${loan.name} for ${args.paymentDate}: $${split.interest.toFixed(2)} interest (expense) and $${split.principal.toFixed(2)} principal (lowers the balance to $${balanceAfter.toFixed(2)}).`,
      { loan: loan.name, date: args.paymentDate, ...split, newInterestExpense: split.interest > 0, balanceBefore: loan.currentBalance, balanceAfter },
    )
  }

  const result = await recordLoanPayment({
    loanId: loan.id,
    paymentDate,
    split,
    paymentMethod: toPaymentMethod(args.paymentMethod),
    notes: typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null,
    createdById: ctx.actor.id,
  })
  if (!result.ok) return fail(result.error)
  await audit(ctx, 'create', 'loan_payment', result.value.paymentId, { loan: loan.name, date: args.paymentDate, ...split })

  const fresh = await loadLoan(loan.id)
  const interestExpense = result.value.expenseId
    ? await prisma.expense.findUnique({ where: { id: result.value.expenseId }, select: { expenseNumber: true } })
    : null
  return ok({
    recorded: true,
    paymentId: result.value.paymentId,
    ...split,
    interestExpenseNumber: interestExpense?.expenseNumber ?? null,
    loanBalance: fresh!.currentBalance,
  })
}

export async function updateLoanPaymentTool(
  ctx: WriteContext,
  args: { paymentId?: unknown; paymentDate?: unknown; amount?: unknown; interest?: unknown; principal?: unknown; paymentMethod?: unknown; notes?: unknown; confirm?: unknown },
): Promise<ToolResult> {
  if (typeof args.paymentId !== 'string') return fail('paymentId is required — use list_loans to see each payment id')
  const payment = await prisma.loanPayment.findUnique({ where: { id: args.paymentId }, include: { loan: true } })
  if (!payment) return fail(`No loan payment with id ${args.paymentId}`)
  if (args.paymentDate !== undefined && !isYmd(args.paymentDate)) return fail('paymentDate must be YYYY-MM-DD')
  if (args.paymentMethod !== undefined && args.paymentMethod !== null && !toPaymentMethod(args.paymentMethod)) {
    return fail(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`)
  }

  // Unspecified fields keep their current value.
  const split = parseSplit({
    amount: args.amount ?? num(payment.amount),
    interest: args.interest ?? num(payment.interest),
    principal: args.principal ?? num(payment.principal),
  })
  if ('error' in split) return fail(split.error)
  const date = isYmd(args.paymentDate) ? args.paymentDate : ymd(payment.paymentDate)
  const before = { date: ymd(payment.paymentDate), amount: num(payment.amount), interest: num(payment.interest), principal: num(payment.principal) }

  if (args.confirm !== true) {
    return needsConfirmation(
      `Change the ${before.date} payment on ${payment.loan.name} from $${before.interest.toFixed(2)} interest / $${before.principal.toFixed(2)} principal to $${split.interest.toFixed(2)} / $${split.principal.toFixed(2)}${date !== before.date ? `, dated ${date}` : ''}. Its interest expense changes with it.`,
      { loan: payment.loan.name, before, after: { date, ...split } },
    )
  }

  const result = await updateLoanPayment(payment.id, {
    paymentDate: parseDay(date)!,
    split,
    paymentMethod: args.paymentMethod === undefined ? payment.paymentMethod : toPaymentMethod(args.paymentMethod),
    notes: args.notes === undefined ? payment.notes : typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null,
    createdById: ctx.actor.id,
  })
  if (!result.ok) return fail(result.error)
  await audit(ctx, 'update', 'loan_payment', payment.id, { loan: payment.loan.name, before, after: { date, ...split } })
  const fresh = await loadLoan(payment.loanId)
  return ok({ updated: true, paymentId: payment.id, date, ...split, loanBalance: fresh!.currentBalance })
}

export async function reclassifyExpenseToLoanPayment(
  ctx: WriteContext,
  args: { expenseId?: unknown; expenseNumber?: unknown; loanId?: unknown; interest?: unknown; principal?: unknown; paymentDate?: unknown; confirm?: unknown },
): Promise<ToolResult> {
  if (args.expenseId === undefined && args.expenseNumber === undefined) return fail('expenseId or expenseNumber is required')
  if (typeof args.loanId !== 'string') return fail('loanId is required — use list_loans first (create_loan if the loan does not exist yet)')
  if (args.paymentDate !== undefined && !isYmd(args.paymentDate)) return fail('paymentDate must be YYYY-MM-DD')

  const expense = await findExpense(args)
  if (!expense) return fail('Expense not found — check the number with list_expenses')
  if (expense.loanPayment) return fail(`Expense #${expense.expenseNumber} is already the interest of a loan payment. Use list_loans to see it, or update_loan_payment to change its split.`)
  if (expense.payrollRecord) return fail(`Expense #${expense.expenseNumber} is a payroll expense and cannot be moved to a loan.`)

  const loan = await loadLoan(args.loanId)
  if (!loan) return fail(`No loan with id ${args.loanId}`)

  // The payment total is the expense as it was logged — the split only says how
  // much of it was interest. Fix a wrong total with update_expense first.
  const amount = num(expense.amount)
  const split = parseSplit({ amount, interest: args.interest, principal: args.principal })
  if ('error' in split) return fail(`${split.error}. The total is the expense amount, $${amount.toFixed(2)}.`)
  const date = isYmd(args.paymentDate) ? args.paymentDate : ymd(expense.expenseDate)
  const balanceAfter = money(loan.currentBalance - split.principal)

  if (args.confirm !== true) {
    return needsConfirmation(
      `Move expense #${expense.expenseNumber} ($${amount.toFixed(2)}, ${ymd(expense.expenseDate)}, "${expense.description}") into ${loan.name}: it stays as expense #${expense.expenseNumber} but only for the $${split.interest.toFixed(2)} interest; the $${split.principal.toFixed(2)} principal stops being an expense and lowers the balance to $${balanceAfter.toFixed(2)}. Expenses drop by $${split.principal.toFixed(2)}.`,
      {
        expense: { number: expense.expenseNumber, date: ymd(expense.expenseDate), amount, category: expense.category, description: expense.description },
        loan: loan.name,
        paymentDate: date,
        ...split,
        expenseReduction: split.principal,
        balanceBefore: loan.currentBalance,
        balanceAfter,
        ...(split.interest === 0 && { note: `With no interest, expense #${expense.expenseNumber} is removed and only the loan payment remains.` }),
      },
    )
  }

  const result = await recordLoanPayment({
    loanId: loan.id,
    paymentDate: parseDay(date)!,
    split,
    paymentMethod: expense.paymentMethod,
    notes: `Reclassified from expense #${expense.expenseNumber}`,
    fromExpenseId: expense.id,
    createdById: ctx.actor.id,
  })
  if (!result.ok) return fail(result.error)
  await audit(ctx, 'create', 'loan_payment', result.value.paymentId, {
    loan: loan.name,
    date,
    ...split,
    movedFromExpense: `#${expense.expenseNumber}`,
    originalExpenseAmount: amount,
    originalCategory: expense.category,
    originalDescription: expense.description,
  })

  const fresh = await loadLoan(loan.id)
  return ok({
    reclassified: true,
    expenseNumber: expense.expenseNumber,
    paymentId: result.value.paymentId,
    ...split,
    expenseNow: split.interest > 0 ? { number: expense.expenseNumber, category: LOAN_INTEREST_CATEGORY, amount: split.interest } : 'removed (no interest)',
    loanBalance: fresh!.currentBalance,
  })
}

// ─────────────────────────────────────────────
// Expenses
// ─────────────────────────────────────────────

export async function updateExpense(
  ctx: WriteContext,
  args: { expenseId?: unknown; expenseNumber?: unknown; description?: unknown; category?: unknown; amount?: unknown; expenseDate?: unknown; supplier?: unknown; paymentMethod?: unknown; notes?: unknown; confirm?: unknown },
): Promise<ToolResult> {
  if (args.expenseId === undefined && args.expenseNumber === undefined) return fail('expenseId or expenseNumber is required')
  const expense = await findExpense(args)
  if (!expense) return fail('Expense not found — check the number with list_expenses')
  if (expense.loanPayment) {
    return fail(`Expense #${expense.expenseNumber} is the interest of a loan payment. Change it with update_loan_payment (paymentId from list_loans) so the loan balance stays right.`)
  }

  const data: Record<string, unknown> = {}
  if (args.description !== undefined) {
    if (typeof args.description !== 'string' || !args.description.trim()) return fail('description cannot be empty')
    data.description = args.description.trim()
  }
  if (args.category !== undefined) {
    if (typeof args.category !== 'string' || !args.category.trim()) return fail('category cannot be empty')
    data.category = args.category.trim()
  }
  if (args.amount !== undefined) {
    if (typeof args.amount !== 'number' || !(args.amount > 0)) return fail('amount must be a positive number')
    data.amount = Math.round(args.amount * 100) / 100
  }
  if (args.expenseDate !== undefined) {
    if (!isYmd(args.expenseDate)) return fail('expenseDate must be YYYY-MM-DD')
    data.expenseDate = parseDay(args.expenseDate)
  }
  if (args.supplier !== undefined) data.supplier = typeof args.supplier === 'string' && args.supplier.trim() ? args.supplier.trim() : null
  if (args.paymentMethod !== undefined) {
    if (args.paymentMethod !== null && !toPaymentMethod(args.paymentMethod)) return fail(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`)
    data.paymentMethod = toPaymentMethod(args.paymentMethod)
  }
  if (args.notes !== undefined) data.notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null
  if (Object.keys(data).length === 0) return fail('Nothing to change')

  const before = {
    description: expense.description,
    category: expense.category,
    amount: num(expense.amount),
    expenseDate: ymd(expense.expenseDate),
    supplier: expense.supplier,
    paymentMethod: expense.paymentMethod,
    notes: expense.notes,
  }
  const after = { ...before, ...data, ...(data.expenseDate ? { expenseDate: args.expenseDate } : {}) }

  if (args.confirm !== true) {
    const changed = Object.keys(data).map(k => `${k}: ${JSON.stringify(before[k as keyof typeof before])} → ${JSON.stringify(after[k as keyof typeof after])}`)
    return needsConfirmation(`Change expense #${expense.expenseNumber}: ${changed.join('; ')}.`, { number: expense.expenseNumber, before, after })
  }

  await prisma.expense.update({ where: { id: expense.id }, data })
  await audit(ctx, 'update', 'expense', expense.id, { expenseNumber: expense.expenseNumber, before, changes: data })
  return ok({ updated: true, number: expense.expenseNumber, before, after })
}
