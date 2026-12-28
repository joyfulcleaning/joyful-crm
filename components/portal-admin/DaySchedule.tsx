'use client'

// What Joyful already has on a day, shown inside a portal request so the
// office can decide on the date without opening the calendar. It follows the
// date being typed in the form: change the date and the list changes with it.

import { useEffect, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { useSyncPoll } from '@/lib/useSyncPoll'
import { isFeeType } from '@/lib/service-types'

type DayData = {
  services: { id: string; time: string; type: string; unit: string | null; roomSize: string | null; status: string; clientId: string; client: string; staff: string[] }[]
  requests: { id: string; reference: string; date: string; unit: string; roomSize: string | null; type: string; clientId: string; client: string }[]
}

function fmtTime(hhmm: string) {
  const [h, m] = (hhmm || '').split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm || '—'
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export default function DaySchedule({ date, clientId, excludeRequestId, excludeServiceId }: {
  date: string
  clientId?: string          // highlights work at the same property
  excludeRequestId?: string  // the request being looked at
  excludeServiceId?: string  // the service being moved
}) {
  const { t, lang } = useI18n()
  const s = t.portalRequestsPanel.day
  const [loaded, setLoaded] = useState<{ date: string; data: DayData | 'error' } | null>(null)
  const [tick, setTick] = useState(0)
  useSyncPoll(['services', 'portalRequests'], () => setTick(n => n + 1))

  // A half-typed year ("0002-…") is a valid date to the input; don't look it up.
  const valid = /^2\d{3}-\d{2}-\d{2}$/.test(date)
  useEffect(() => {
    if (!valid) return
    let cancelled = false
    fetch(`/api/closed-days/conflicts?from=${date}&to=${date}`)
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then((data: DayData) => { if (!cancelled) setLoaded({ date, data }) })
      .catch(() => { if (!cancelled) setLoaded({ date, data: 'error' }) })
    return () => { cancelled = true }
  }, [date, valid, tick])

  if (!valid) return null
  const data = loaded?.date === date ? loaded.data : null
  const ok = data && data !== 'error' ? data : null
  // Fees share the services table but aren't work on the calendar.
  const services = (ok?.services ?? []).filter(x => x.id !== excludeServiceId && !isFeeType(x.type))
  // The endpoint also matches a request's original date after another one was proposed.
  const requests = (ok?.requests ?? []).filter(x => x.id !== excludeRequestId && x.date === date)
  const title = new Date(`${date}T12:00:00.000Z`).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
  const sameProperty = (id: string) => !!clientId && id === clientId

  return (
    <div className="rounded-xl border border-[#2a2f3d] bg-[#0d0f14] p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#e8eaf0]">
          <CalendarDays size={13} className="text-[#7B72D8]" />{s.title(title)}
        </div>
        {ok && (
          <div className="text-[11px] font-bold text-[#9ca3af]">
            {s.services(services.length)}{requests.length > 0 && <span className="text-[#f59e0b]"> · {s.requests(requests.length)}</span>}
          </div>
        )}
      </div>

      {!data ? (
        <p className="text-[11px] text-[#6b7280]">{s.loading}</p>
      ) : !ok ? (
        <button type="button" onClick={() => { setLoaded(null); setTick(n => n + 1) }} className="text-[11px] text-[#f87171] underline">{s.error}</button>
      ) : services.length === 0 && requests.length === 0 ? (
        <p className="text-[11px] text-[#26BD97]">{s.empty}</p>
      ) : (
        <ul className="max-h-60 overflow-y-auto divide-y divide-[#2a2f3d]/60">
          {services.map(x => (
            <li key={x.id} className="flex gap-3 py-1.5 text-[11px]">
              <span className="w-16 flex-shrink-0 text-[#9ca3af] whitespace-nowrap">{fmtTime(x.time)}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[#e8eaf0] break-words">
                  <b>{x.client}</b>{x.unit ? ` · ${x.unit}` : ''}{x.roomSize ? ` · ${x.roomSize}` : ''}
                  {sameProperty(x.clientId) && <span className="ml-1.5 font-bold text-[#7B72D8]">{s.sameProperty}</span>}
                </div>
                <div className="text-[#6b7280] break-words">
                  {x.type} · {x.staff.length > 0 ? x.staff.join(', ') : s.noCrew}
                  {x.status === 'reschedule' && <span className="text-[#f59e0b]"> · {s.reschedule}</span>}
                </div>
              </div>
            </li>
          ))}
          {requests.map(x => (
            <li key={x.id} className="flex gap-3 py-1.5 text-[11px]">
              <span className="w-16 flex-shrink-0 font-bold text-[#f59e0b] whitespace-nowrap">{s.pending}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[#e8eaf0] break-words">
                  <b>{x.client}</b>{x.unit ? ` · ${x.unit}` : ''}{x.roomSize ? ` · ${x.roomSize}` : ''}
                  {sameProperty(x.clientId) && <span className="ml-1.5 font-bold text-[#7B72D8]">{s.sameProperty}</span>}
                </div>
                <div className="text-[#6b7280] break-words">{x.type} · {x.reference}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
