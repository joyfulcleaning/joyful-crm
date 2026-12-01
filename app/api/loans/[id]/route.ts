export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { LOAN_INTEREST_CATEGORY, parseDay, summarizeLoan } from '@/lib/loans'

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params
    const body = await request.json()
    const data: Prisma.LoanUpdateInput = {}
    if (body.name !== undefined) {
      const name = String(body.name).trim()
      if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
      data.name = name
    }
    if (body.lender !== undefined) data.lender = String(body.lender ?? '').trim() || null
    if (body.openingBalance !== undefined) {
      const v = parseFloat(body.openingBalance)
      if (!Number.isFinite(v) || v < 0) return NextResponse.json({ error: 'Invalid opening balance' }, { status: 400 })
      data.openingBalance = v
    }
    if (body.openingDate !== undefined) {
      const d = parseDay(body.openingDate)
      if (!d) return NextResponse.json({ error: 'Invalid opening date' }, { status: 400 })
      data.openingDate = d
    }
    if (body.interestRate !== undefined) {
      const v = parseFloat(body.interestRate)
      data.interestRate = Number.isFinite(v) && v >= 0 ? v : null
    }
    if (body.monthlyPayment !== undefined) {
      const v = parseFloat(body.monthlyPayment)
      data.monthlyPayment = Number.isFinite(v) && v > 0 ? v : null
    }
    if (body.status !== undefined) data.status = body.status === 'paid_off' ? 'paid_off' : 'active'
    if (body.notes !== undefined) data.notes = String(body.notes ?? '').trim() || null

    const before = await prisma.loan.findUnique({ where: { id }, select: { name: true, lender: true } })
    if (!before) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })

    const loan = await prisma.$transaction(async tx => {
      const updated = await tx.loan.update({ where: { id }, data, include: { payments: true } })
      // Renaming the loan or its lender renames its interest expenses too.
      if (updated.name !== before.name || updated.lender !== before.lender) {
        for (const p of updated.payments) {
          if (!p.expenseId) continue
          await tx.expense.update({
            where: { id: p.expenseId },
            data: { description: `${updated.name} — interest`, supplier: updated.lender },
          })
        }
      }
      return updated
    })

    logAudit(authUser, 'update', 'loan', id, { name: loan.name, changes: data })
    return NextResponse.json(summarizeLoan(loan))
  } catch (error) {
    console.error('PATCH /api/loans/[id]:', error)
    return NextResponse.json({ error: 'Failed to update loan' }, { status: 500 })
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params
    const loan = await prisma.loan.findUnique({ where: { id }, include: { payments: true } })
    if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })

    const expenseIds = loan.payments.map(p => p.expenseId).filter((x): x is string => !!x)
    await prisma.$transaction(async tx => {
      await tx.loan.delete({ where: { id } }) // payments cascade
      if (expenseIds.length) {
        await tx.expense.deleteMany({ where: { id: { in: expenseIds }, category: LOAN_INTEREST_CATEGORY } })
      }
    })

    logAudit(authUser, 'delete', 'loan', id, {
      name: loan.name,
      payments: loan.payments.length,
      interestExpensesRemoved: expenseIds.length,
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('DELETE /api/loans/[id]:', error)
    return NextResponse.json({ error: 'Failed to delete loan' }, { status: 500 })
  }
}
