'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import Icon from './Icon'
import ChangeModal from './ChangeModal'
import AddNoteModal from './AddNoteModal'
import { ServiceNote, ServicePhotos, ServiceRating } from './ServiceExtras'
import { APPROX_NOTE, approxTime, formatYmd } from '@/lib/portal/dates'
import type { PortalMessage, PortalServiceView } from '@/lib/portal/services'
import type { ClosedDay } from '@/lib/closed-days'

// A service Joyful scheduled straight in the CRM.
export default function ServiceDetail({ s, messages, today, closedDays }: { s: PortalServiceView; messages: PortalMessage[]; today: string; closedDays: ClosedDay[] }) {
  const router = useRouter()
  const [modal, setModal] = useState<null | 'reschedule' | 'cancel' | 'note'>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  async function sendChange(body: { kind: string; newDate: string; reason: string }) {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/portal/services/${s.id}/change`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not send your change request.'); return }
      setModal(null)
      setToast('Change request sent — Joyful will confirm')
      setTimeout(() => setToast(null), 3200)
      router.refresh()
    } catch {
      setError('Could not reach Joyful. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="dh">
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="tag">{s.reference}</span>
          <h2 className="fd" style={{ marginTop: 10 }}>{s.serviceType}</h2>
          <div className="meta">
            <span className={'chip ' + s.statusCls}><i></i>{s.statusLabel}</span>
            {s.changeRequested && <span className="chip st-info"><i></i>Change requested</span>}
            <span style={{ fontSize: 14 }}>{s.propertyName}{s.unit ? ` · ${s.unit}` : ''}</span>
          </div>
        </div>
        {s.canAddNote && <button className="btn btn-g" onClick={() => setModal('note')}><Icon n="msg" />Add a note</button>}
        {s.canRequestChange && (
          <>
            <button className="btn btn-g" onClick={() => setModal('reschedule')}><Icon n="cal" />Request reschedule</button>
            <button className="btn btn-g" style={{ color: '#b3364a' }} onClick={() => setModal('cancel')}><Icon n="x" />Request cancellation</button>
          </>
        )}
      </div>

      {error && <div className="banner bn-gold"><span className="bi"><Icon n="alert" /></span><div><b>{error}</b></div></div>}
      {s.changeRequested && (
        <div className="banner bn-gold">
          <span className="bi"><Icon n="repeat" /></span>
          <div>
            <b>{s.changeRequested.kind === 'cancel' ? 'Cancellation requested' : `Reschedule to ${formatYmd(s.changeRequested.newDate!)} requested`}</b>
            <p>The service stays on the calendar until Joyful approves the change. You’ll get an email either way.</p>
          </div>
        </div>
      )}
      {s.status === 'scheduled' && !s.changeRequested && (
        <div className="banner bn-sage">
          <span className="bi"><Icon n="check" /></span>
          <div><b>Confirmed · {formatYmd(s.date)}{s.time ? `, ${approxTime(s.time)}` : ''}</b><p>Scheduled by Joyful.{s.time ? ' ' + APPROX_NOTE : ''}{s.date >= today ? ' Need to change it? Use the buttons above.' : ''}</p></div>
        </div>
      )}
      {s.status === 'progress' && <div className="banner bn-blue"><span className="bi"><Icon n="spark" /></span><div><b>Service in progress</b><p>Joyful is working on this unit.</p></div></div>}
      {s.status === 'cancelled' && <div className="banner bn-lav"><span className="bi"><Icon n="x" /></span><div><b>This service was cancelled</b></div></div>}

      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Service details</h3></div>
            <div className="facts">
              <div><small>Date</small><b>{formatYmd(s.date)}</b></div>
              <div><small>Time</small><b>{approxTime(s.time) || (s.timePending ? 'Time pending' : '—')}</b></div>
              <div><small>Property</small><b>{s.propertyName}</b></div>
              <div><small>Building / unit</small><b>{s.unit || '—'}</b></div>
              <div><small>Bedroom size</small><b>{s.roomSize || '—'}</b></div>
              <div><small>Scheduled by</small><b>Joyful</b></div>
            </div>
          </section>
        </div>
        <div className="stack">
          <ServiceRating service={s} />
          {messages.length > 0 && (
            <section className="card">
              <div className="ch"><h3>Messages</h3></div>
              <div className="msgs">
                {messages.map(m => (
                  <div key={m.id} className={'msg ' + (m.mine ? 'me' : 'j')}><small>{m.by} · {m.at}</small>{m.text}</div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
      {/* Full width below, so a long set of photos reads as rows. */}
      <div className="stack below">
        <ServiceNote service={s} />
        <ServicePhotos service={s} />
      </div>

      {modal === 'note' && (
        <AddNoteModal service={s} close={() => setModal(null)} sent={() => {
          setModal(null)
          setToast('Note sent to Joyful')
          setTimeout(() => setToast(null), 3200)
          router.refresh()
        }} />
      )}
      {modal && modal !== 'note' && (
        <ChangeModal r={s} today={today} closedDays={closedDays} initial={modal} busy={busy} close={() => setModal(null)} send={sendChange} />
      )}
      {toast && <div className="toast" role="status"><Icon n="check" />{toast}</div>}
    </div>
  )
}
