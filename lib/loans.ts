import type { Prisma, PaymentMethod } from '@prisma/client'
import { prisma } from './prisma'

// Category given to the interest part of every loan payment. Kept as the
// expense category so the P&L, analytics, dashboard and the assistant all count
// it without knowing loans exist — and never count the principal.
export const LOAN_INTEREST_CATEGORY = 'Loan Interest'

const PAYMENT_METHODS = ['cash', 'zelle', 'venmo', 'paypal', 'cashapp', 'check', 'ach', 'card', 'credit_card', 'eft']

const cents = (n: number) => Math.round(n * 100)
const money = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN
}

export function toPaymentMethod(v: unknown): PaymentMethod | null {
  return typeof v === 'string' && PAYMENT_METHODS.includes(v) ? (v as PaymentMethod) : null
}

/** Reads and checks the split of one payment: amount = interest + principal, to the cent. */
export function parseSplit(body: Record<string, unknown>): { amount: number; interest: number; principal: number } | { error: string } {
  const amount = money(body.amount)
  const interest = money(body.interest)
  const principal = money(body.principal)
  if (![amount, interest, principal].every(Number.isFinite)) return { error: 'Amount, interest and principal are required' }
  if (amount <= 0) return { error: 'Amount must be greater than zero' }
  if (interest < 0 || principal < 0) return { error: 'Interest and principal cannot be negative' }
  if (cents(interest) + cents(principal) !== cents(amount)) {
    return { error: `Interest + principal (${(interest + principal).toFixed(2)}) must equal the amount (${amount.toFixed(2)})` }
  }
  return { amount, interest, principal }
}

/** Parses a YYYY-MM-DD form date as a calendar day (noon UTC avoids the off-by-one). */
export function parseDay(v: unknown): Date | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return null
  const d = new Date(v.slice(0, 10) + 'T12:00:00Z')
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Makes the payment's interest expense match the payment: creates it, updates
 * it, or removes it when the interest is zero. Returns the expense id to store
 * on the payment (null when there is no interest).
 */
export async function syncInterestExpense(
  tx: Prisma.TransactionClient,
  args: {
    expenseId: string | null
    loanName: string
    lender: string | null
    paymentDate: Date
    interest: number
    paymentMethod: PaymentMethod | null
    createdById: string
  },
): Promise<string | null> {
  const { expenseId, interest } = args
  if (interest <= 0) {
    if (expenseId) {
      // Unlink first so the FK never points at a row being removed.
      await tx.loanPayment.updateMany({ where: { expenseId }, data: { expenseId: null } })
      await tx.expense.deleteMany({ where: { id: expenseId } })
    }
    return null
  }
  const data = {
    description: `${args.loanName} — interest`,
    category: LOAN_INTEREST_CATEGORY,
    amount: interest,
    expenseDate: args.paymentDate,
    paymentMethod: args.paymentMethod,
    supplier: args.lender,
  }
  if (expenseId) {
    const existing = await tx.expense.findUnique({ where: { id: expenseId }, select: { id: true } })
    if (existing) {
      // An expense converted from the old "whole payment" entry loses its
      // recurring link: it is no longer what the recurring rule registers.
      await tx.expense.update({ where: { id: expenseId }, data: { ...data, recurringId: null } })
      return expenseId
    }
  }
  const created = await tx.expense.create({
    data: { ...data, notes: 'Interest part of a loan payment — managed in Finances → Loans', createdById: args.createdById },
  })
  return created.id
}

type LoanWithPayments = Prisma.LoanGetPayload<{ include: { payments: true } }>

/** Adds the running balance to each payment and totals to the loan. */
export function summarizeLoan(loan: LoanWithPayments) {
  const ordered = [...loan.payments].sort((a, b) =>
    a.paymentDate.getTime() - b.paymentDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime())
  let balance = cents(Number(loan.openingBalance))
  let interestPaid = 0
  let principalPaid = 0
  const payments = ordered.map(p => {
    const before = balance
    balance -= cents(Number(p.principal))
    interestPaid += cents(Number(p.interest))
    principalPaid += cents(Number(p.principal))
    return {
      ...p,
      amount: Number(p.amount),
      interest: Number(p.interest),
      principal: Number(p.principal),
      balanceBefore: before / 100,
      balanceAfter: balance / 100,
    }
  })
  return {
    ...loan,
    openingBalance: Number(loan.openingBalance),
    interestRate: loan.interestRate == null ? null : Number(loan.interestRate),
    monthlyPayment: loan.monthlyPayment == null ? null : Number(loan.monthlyPayment),
    payments: payments.reverse(), // newest first for the table
    currentBalance: balance / 100,
    interestPaid: interestPaid / 100,
    principalPaid: principalPaid / 100,
    totalPaid: (interestPaid + principalPaid) / 100,
  }
}

// ─────────────────────────────────────────────
// Payment operations, shared by the web API and the ChatGPT connector so the
// two can never disagree on how a payment touches expenses and the balance.
// ─────────────────────────────────────────────

type Split = { amount: number; interest: number; principal: number }
type OpResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string }

