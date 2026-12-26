export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { deepCleanKind } from '@/lib/service-types'
import { ABSENCE_TYPES, DEFAULT_PATTERN, absenceHours, workPatternOf } from '@/lib/staff-absence'
import { overlappingPayroll, dayAlreadyPaid, type PaidRecord } from '@/lib/payroll-overlap'
import { businessToday } from '@/lib/business-date'

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const from = searchParams.get('from')
    const to   = searchParams.get('to')

    if (!from || !to) {
      return NextResponse.json({ error: 'from and to dates required' }, { status: 400 })
    }

    const fromDate = new Date(`${from}T00:00:00.000Z`)
    const toDate   = new Date(`${to}T23:59:59.999Z`)

    // Every active staff member, plus the admins switched into payroll on
    // their file (the owner on salary). System admin accounts stay out.
    const staffList = await prisma.user.findMany({
      where: {
        status: 'active',
        OR: [{ role: 'user' }, { role: 'admin', hrProfile: { includeInPayroll: true } }],
      },
      include: { hrProfile: { select: { jobTitle: true, personalEmail: true, sendPayVoucher: true } } },
      orderBy: { name: 'asc' },
    })

    const ids = staffList.map(u => u.id)
    const [absencesOf, paidRows] = await Promise.all([
      periodAbsences(ids, from, to),
      overlappingPayroll(ids, from, to),
    ])
    const paidOf = new Map<string, PaidRecord[]>()
    for (const p of paidRows) paidOf.set(p.userId, [...(paidOf.get(p.userId) ?? []), p])

    const results = await Promise.all(staffList.map(async (user) => ({
      ...await payFor(user, fromDate, toDate, paidOf.get(user.id) ?? []),
      // Shown next to the pay so the admin can decide on any adjustment;
      // nothing here changes the amount on its own.
      absences: absencesOf.get(user.id) ?? [],
    })))

    return NextResponse.json(results)
  } catch (error) {
    console.error('Payroll calculate error:', error)
    return NextResponse.json({ error: 'Failed to calculate payroll' }, { status: 500 })
  }
}

// What the person earns in the period under their pay frequency, leaving out
// what an earlier payroll in the period already covered. `paidRecords` go back
// to the screen (and are sent again when paying, see POST /api/payroll), and
// `alreadyPaid` says there is nothing left to pay for this person.
async function payFor(user: any, fromDate: Date, toDate: Date, paid: PaidRecord[]) {
  const pay = await earnings(user, fromDate, toDate, paid)
  const pending =
    user.scheduleType === 'daily'       ? pay.workedDaysCount > 0 :
    user.scheduleType === 'per_service' ? pay.count1BR + pay.count2BR + pay.count3BR + pay.countExtra > 0 :
    true
  return { ...pay, paidRecords: paid, alreadyPaid: paid.length > 0 && !pending }
}

