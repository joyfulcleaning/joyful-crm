import { prisma } from './prisma'

/**
 * The tip fund handed to the crew at payroll.
 *
 * A tip is collected on the day its invoice is paid (`invoice.paidAt`, read as
 * a business-local date). The fund holds every tip collected since
 * TIP_FUND_START minus every tip already handed over (`payrollRecord.tipAmount`),
 * so a tip recorded late, or a payment deleted afterwards, simply shows up as
 * pending the next time payroll runs. Nothing is marked on the invoices.
 */
// The fund starts the week of 2026-11-30: Julio confirmed the November tips
// ($100 on JOYFUL288, 307 and 310) were already handed to the crew by hand.
export const TIP_FUND_START = '2026-11-30'

// Expense categories a payroll payment writes to Finances: the wage, and the
// tip share on its own line.
export const PAYROLL_CATEGORY   = 'payroll'
export const TIPS_PAID_CATEGORY = 'Tips Paid Out'

const BUSINESS_TIMEZONE = 'America/New_York'

const money = (n: number) => Math.round(n * 100) / 100

// Business-local calendar day of an instant. Paid dates are written at noon
// UTC (businessToday) or as a real instant by older code; both land on the
// right day this way.
function businessDay(d: Date) {
  return d.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE })
}

export interface TipLine {
  invoiceId:     string
  invoiceNumber: string
  client:        string
  paidOn:        string
  serviceDates:  string[]
  crew:          string[]
  amount:        number
}

export interface TipFund {
  since:       string
  // Tips collected inside the period, invoice by invoice.
  periodTips:  TipLine[]
  periodTotal: number
  // Collected before the period and not handed over yet.
  carriedOver: number
  carriedTips: TipLine[]
  // All tips ever handed over through payroll.
  distributed: number
  // What can still be handed over: carriedOver + periodTotal, net of anything
  // already paid out of this period.
  available:   number
}

/** The fund as of the end of a pay period (both dates YYYY-MM-DD). */
export async function tipFund(from: string, to: string, since = TIP_FUND_START): Promise<TipFund> {
  // The local day runs 4-5 hours behind UTC, so a tip collected late on `to`
  // is stamped the next UTC day; fetch one day past it and cut on the local day.
  const fetchUntil = new Date(new Date(`${to}T23:59:59.999Z`).getTime() + 24 * 60 * 60 * 1000)

  const [invoices, paidOut] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        status:    'paid',
        tipAmount: { gt: 0 },
        // The exact cut is made on the local day below.
        paidAt:    { gte: new Date(`${since}T00:00:00.000Z`), lte: fetchUntil },
      },
      select: {
        id: true, invoiceNumber: true, tipAmount: true, paidAt: true,
        client: { select: { name: true } },
        items:  { select: { service: { select: { serviceDate: true, staff: { select: { user: { select: { name: true } } } } } } } },
      },
      orderBy: { paidAt: 'asc' },
    }),
    prisma.payrollRecord.aggregate({ _sum: { tipAmount: true } }),
  ])

  const lines: TipLine[] = invoices
    .map(inv => {
      const services = inv.items.map(i => i.service).filter((s): s is NonNullable<typeof s> => !!s)
      return {
        invoiceId:     inv.id,
        invoiceNumber: inv.invoiceNumber,
        client:        inv.client.name,
        paidOn:        businessDay(inv.paidAt!),
        serviceDates:  [...new Set(services.map(s => s.serviceDate?.toISOString().slice(0, 10)).filter(Boolean) as string[])].sort(),
        crew:          [...new Set(services.flatMap(s => s.staff.map(st => st.user.name)))].sort(),
        amount:        Number(inv.tipAmount),
      }
    })
    .filter(l => l.paidOn >= since && l.paidOn <= to)

  const periodTips  = lines.filter(l => l.paidOn >= from)
  const before      = lines.filter(l => l.paidOn < from)
  const periodTotal = money(periodTips.reduce((s, l) => s + l.amount, 0))
  const beforeTotal = money(before.reduce((s, l) => s + l.amount, 0))
  const distributed = money(Number(paidOut._sum.tipAmount ?? 0))
  const available   = Math.max(0, money(periodTotal + beforeTotal - distributed))

  // Older tips are handed over first, so whatever has been paid out comes off
  // the carried-over part before it touches this period's tips.
  const carriedOver = Math.max(0, money(beforeTotal - distributed))

  return {
    since,
    periodTips, periodTotal,
    carriedOver, carriedTips: carriedOver > 0 ? before : [],
    distributed, available,
  }
}
