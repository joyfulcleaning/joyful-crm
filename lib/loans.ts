import type { Prisma, PaymentMethod } from '@prisma/client'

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
