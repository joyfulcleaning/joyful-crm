'use client'

import { useState } from 'react'
import { approxTime, formatYmd } from '@/lib/portal/dates'
import { portalClosedMessage, type ClosedDay } from '@/lib/closed-days'

// "Request reschedule / Request cancellation" on a confirmed service. Fees are
// not shown or charged yet (Julio, 2026-12-07).
export default function ChangeModal({ r, today, closedDays, initial, busy, close, send }: {
  r: { serviceType: string; propertyName: string; unit: string | null; date: string; time: string }
  today: string
  // Days Joyful doesn't work (Settings → Business Hours).
  closedDays: ClosedDay[]
  initial: 'reschedule' | 'cancel'
  busy: boolean
  close: () => void
  send: (body: { kind: string; newDate: string; reason: string }) => void
}) {
  const [kind, setKind] = useState(initial)
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const closed = kind === 'reschedule' ? closedDays.find(c => c.date === date) : undefined
  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && close()}>
      <div className="mod" role="dialog" aria-modal="true" aria-labelledby="cm-t">
        <h3 id="cm-t" className="fd">{kind === 'cancel' ? 'Request cancellation' : 'Request reschedule'}</h3>
        <p>{[r.serviceType, r.propertyName, r.unit].filter(Boolean).join(" · ")} · {formatYmd(r.date)}{r.time ? `, ${approxTime(r.time)}` : ''}</p>
        <div className="seg" style={{ margin: '14px 0 16px' }}>
          <button className={kind === 'reschedule' ? 'on' : ''} onClick={() => setKind('reschedule')}>Reschedule</button>
          <button className={kind === 'cancel' ? 'on' : ''} onClick={() => setKind('cancel')}>Cancel service</button>
        </div>
        {kind === 'reschedule' && (
          <div className={'fld' + (closed ? ' bad' : '')}>
            <label className="lbl" htmlFor="cm-d">New preferred date</label>
            <input id="cm-d" type="date" className="inp" min={today} value={date} onChange={e => setDate(e.target.value)} />
            {closed && <small className="cl-msg" role="alert">{portalClosedMessage(closed.date, closed.reason)}</small>}
          </div>
        )}
        <div className="fld">
          <label className="lbl" htmlFor="cm-r">
            {kind === 'cancel' ? 'Reason for cancelling' : 'Reason for rescheduling'} <em className="req">(required)</em>
          </label>
          <textarea id="cm-r" className="inp" rows={2} value={reason} maxLength={1000} required aria-required="true" aria-describedby="cm-rh"
            onChange={e => setReason(e.target.value)} placeholder="e.g. Resident extended their move-out" />
          <small id="cm-rh" className="hint">Tell Joyful why, so they can review it.</small>
        </div>
        <div className="fee f25" style={{ background: 'var(--lav)', color: 'var(--ink)' }}>
          <b>Joyful reviews every change</b>
          The service stays on the calendar until Joyful approves it. You’ll get an email either way.
        </div>
        <div className="bt" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
          {!reason.trim() && <span className="cm-need" role="status">Add a reason to send the request</span>}
          <button className="btn btn-g" onClick={close}>Keep as is</button>
          <button className="btn btn-p" disabled={busy || !reason.trim() || (kind === 'reschedule' && (!date || !!closed))} onClick={() => send({ kind, newDate: date, reason })}>
            Send to Joyful
          </button>
        </div>
      </div>
    </div>
  )
}
