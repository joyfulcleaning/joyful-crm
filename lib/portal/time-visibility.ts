// A service's time reaches the client only once Joyful has published that
// day's staff calendar (the same "Publish schedule" step the staff wait on).
// Today and earlier always show it; a later day shows it once published.
// Until then the portal shows the date alone. Proposed dates Joyful sends
// while negotiating a request keep their time: that is a direct offer.
import { prisma } from '@/lib/prisma'
import { dateToYmd, todayYmd, ymdToDate } from './dates'

export type TimeGate = (ymd: string) => boolean

// One read of the future published days; usually zero or one row.
export async function loadTimeGate(today = todayYmd()): Promise<TimeGate> {
  const rows = await prisma.publishedSchedule.findMany({
    where: { date: { gt: ymdToDate(today) } },
    select: { date: true },
  })
  return makeTimeGate(today, new Set(rows.map(r => dateToYmd(r.date))))
}

export function makeTimeGate(today: string, published: Set<string>): TimeGate {
  return ymd => ymd <= today || published.has(ymd)
}
