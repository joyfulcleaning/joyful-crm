'use client'

import { useState } from 'react'
import { approxTime, formatYmd } from '@/lib/portal/dates'
import type { PortalServiceView } from '@/lib/portal/services'

// "Add a note" on a confirmed service: tells Joyful something without moving it.
export default function AddNoteModal({ service, close, sent }: { service: PortalServiceView; close: () => void; sent: () => void }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/portal/services/${service.id}/notes`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }),
      })
      if (res.ok) { sent(); return }
      const data = await res.json().catch(() => ({}))
      setError(data.error || 'Could not send your note.')
    } catch {
      setError('Could not reach Joyful. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && close()}>
      <div className="mod" role="dialog" aria-modal="true" aria-labelledby="an-t">
        <h3 id="an-t" className="fd">Add a note</h3>
        <p>{[service.serviceType, service.propertyName, service.unit].filter(Boolean).join(' · ')} · {formatYmd(service.date)}{service.time ? `, ${approxTime(service.time)}` : ''}</p>
        <div className="fld" style={{ marginTop: 14 }}>
          <label className="lbl" htmlFor="an-m">Your note for Joyful</label>
          <textarea id="an-m" className="inp" rows={3} value={message} maxLength={1000} autoFocus
            onChange={e => setMessage(e.target.value)} placeholder="e.g. Please come before noon if possible" />
        </div>
        <div className="fee f25" style={{ background: 'var(--lav)', color: 'var(--ink)' }}>
          <b>The service stays as scheduled</b>
          A note is a preference, not a confirmed change. Joyful will reply if we need to adjust anything.
        </div>
        {error && <p role="alert" style={{ color: 'var(--red)', marginTop: 12 }}>{error}</p>}
        <div className="bt" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn btn-g" onClick={close}>Close</button>
          <button className="btn btn-p" disabled={busy || !message.trim()} onClick={send}>Send to Joyful</button>
        </div>
      </div>
    </div>
  )
}