/**
 * Records one payment on a loan. With `fromExpenseId`, an expense logged as the
 * whole payment is moved into the loan instead: that same row becomes the
 * interest expense (keeping its number), so nothing is counted twice.
 */
export async function recordLoanPayment(
  input: {
    loanId: string
    paymentDate: Date
    split: Split
    paymentMethod: PaymentMethod | null
    notes: string | null
    fromExpenseId?: string | null
    createdById: string
  },
): Promise<OpResult<{ paymentId: string; expenseId: string | null; source: { expenseNumber: number; amount: number; description: string } | null }>> {
  const loan = await prisma.loan.findUnique({ where: { id: input.loanId } })
  if (!loan) return { ok: false, status: 404, error: 'Loan not found' }

  const fromExpenseId = input.fromExpenseId || null
  let source: { expenseNumber: number; amount: number; description: string } | null = null
  if (fromExpenseId) {
    const exp = await prisma.expense.findUnique({
      where: { id: fromExpenseId },
      include: { loanPayment: { select: { id: true } }, payrollRecord: { select: { id: true } } },
    })
    if (!exp) return { ok: false, status: 404, error: 'Expense not found' }
    if (exp.loanPayment) return { ok: false, status: 409, error: `Expense #${exp.expenseNumber} is already part of a loan payment` }
    if (exp.payrollRecord) return { ok: false, status: 409, error: 'Payroll expenses cannot be moved to a loan' }
    source = { expenseNumber: exp.expenseNumber, amount: Number(exp.amount), description: exp.description }
  }

  const value = await prisma.$transaction(async tx => {
    const expenseId = await syncInterestExpense(tx, {
      expenseId: fromExpenseId,
      loanName: loan.name,
      lender: loan.lender,
      paymentDate: input.paymentDate,
      interest: input.split.interest,
      paymentMethod: input.paymentMethod,
      createdById: input.createdById,
    })
    const payment = await tx.loanPayment.create({
      data: {
        loanId: loan.id,
        paymentDate: input.paymentDate,
        ...input.split,
        paymentMethod: input.paymentMethod,
        notes: input.notes,
        expenseId,
        createdById: input.createdById,
      },
    })
    return { paymentId: payment.id, expenseId, source }
  })
  return { ok: true, value }
}

/** Changes a recorded payment and keeps its interest expense in step. */
export async function updateLoanPayment(
  paymentId: string,
  input: { paymentDate: Date; split: Split; paymentMethod: PaymentMethod | null; notes: string | null; createdById: string },
): Promise<OpResult<{ loanId: string; before: { date: Date; amount: number; interest: number; principal: number } }>> {
  const payment = await prisma.loanPayment.findUnique({ where: { id: paymentId }, include: { loan: true } })
  if (!payment) return { ok: false, status: 404, error: 'Payment not found' }

  await prisma.$transaction(async tx => {
    const expenseId = await syncInterestExpense(tx, {
      expenseId: payment.expenseId,
      loanName: payment.loan.name,
      lender: payment.loan.lender,
      paymentDate: input.paymentDate,
      interest: input.split.interest,
      paymentMethod: input.paymentMethod,
      createdById: input.createdById,
    })
    await tx.loanPayment.update({
      where: { id: paymentId },
      data: { paymentDate: input.paymentDate, ...input.split, paymentMethod: input.paymentMethod, notes: input.notes, expenseId },
    })
  })
  return {
    ok: true,
    value: {
      loanId: payment.loanId,
      before: { date: payment.paymentDate, amount: Number(payment.amount), interest: Number(payment.interest), principal: Number(payment.principal) },
    },
  }
}

/** Renaming a loan or its lender renames its interest expenses too. */
export async function renameInterestExpenses(tx: Prisma.TransactionClient, loanId: string) {
  const loan = await tx.loan.findUnique({ where: { id: loanId }, include: { payments: { select: { expenseId: true } } } })
  if (!loan) return
  const ids = loan.payments.map(p => p.expenseId).filter((x): x is string => !!x)
  if (ids.length) {
    await tx.expense.updateMany({
      where: { id: { in: ids } },
      data: { description: `${loan.name} — interest`, supplier: loan.lender },
    })
  }
}

/**
 * Expenses that look like the same payment logged the old way (same amount,
 * within a few days, not already part of a loan). Recording a new payment while
 * one of these exists would count it twice — it should be reclassified instead.
 */
export async function findLikelyDuplicateExpenses(
  paymentDate: Date,
  amount: number,
  days = 5,
) {
  const span = days * 86400000
  const rows = await prisma.expense.findMany({
    where: {
      amount,
      expenseDate: { gte: new Date(paymentDate.getTime() - span), lte: new Date(paymentDate.getTime() + span) },
      loanPayment: { is: null },
    },
    select: { id: true, expenseNumber: true, expenseDate: true, amount: true, description: true, category: true },
    orderBy: { expenseDate: 'asc' },
  })
  return rows.map(r => ({
    id: r.id,
    number: r.expenseNumber,
    date: r.expenseDate.toISOString().slice(0, 10),
    amount: Number(r.amount),
    description: r.description,
    category: r.category,
  }))
}
