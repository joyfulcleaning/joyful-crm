'use client'

// Warns the office when a service lands on a day Joyful doesn't work
// (Settings → Business → Business Hours). The CRM never refuses: emergencies
// happen, so it shows a notice under the date and asks once before saving.

import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useI18n, type Dict } from '@/lib/i18n'
import { closedInfo, WEEK_KEYS, type ClosedDaysConfig, type ClosedInfo } from '@/lib/closed-days'

// One fetch per page load, shared by every form on the page.
let cache: Promise<ClosedDaysConfig | null> | null = null
function loadClosedDays(): Promise<ClosedDaysConfig | null> {
  if (!cache) {
    cache = fetch('/api/closed-days')
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(cfg => { if (!cfg) cache = null; return cfg })
  }
  return cache
}

export function useClosedDays(): ClosedDaysConfig | null {
  const [cfg, setCfg] = useState<ClosedDaysConfig | null>(null)
  useEffect(() => {
    let alive = true
    loadClosedDays().then(c => { if (alive) setCfg(c) })
    return () => { alive = false }
  }, [])
  return cfg
}

function describe(info: ClosedInfo, t: Dict, locale: string): string {
  if (info.kind === 'range') return info.reason || t.closedDays.legend.blocked
  if (info.kind === 'holiday') return t.staffAbsence.holidays[info.key] ?? info.reason
  // A known Sunday, to name the weekday in the CRM's language.
  const sunday = new Date(Date.UTC(2026, 0, 4 + WEEK_KEYS.indexOf(info.key as typeof WEEK_KEYS[number])))
  return t.closedDays.weekly(sunday.toLocaleDateString(locale, { weekday: 'long', timeZone: 'UTC' }))
}

// "Thu, Dec 25, 2026 — Christmas" for every closed date in `dates`.
export function closedLines(dates: string[], cfg: ClosedDaysConfig | null, t: Dict, lang: string): string[] {
  if (!cfg) return []
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of dates) {
    const ymd = (raw ?? '').slice(0, 10)
    if (!ymd || seen.has(ymd)) continue
    seen.add(ymd)
    const info = closedInfo(ymd, cfg)
    if (!info) continue
    const date = new Date(`${ymd}T12:00:00.000Z`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    out.push(t.closedDays.warnLine(date, describe(info, t, locale)))
  }
  return out
}

// Asks before saving; true when there's nothing to ask or the user agrees.
export function confirmClosedDays(lines: string[], t: Dict, mode: 'create' | 'date' = 'create'): boolean {
  if (lines.length === 0) return true
  const shown = lines.length > 8 ? [...lines.slice(0, 8), `… +${lines.length - 8}`] : lines
  return window.confirm((mode === 'create' ? t.closedDays.confirmCreate : t.closedDays.confirmDate)(shown.join('\n')))
}

// Inline notice under a date field.
export default function ClosedDayNotice({ dates, cfg }: { dates: string[]; cfg: ClosedDaysConfig | null }) {
  const { t, lang } = useI18n()
  const lines = closedLines(dates, cfg, t, lang)
  if (lines.length === 0) return null
  const shown = lines.length > 4 ? [...lines.slice(0, 4), `… +${lines.length - 4}`] : lines
  return (
    <div role="status" className="mt-1.5 flex gap-1.5 items-start rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
      style={{ background: 'rgba(245,158,11,.14)', color: '#b45309' }}>
      <AlertTriangle size={12} className="shrink-0 mt-px" />
      <span>
        <b>{t.closedDays.warnTitle}</b>
        {shown.map(l => <span key={l} className="block">{l}</span>)}
      </span>
    </div>
  )
}
