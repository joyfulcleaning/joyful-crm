// Date-only helpers for the portal. Service and request dates are @db.Date
// columns, stored as UTC midnight of their calendar day; "today" is always the
// business calendar day in New York, never the server's clock day.

export const BUSINESS_TZ = 'America/New_York'

const YMD = /^\d{4}-\d{2}-\d{2}$/

// 'YYYY-MM-DD' for the business calendar day of `now`.
export function todayYmd(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: BUSINESS_TZ })
}

// A real calendar date in YYYY-MM-DD form (rejects 2026-02-30).
export function isYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !YMD.test(value)) return false
  const d = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

// Value for a @db.Date column.
export function ymdToDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`)
}

// Back from a @db.Date column.
export function dateToYmd(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = ymdToDate(ymd)
  d.setUTCDate(d.getUTCDate() + days)
  return dateToYmd(d)
}

// "Tue, Dec 9" / "Tue, Dec 9, 2027" when not this year.
export function formatYmd(ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  const d = new Date(`${ymd}T12:00:00.000Z`)
  const sameYear = ymd.slice(0, 4) === todayYmd().slice(0, 4)
  return d.toLocaleDateString('en-US', { ...opts, ...(sameYear || opts.year ? {} : { year: 'numeric' }), timeZone: 'UTC' })
}

// Service times are a target, not an appointment: the crew can arrive a
// little earlier or later, so the portal always shows them as approximate.
export const APPROX_NOTE = 'Times are approximate — arrival can vary a little.'
export function approxTime(t: string | null | undefined): string {
  return t ? `approx. ${t}` : ''
}

// "9:00 AM" from "09:00".
export function formatTime(hhmm: string | null | undefined): string {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return ''
  const [h, m] = hhmm.split(':').map(Number)
  const period = h < 12 ? 'AM' : 'PM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${period}`
}

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

// Whole days between two YYYY-MM-DD dates (b - a).
export function daysBetween(a: string, b: string): number {
  return Math.round((ymdToDate(b).getTime() - ymdToDate(a).getTime()) / 86_400_000)
}

// "Dec 9 · 2:15 PM" in business time, for activity timelines.
export function formatStamp(d: Date): string {
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: BUSINESS_TZ })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: BUSINESS_TZ })
  return `${date} · ${time}`
}
