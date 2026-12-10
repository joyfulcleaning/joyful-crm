// Filters, counts and sort order for the portal's Requests list. Pure functions,
// shared by the page (reading the URL) and the list (filtering in the browser).
import { addDaysYmd, formatYmd, isYmd } from './dates'
import { inTab, REQUEST_TABS, type PortalStatusKey, type RequestTab } from './request-status'

export const WHEN_OPTIONS = [
  ['any', 'Any date'],
  ['today', 'Today'],
  ['week', 'This week'],
  ['next7', 'Next 7 days'],
  ['month', 'This month'],
  ['last30', 'Last 30 days'],
  ['custom', 'Custom range'],
] as const
export type When = (typeof WHEN_OPTIONS)[number][0]

export type RequestFilters = {
  tab: RequestTab
  property: string | null
  q: string
  when: When
  from: string | null
  to: string | null
  type: string | null
  changes: boolean
}

export const NO_FILTERS: RequestFilters = { tab: 'all', property: null, q: '', when: 'any', from: null, to: null, type: null, changes: false }

// The fields the list needs from each row.
export type FilterableRow = {
  reference: string
  serviceType: string
  unit: string
  propertyId: string
  propertyName: string
  date: string
  time: string
  status: PortalStatusKey
  changeRequested: unknown
}

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

// From the page's search params; anything unknown falls back to "no filter".
// `property` is checked against the user's access by the page, not here.
export function parseFilters(sp: Params): RequestFilters {
  const tab = one(sp.tab)
  const when = one(sp.when)
  const from = one(sp.from)
  const to = one(sp.to)
  return {
    tab: REQUEST_TABS.some(([k]) => k === tab) ? (tab as RequestTab) : 'all',
    property: one(sp.property) || null,
    q: one(sp.q).slice(0, 100),
    when: WHEN_OPTIONS.some(([k]) => k === when) ? (when as When) : 'any',
    from: isYmd(from) ? from : null,
    to: isYmd(to) ? to : null,
    type: one(sp.type).slice(0, 100) || null,
    changes: one(sp.changes) === '1',
  }
}

// The query string for these filters, leaving out the defaults.
export function filtersToQuery(f: RequestFilters): string {
  const p = new URLSearchParams()
  if (f.tab !== 'all') p.set('tab', f.tab)
  if (f.property) p.set('property', f.property)
  if (f.q.trim()) p.set('q', f.q.trim())
  if (f.when !== 'any') p.set('when', f.when)
  if (f.when === 'custom' && f.from) p.set('from', f.from)
  if (f.when === 'custom' && f.to) p.set('to', f.to)
  if (f.type) p.set('type', f.type)
  if (f.changes) p.set('changes', '1')
  const s = p.toString()
  return s ? `?${s}` : ''
}

// Inclusive [from, to] for a date preset; null ends are open.
export function dateRange(f: Pick<RequestFilters, 'when' | 'from' | 'to'>, today: string): { from: string | null; to: string | null } {
  switch (f.when) {
    case 'any': return { from: null, to: null }
    case 'today': return { from: today, to: today }
    case 'week': {
      // Sunday to Saturday, like the calendar.
      const dow = new Date(`${today}T00:00:00.000Z`).getUTCDay()
      const start = addDaysYmd(today, -dow)
      return { from: start, to: addDaysYmd(start, 6) }
    }
    case 'next7': return { from: today, to: addDaysYmd(today, 6) }
    case 'month': {
      const start = `${today.slice(0, 7)}-01`
      const next = new Date(`${start}T00:00:00.000Z`)
      next.setUTCMonth(next.getUTCMonth() + 1)
      return { from: start, to: addDaysYmd(next.toISOString().slice(0, 10), -1) }
    }
    case 'last30': return { from: addDaysYmd(today, -29), to: today }
    case 'custom': {
      // A range typed backwards still means the days between the two dates.
      const [a, b] = f.from && f.to && f.from > f.to ? [f.to, f.from] : [f.from, f.to]
      return { from: a, to: b }
    }
  }
}

// Every filter except the status tab, so each tab can show how many it holds.
export function matchesFilters<T extends FilterableRow>(r: T, f: RequestFilters, today: string): boolean {
  if (f.property && r.propertyId !== f.property) return false
  if (f.type && r.serviceType !== f.type) return false
  if (f.changes && !r.changeRequested) return false
  const { from, to } = dateRange(f, today)
  if (from && r.date < from) return false
  if (to && r.date > to) return false
  const q = f.q.trim().toLowerCase()
  if (q && !`${r.reference} ${r.serviceType} ${r.unit} ${r.propertyName}`.toLowerCase().includes(q)) return false
  return true
}

// "9:00 AM" → minutes after midnight; no time sorts last within its day.
export function timeMinutes(t: string): number {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(t || '')
  if (!m) return 24 * 60
  const h = m[3] ? (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0) : Number(m[1])
  return h * 60 + Number(m[2])
}

// Waiting and upcoming work reads soonest first; history newest first.
// "All" shows today and later (soonest first), then the past (newest first).
export function sortRows<T extends FilterableRow>(rows: T[], tab: RequestTab, today: string): T[] {
  const asc = (a: T, b: T) => a.date.localeCompare(b.date) || timeMinutes(a.time) - timeMinutes(b.time) || a.reference.localeCompare(b.reference)
  const desc = (a: T, b: T) => b.date.localeCompare(a.date) || timeMinutes(b.time) - timeMinutes(a.time) || b.reference.localeCompare(a.reference)
  if (tab === 'done' || tab === 'cancelled') return rows.slice().sort(desc)
  if (tab !== 'all') return rows.slice().sort(asc)
  const ahead = rows.filter(r => r.date >= today).sort(asc)
  const past = rows.filter(r => r.date < today).sort(desc)
  return [...ahead, ...past]
}

export function tabCounts(rows: FilterableRow[]): Record<RequestTab, number> {
  const counts = Object.fromEntries(REQUEST_TABS.map(([k]) => [k, 0])) as Record<RequestTab, number>
  for (const r of rows) for (const [k] of REQUEST_TABS) if (inTab(k, r.status)) counts[k]++
  return counts
}

// Short label for the active date filter, e.g. "Next 7 days" or "Dec 1 – Dec 15".
export function whenLabel(f: Pick<RequestFilters, 'when' | 'from' | 'to'>, today: string): string {
  if (f.when !== 'custom') return WHEN_OPTIONS.find(([k]) => k === f.when)?.[1] ?? ''
  const { from, to } = dateRange(f, today)
  const fmt = (d: string) => formatYmd(d, { month: 'short', day: 'numeric' })
  if (from && to) return from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}`
  if (from) return `From ${fmt(from)}`
  if (to) return `Until ${fmt(to)}`
  return 'Custom range'
}
