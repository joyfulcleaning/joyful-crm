// Days Joyful doesn't work, set in Settings → Business → Business Hours.
// Three sources, in this order of priority:
//   1. blocked ranges the admin adds on the calendar (closed.ranges)
//   2. the company holidays from lib/staff-absence, each one switchable (closed.holidays)
//   3. weekdays switched off in Business Hours (hours.<day>.open)
// The portal refuses these dates; the CRM only warns, so the office can still
// book an emergency.
//
// Everything lives in the `settings` key/value table, so no schema change.
// No server imports: the settings page and the service forms use this too.

import { holidaysOf } from './staff-absence'

export const HOLIDAY_KEYS = [
  'newYear', 'memorial', 'independence', 'labor', 'thanksgiving', 'dayAfterThanksgiving', 'christmas',
] as const

// English labels for the portal (it's English-only) and server messages. The
// CRM screens use t.staffAbsence.holidays.
export const HOLIDAY_LABELS: Record<string, string> = {
  newYear: "New Year's Day", memorial: 'Memorial Day', independence: 'Independence Day', labor: 'Labor Day',
  thanksgiving: 'Thanksgiving', dayAfterThanksgiving: 'Day after Thanksgiving', christmas: 'Christmas',
}

// Index = getUTCDay() (0 = Sunday), matching the hours.<key>.* settings.
export const WEEK_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const CLOSED_SETTING = {
  ranges: 'closed.ranges',             // JSON ClosedRange[]
  holidays: 'closed.holidays',         // comma list of enabled holiday keys; missing = all on
  portalWeekly: 'closed.portalWeekly', // 'true' | 'false'; missing = true
} as const

export type ClosedRange = {
  id: string
  from: string // YYYY-MM-DD
  to: string   // YYYY-MM-DD, >= from
  reason: string
  // Show the reason to portal clients; otherwise they only see "closed".
  showReason: boolean
}

export type ClosedDaysConfig = {
  weeklyClosed: string[] // WEEK_KEYS switched off in Business Hours
  portalWeekly: boolean  // those weekdays are blocked in the portal too
  holidays: string[]     // enabled HOLIDAY_KEYS
  ranges: ClosedRange[]
}

export type ClosedInfo =
  | { kind: 'range'; rangeId: string; reason: string; publicReason: string }
  | { kind: 'holiday'; key: string; reason: string; publicReason: string }
  | { kind: 'weekly'; key: string; reason: string; publicReason: string }

const YMD = /^\d{4}-\d{2}-\d{2}$/

export function parseRanges(raw: string | undefined | null): ClosedRange[] {
  if (!raw) return []
  let list: unknown
  try { list = JSON.parse(raw) } catch { return [] }
  if (!Array.isArray(list)) return []
  const out: ClosedRange[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const { id, from, to, reason, showReason } = r as Record<string, unknown>
    if (typeof from !== 'string' || !YMD.test(from)) continue
    const end = typeof to === 'string' && YMD.test(to) && to >= from ? to : from
    out.push({
      id: typeof id === 'string' && id ? id : `${from}_${end}`,
      from,
      to: end,
      reason: typeof reason === 'string' ? reason.slice(0, 120) : '',
      showReason: showReason !== false,
    })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from))
}

export function serializeRanges(ranges: ClosedRange[]): string {
  return JSON.stringify(ranges.map(({ id, from, to, reason, showReason }) => ({ id, from, to, reason, showReason })))
}

// From the raw settings map (the /api/settings shape).
export function closedDaysFromSettings(map: Record<string, string | undefined>): ClosedDaysConfig {
  // Same defaults as the Settings page: Monday–Saturday open, Sunday closed.
  const weeklyClosed = WEEK_KEYS.filter(k => {
    const v = map[`hours.${k}.open`]
    return v === undefined ? k === 'sun' : v !== 'true'
  })
  const rawHolidays = map[CLOSED_SETTING.holidays]
  const holidays = rawHolidays === undefined
    ? [...HOLIDAY_KEYS]
    : rawHolidays.split(',').map(s => s.trim()).filter(k => (HOLIDAY_KEYS as readonly string[]).includes(k))
  return {
    weeklyClosed,
    portalWeekly: map[CLOSED_SETTING.portalWeekly] !== 'false',
    holidays,
    ranges: parseRanges(map[CLOSED_SETTING.ranges]),
  }
}

function weekKey(ymd: string): string {
  return WEEK_KEYS[new Date(`${ymd}T00:00:00.000Z`).getUTCDay()]
}

// Why `ymd` is closed, or null. `portal` drops the weekdays when the admin
// chose not to block them in the portal.
export function closedInfo(ymd: string, cfg: ClosedDaysConfig, opts: { portal?: boolean } = {}): ClosedInfo | null {
  if (!YMD.test(ymd)) return null
  const range = cfg.ranges.find(r => ymd >= r.from && ymd <= r.to)
  if (range) {
    const reason = range.reason.trim()
    return { kind: 'range', rangeId: range.id, reason, publicReason: range.showReason ? reason : '' }
  }
  const holiday = holidaysOf(Number(ymd.slice(0, 4))).get(ymd)
  if (holiday && cfg.holidays.includes(holiday)) {
    const label = HOLIDAY_LABELS[holiday] ?? ''
    return { kind: 'holiday', key: holiday, reason: label, publicReason: label }
  }
  const wk = weekKey(ymd)
  if (cfg.weeklyClosed.includes(wk) && (!opts.portal || cfg.portalWeekly)) {
    return { kind: 'weekly', key: wk, reason: '', publicReason: '' }
  }
  return null
}

export function weekdayName(ymd: string): string {
  return WEEKDAY_NAMES[new Date(`${ymd}T00:00:00.000Z`).getUTCDay()]
}

export type ClosedDay = { date: string; reason: string }

// Every closed day in [from, to], for the portal date pickers and calendar.
export function closedDaysBetween(from: string, to: string, cfg: ClosedDaysConfig, opts: { portal?: boolean } = {}): ClosedDay[] {
  const out: ClosedDay[] = []
  const d = new Date(`${from}T00:00:00.000Z`)
  const end = new Date(`${to}T00:00:00.000Z`)
  for (let i = 0; d <= end && i < 800; i++) {
    const ymd = d.toISOString().slice(0, 10)
    const info = closedInfo(ymd, cfg, opts)
    if (info) out.push({ date: ymd, reason: opts.portal ? info.publicReason : info.reason })
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

function shortDate(ymd: string): string {
  return new Date(`${ymd}T12:00:00.000Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

// The sentence a portal client reads when they pick a closed day.
export function portalClosedMessage(ymd: string, reason: string): string {
  return `Joyful is closed on ${shortDate(ymd)}${reason ? ` (${reason})` : ''}. Please choose another date.`
}
