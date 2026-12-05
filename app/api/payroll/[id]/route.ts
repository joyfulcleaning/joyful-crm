export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { tipFund, PAYROLL_CATEGORY, TIPS_PAID_CATEGORY } from '@/lib/payroll-tips'

const money = (n: number) => Math.round(n * 100) / 100
const ymd = (d: Date) => d.toISOString().slice(0, 10)

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(_request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await context.params
    const record = await prisma.payrollRecord.findUnique({ where: { id } })
    if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // Its tips go back to the fund on their own: the fund is every tip
    // collected minus the tipAmount of the payments that still exist.
    await prisma.payrollRecord.delete({ where: { id } })
    for (const expenseId of [record.expenseId, record.tipExpenseId]) {
      if (expenseId) await prisma.expense.delete({ where: { id: expenseId } }).catch(() => {})
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Delete payroll error:', error)
    return NextResponse.json({ error: 'Failed to delete' }, { status: 500 })
  }
}

/**
 * Edit a payment. The wage and the tip share are edited apart (`basePay`,
 * `tipAmount`); an older client that only sends `netPay` moves the wage and
 * leaves the tip as it was. Both linked expenses follow.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id }  = await context.params
    const body    = await request.json()

    const current = await prisma.payrollRecord.findUnique({
      where: { id },
      include: { staff: { select: { name: true } } },
    })
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const oldTip  = Number(current.tipAmount)
    const oldBase = Number(current.basePay)
    const tip     = body.tipAmount != null ? money(parseFloat(body.tipAmount)) : oldTip
    const base    = body.basePay   != null ? money(parseFloat(body.basePay))
                  : body.netPay    != null ? money(parseFloat(body.netPay) - tip)
                  : oldBase
    if (!Number.isFinite(tip) || !Number.isFinite(base)) return NextResponse.json({ error: 'Invalid amount' }, { status: 400 })
    if (tip < 0)  return NextResponse.json({ error: 'Tip cannot be negative' }, { status: 400 })
    if (base < 0) {
      return NextResponse.json({ error: `Net pay cannot be less than the $${tip.toFixed(2)} in tips it includes` }, { status: 400 })
    }

    // Raising the tip takes more out of the fund; it cannot take more than is left.
    if (tip > oldTip + 0.005) {
      const fund = await tipFund(ymd(current.periodFrom), ymd(current.periodTo))
      const room = money(fund.available)
      if (tip - oldTip > room + 0.005) {
        return NextResponse.json(
          { error: `Only $${room.toFixed(2)} more is left in the tip fund`, available: room },
          { status: 409 },
        )
      }
    }

    const amountsChanged = tip !== oldTip || base !== oldBase
    const payDate        = body.payDate ? new Date(body.payDate + 'T12:00:00') : current.payDate
    const paymentMethod  = body.paymentMethod || current.paymentMethod

    // Bring the two linked expenses in line with the new split.
    const expenseBase = {
      expenseDate:   payDate ?? new Date(),
      paymentMethod: paymentMethod ?? 'check',
      supplier:      current.staff.name,
      createdById:   authUser.id,
    }
    const period = `Pay period: ${ymd(current.periodFrom)} to ${ymd(current.periodTo)}`

    async function syncExpense(
      expenseId: string | null,
      amount: number,
      keep: boolean,
      create: () => Promise<{ id: string }>,
    ): Promise<string | null> {
      if (!keep) {
        if (expenseId) await prisma.expense.delete({ where: { id: expenseId } }).catch(() => {})
        return null
      }
      if (!expenseId) return (await create()).id
      await prisma.expense.update({
        where: { id: expenseId },
        data: {
          amount,
          ...(body.paymentMethod && { paymentMethod: body.paymentMethod }),
          ...(body.payDate       && { expenseDate:   payDate! }),
        },
      }).catch(() => {})
      return expenseId
    }

    const [expenseId, tipExpenseId] = await Promise.all([
      syncExpense(current.expenseId, base, base > 0 || tip === 0, () => prisma.expense.create({ data: {
        ...expenseBase, description: `Payroll – ${current.staff.name}`, category: PAYROLL_CATEGORY,
        amount: base, notes: period,
      } })),
      syncExpense(current.tipExpenseId, tip, tip > 0, () => prisma.expense.create({ data: {
        ...expenseBase, description: `Tips – ${current.staff.name}`, category: TIPS_PAID_CATEGORY,
        amount: tip, notes: `${period} · tip fund share`,
      } })),
    ])

    const record = await prisma.payrollRecord.update({
      where: { id },
      data: {
        ...(body.payDate        && { payDate }),
        ...(body.paymentMethod  && { paymentMethod: body.paymentMethod }),
        ...(amountsChanged      && { basePay: base, tipAmount: tip, netPay: money(base + tip) }),
        ...(body.analysisNotes !== undefined && { analysisNotes: body.analysisNotes }),
        expenseId,
        tipExpenseId,
      },
    })

    return NextResponse.json(record)
  } catch (error) {
    console.error('Update payroll error:', error)
    return NextResponse.json({ error: 'Failed to update' }, { status: 500 })
  }
}