async function earnings(user: any, fromDate: Date, toDate: Date, paid: PaidRecord[]) {
      const freq = user.scheduleType || 'weekly'

      if (freq === 'daily' || freq === 'per_service') {
        // Fetch all service assignments for this user in the date range
        const all = await prisma.serviceStaff.findMany({
          where: {
            userId: user.id,
            service: {
              serviceDate: { gte: fromDate, lte: toDate },
              status: { not: 'cancelled' },
            },
          },
          include: {
            service: {
              select: {
                id: true, serviceNumber: true, serviceDate: true, serviceTime: true, status: true,
                roomSize: true, type: true, address: true, client: { select: { name: true } },
              },
            },
          },
          orderBy: { service: { serviceDate: 'asc' } },
        })
        // Days inside a period already paid were settled with that payroll.
        const open = all.filter(a =>
          !a.service.serviceDate || !dayAlreadyPaid(new Date(a.service.serviceDate).toISOString().slice(0, 10), paid))
        // Only completed work up to today is paid. The rest (not completed yet,
        // or still ahead, like the weekend when paying on a Friday) is listed
        // as pending so the admin sees it before paying.
        const today = businessToday().toISOString().slice(0, 10)
        const isPayable = (a: typeof open[number]) =>
          a.service.status === 'completed' && new Date(a.service.serviceDate).toISOString().slice(0, 10) <= today
        const assignments = open.filter(isPayable)
        const pendingServices = open.filter(a => !isPayable(a)).map(a => ({
          serviceId:     a.service.id,
          serviceNumber: a.service.serviceNumber,
          date:          new Date(a.service.serviceDate).toISOString().slice(0, 10),
          time:          a.service.serviceTime,
          status:        a.service.status,
          client:        a.service.client?.name ?? '',
          address:       a.service.address ?? '',
        }))

        if (freq === 'daily') {
          // Unique calendar dates (YYYY-MM-DD) where they had at least 1 service
          const daySet = new Set<string>()
          for (const a of assignments) {
            const d = a.service.serviceDate
            if (d) daySet.add(new Date(d).toISOString().split('T')[0])
          }
          const workedDays = Array.from(daySet).sort()
          const rate       = Number(user.hourlyRate) || 0
          const baseAmount = workedDays.length * rate

          return {
            ...userBase(user),
            workedDays,
            workedDaysCount: workedDays.length,
            count1BR: 0, count2BR: 0, count3BR: 0, countExtra: 0,
            baseAmount,
            pendingServices,
          }
        }

        // per_service
        const rates = (user.payRates as any) || {}
        let count1BR = 0, count2BR = 0, count3BR = 0, countExtra = 0

        for (const a of assignments) {
          const rs   = a.service.roomSize
          const type = a.service.type
          if (rs === '1BR') count1BR++
          else if (rs === '2BR') count2BR++
          else if (rs === '3BR') count3BR++
          if (deepCleanKind(type)) countExtra++
        }

        const baseAmount =
          (Number(rates.per1BR)   || 0) * count1BR  +
          (Number(rates.per2BR)   || 0) * count2BR  +
          (Number(rates.per3BR)   || 0) * count3BR  +
          (Number(rates.extraFee) || 0) * countExtra

        return {
          ...userBase(user),
          workedDays: [], workedDaysCount: 0,
          count1BR, count2BR, count3BR, countExtra,
          baseAmount: parseFloat(baseAmount.toFixed(2)),
          pendingServices,
        }
      }

      // Fixed schedule (weekly / biweekly / monthly)
      const rate = Number(user.hourlyRate) || 0
      return {
        ...userBase(user),
        workedDays: [], workedDaysCount: 0,
        count1BR: 0, count2BR: 0, count3BR: 0, countExtra: 0,
        baseAmount: rate,
        pendingServices: [],
      }
}

// Approved and pending time off that touches the pay period, per person.
// `hoursInPeriod` is the part of it inside the period: the recorded hours
// when it falls entirely inside, else worked out from the person's schedule.
async function periodAbsences(userIds: string[], from: string, to: string) {
  const periodFrom = new Date(`${from}T00:00:00.000Z`)
  const periodTo   = new Date(`${to}T00:00:00.000Z`)
  const [absences, profiles] = await Promise.all([
    prisma.staffAbsence.findMany({
      where: {
        userId:    { in: userIds },
        status:    { in: ['approved', 'pending'] },
        startDate: { lte: periodTo },
        endDate:   { gte: periodFrom },
      },
      orderBy: { startDate: 'asc' },
    }),
    prisma.staffProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, weeklySchedule: true } }),
  ])
  const patternOf = new Map(profiles.map(p => [p.userId, workPatternOf({ hrProfile: p })]))

  const byUser = new Map<string, any[]>()
  for (const a of absences) {
    const start = a.startDate.toISOString().slice(0, 10), end = a.endDate.toISOString().slice(0, 10)
    const inside = start >= from && end <= to
    const hoursInPeriod = inside
      ? Number(a.totalHours)
      : absenceHours(start > from ? start : from, end < to ? end : to, a.partialHours ? Number(a.partialHours) : null,
          patternOf.get(a.userId) ?? DEFAULT_PATTERN)
    const row = {
      id: a.id, type: a.type, status: a.status, startDate: start, endDate: end,
      startTime: a.startTime, endTime: a.endTime, totalHours: Number(a.totalHours), hoursInPeriod,
      bucket: ABSENCE_TYPES[a.type]?.bucket ?? null,
    }
    byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), row])
  }
  return byUser
}

function userBase(user: any) {
  return {
    userId:       user.id,
    name:         user.name,
    scheduleType: user.scheduleType,
    hourlyRate:   user.hourlyRate ? Number(user.hourlyRate) : null,
    payRates:     user.payRates ?? null,
    // Owner on salary: labelled apart in payroll and left out of the tip split
    // by default.
    isOwner:      user.role === 'admin',
    jobTitle:     user.hrProfile?.jobTitle ?? null,
    // Where the pay voucher would go, or null when it is switched off.
    voucherTo:    user.hrProfile?.sendPayVoucher === false ? null : (user.hrProfile?.personalEmail || user.email || null),
  }
}
