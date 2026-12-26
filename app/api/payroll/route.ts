export const dynamic = 'force-dynamic'
import { NextResponse, after } from 'next/server'
import { sendPayrollVoucher } from '@/lib/payroll-voucher'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { tipFund, PAYROLL_CATEGORY, TIPS_PAID_CATEGORY } from '@/lib/payroll-tips'
import { overlappingPayroll } from '@/lib/payroll-overlap'
import { businessToday } from '@/lib/business-date'

// Standard working days per period — used to compute daily rate for proration
const STD_DAYS: Record<string, number> = {
  daily:    1,
  weekly:   5,
  biweekly: 10,
  monthly:  22,
}

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const records = await prisma.payrollRecord.findMany({
      include: {
        staff: { select: { id: true, name: true, scheduleType: true, hourlyRate: true } },
        createdBy: { select: { name: true } },
        expense: { select: { id: true } },
        tipExpense: { select: { id: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
    return NextResponse.json(records)
  } catch (error) {
    console.error('GET /api/payroll:', error)
    return NextResponse.json({ error: 'Failed to load payroll' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const adminUser = await getAuthUser(request)
    if (!adminUser || adminUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()

    const staff = await prisma.user.findUnique({ where: { id: body.userId } })
    if (!staff) return NextResponse.json({ error: 'Staff not found' }, { status: 404 })

    // One payment per person and period. A payroll already recorded for days
    // in this period is only allowed through when the screen saw it when
    // calculating (knownPaidIds) and so left those days out; otherwise it is
    // a second payment for the same work (a recalculated range, a stale
    // screen, another admin paying at the same time, an older app).
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.periodFrom ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(body.periodTo ?? '')) {
      return NextResponse.json({ error: 'periodFrom and periodTo must be YYYY-MM-DD' }, { status: 400 })
    }
    // Paid by the day or by the service, only completed work up to today
    // counts (see /api/payroll/calculate), so the period recorded ends today
    // at the latest. Days still ahead, like the weekend when paying on a
    // Friday, stay open for the next payroll instead of counting as paid.
    if (staff.scheduleType === 'daily' || staff.scheduleType === 'per_service') {
      const today = businessToday().toISOString().slice(0, 10)
      if (body.periodTo > today) body.periodTo = body.periodFrom > today ? body.periodFrom : today
    }
    const known  = new Set<string>(Array.isArray(body.knownPaidIds) ? body.knownPaidIds : [])
    const unseen = (await overlappingPayroll([staff.id], body.periodFrom, body.periodTo)).filter(r => !known.has(r.id))
    if (unseen.length > 0) {
      const p = unseen[0]
      return NextResponse.json({
        error: `${staff.name} already has payroll #${p.payrollNumber} for ${p.periodFrom} to ${p.periodTo} ($${p.netPay.toFixed(2)}). Calculate again to see what is still pending.`,
        code:  'already_paid',
        paidRecords: unseen,
      }, { status: 409 })
    }

    const freq = staff.scheduleType || 'weekly'
    const periodFrom = new Date(body.periodFrom + 'T12:00:00')
    const periodTo   = new Date(body.periodTo   + 'T12:00:00')
    const payDate    = new Date(body.payDate     + 'T12:00:00')

    // If the client sends an explicit overrideAmount (e.g. from adjustment), use it
    const overrideAmount: number | null =
      body.overrideAmount != null ? parseFloat(body.overrideAmount) : null

    let netPay: number
    let daysWorked: number | null = null
    let servicesCount: number | null = null
    let paymentType: 'hourly' | 'fixed_day' | 'per_job' = 'fixed_day'
    let noteDetail: string
    let rate: number

    if (freq === 'per_service') {
      // Per-service calculation
      const rates = (staff.payRates as any) || {}
      const n1BR     = parseInt(body.count1BR     || '0') || 0
      const n2BR     = parseInt(body.count2BR     || '0') || 0
      const n3BR     = parseInt(body.count3BR     || '0') || 0
      const nExtra   = parseInt(body.countExtra   || '0') || 0
      const p1BR     = Number(rates.per1BR   || 0)
      const p2BR     = Number(rates.per2BR   || 0)
      const p3BR     = Number(rates.per3BR   || 0)
      const pExtra   = Number(rates.extraFee || 0)

      netPay         = p1BR * n1BR + p2BR * n2BR + p3BR * n3BR + pExtra * nExtra
      servicesCount  = n1BR + n2BR + n3BR
      rate           = 0
      paymentType    = 'per_job'
      noteDetail     = `1BR×${n1BR}($${p1BR}) + 2BR×${n2BR}($${p2BR}) + 3BR×${n3BR}($${p3BR}) + Extra×${nExtra}($${pExtra})`
    } else {
      // Fixed / daily / weekly / biweekly / monthly
      rate         = Number(staff.hourlyRate) || 0
      const d      = parseInt(body.daysWorked || '0') || STD_DAYS[freq] || 5
      daysWorked   = d
      const std    = STD_DAYS[freq] || 5
      netPay       = freq === 'daily'
        ? rate * d
        : d < std ? parseFloat((rate * d / std).toFixed(2)) : rate
      const dates: string[] = freq === 'daily' && Array.isArray(body.workedDates) ? body.workedDates : []
      noteDetail   = dates.length > 0 ? `dates:${dates.join(',')}` : `${d} days worked`
    }

    const basePay = overrideAmount != null ? overrideAmount : parseFloat(netPay.toFixed(2))

    // This person's share of the tip fund, paid on top of the wage. It can
    // never take more than the fund still holds, so two admins paying at once
    // (or a stale screen) cannot hand the same tips out twice.
    const tipAmount = Math.round((Number(body.tipAmount) || 0) * 100) / 100
    if (tipAmount < 0) return NextResponse.json({ error: 'Tip cannot be negative' }, { status: 400 })
    if (tipAmount > 0) {
      const fund = await tipFund(body.periodFrom, body.periodTo)
      if (tipAmount > fund.available + 0.005) {
        return NextResponse.json(
          { error: `Only $${fund.available.toFixed(2)} is left in the tip fund`, available: fund.available },
          { status: 409 },
        )
      }
    }
    netPay = Math.round((basePay + tipAmount) * 100) / 100

    // Wages and tips go to Finances as two expenses: the payroll cost is only
    // the wage, and the tips are customer money handed over (it is already in
    // the invoice payments collected, so it nets out). A payment that is only
    // tips gets no wage expense.
    const expenseBase = {
      expenseDate:   payDate,
      paymentMethod: body.paymentMethod || 'check',
      supplier:      staff.name,
      createdById:   adminUser.id,
    }
    const period = `Pay period: ${body.periodFrom} to ${body.periodTo}`
    const [expense, tipExpense] = await Promise.all([
      basePay > 0 || tipAmount === 0
        ? prisma.expense.create({ data: {
            ...expenseBase,
            description: `Payroll – ${staff.name}`,
            category:    PAYROLL_CATEGORY,
            amount:      basePay,
            notes:       `${period} · ${noteDetail}`,
          } })
        : null,
      tipAmount > 0
        ? prisma.expense.create({ data: {
            ...expenseBase,
            description: `Tips – ${staff.name}`,
            category:    TIPS_PAID_CATEGORY,
            amount:      tipAmount,
            notes:       `${period} · tip fund share`,
          } })
        : null,
    ])

    // Create the payroll record
    const payroll = await prisma.payrollRecord.create({
      data: {
        userId:        staff.id,
        periodFrom,
        periodTo,
        paymentType,
        daysWorked,
        servicesCount,
        rate:          rate ?? 0,
        basePay,
        bonus:         0,
        deductions:    0,
        tipAmount,
        netPay,
        paymentMethod: body.paymentMethod || 'check',
        status:        'paid',
        payDate,
        expenseId:     expense?.id ?? null,
        tipExpenseId:  tipExpense?.id ?? null,
        createdById:   adminUser.id,
        analysisNotes: [noteDetail, body.notes].filter(Boolean).join(' · '),
      },
      include: {
        staff:   { select: { id: true, name: true } },
        expense: { select: { id: true } },
      }
    })

    // Email the pay voucher once the response is out, so paying stays quick.
    // On unless the screen unticked it; the person's own switch
    // (staff_profiles.sendPayVoucher) is checked inside.
    if (body.sendVoucher !== false) {
      after(() => sendPayrollVoucher(payroll.id).then(r => {
        if (!r.sent && r.reason !== 'disabled' && r.reason !== 'zero') console.warn('Payroll voucher not sent:', payroll.payrollNumber, r)
      }))
    }

    return NextResponse.json(payroll)
  } catch (error) {
    console.error('Payroll error:', error)
    return NextResponse.json({ error: 'Failed to process payroll' }, { status: 500 })
  }
}
