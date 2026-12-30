'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'
import ChangeModal from './ChangeModal'
import AddNoteModal from './AddNoteModal'
import EditRequestModal, { DeleteRequestModal, type EditBody, type EditOptions } from './EditRequestModal'
import { ServiceNote, ServicePhotos, ServiceRating } from './ServiceExtras'
import { APPROX_NOTE, approxTime, formatYmd } from '@/lib/portal/dates'
import type { PortalRequestDetail } from '@/lib/portal/requests'

type Photo = { id: string; thumb: string | null; full: string | null; contentType: string }

async function post(url: string, body: unknown = {}): Promise<string | null> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (res.ok) return null
    const data = await res.json().catch(() => ({}))
    return data.error || 'Something went wrong. Please try again.'
  } catch {
    return 'Could not reach Joyful. Check your connection and try again.'
  }
}

export default function RequestDetail({ r, today, editOptions }: { r: PortalRequestDetail; today: string; editOptions: EditOptions }) {
  const base = usePortalBase()
  const router = useRouter()
  const api = `/api/portal/requests/${r.id}`
  const [reveal, setReveal] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [modal, setModal] = useState<null | 'reschedule' | 'cancel' | 'edit' | 'delete' | 'note'>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [lb, setLb] = useState(-1)

  useEffect(() => {
    if (r.photoCount === 0) return
    fetch(`${api}/photos`).then(res => (res.ok ? res.json() : [])).then(setPhotos).catch(() => {})
  }, [api, r.photoCount])

  async function run(url: string, body: unknown, done: string) {
    setBusy(true)
    setError(null)
    const err = await post(url, body)
    setBusy(false)
    if (err) { setError(err); return false }
    setToast(done)
    setTimeout(() => setToast(null), 3200)
    router.refresh()
    return true
  }

  function openModal(m: 'edit' | 'delete') {
    setModalError(null)
    setModal(m)
  }

  // Edit / delete: errors stay inside the open dialog.
  async function send(method: 'PATCH' | 'DELETE', body?: EditBody): Promise<{ changed?: number } | null> {
    setBusy(true)
    setModalError(null)
    try {
      const res = await fetch(api, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setModalError(data.error || 'Something went wrong. Please try again.'); return null }
      return data
    } catch {
      setModalError('Could not reach Joyful. Check your connection and try again.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function saveEdit(body: EditBody) {
    const data = await send('PATCH', body)
    if (!data) return
    setModal(null)
    setToast(data.changed ? 'Changes saved — Joyful has been told' : 'Nothing changed')
    setTimeout(() => setToast(null), 3200)
    router.refresh()
  }

  async function confirmDelete() {
    if (!(await send('DELETE'))) return
    router.replace(`${base}/requests`)
    router.refresh()
  }

  const viewable = photos.filter(p => p.full && !p.contentType.includes('heic'))

  return (
    <div>
      <div className="dh">
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="tag">{r.reference}</span>
          <h2 className="fd" style={{ marginTop: 10 }}>{r.serviceType}</h2>
          <div className="meta">
            <span className={'chip ' + r.statusCls}><i></i>{r.statusLabel}</span>
            {r.changeRequested && <span className="chip st-info"><i></i>Change requested</span>}
            <span style={{ fontSize: 14 }}>{r.propertyName} · {r.unit}</span>
          </div>
        </div>
        {r.canEdit && (
          <>
            <button className="btn btn-g" onClick={() => openModal('edit')}><Icon n="doc" />Edit request</button>
            <button className="btn btn-g" style={{ color: '#b3364a' }} onClick={() => openModal('delete')}><Icon n="x" />Delete request</button>
          </>
        )}
        {r.service?.canAddNote && <button className="btn btn-g" onClick={() => setModal('note')}><Icon n="msg" />Add a note</button>}
        {r.canRequestChange && (
          <>
            <button className="btn btn-g" onClick={() => setModal('reschedule')}><Icon n="cal" />Request reschedule</button>
            <button className="btn btn-g" style={{ color: '#b3364a' }} onClick={() => setModal('cancel')}><Icon n="x" />Request cancellation</button>
          </>
        )}
      </div>

      {error && <div className="banner bn-gold"><span className="bi"><Icon n="alert" /></span><div><b>{error}</b></div></div>}

      {r.status === 'proposed' && r.proposed && (
        <div className="banner bn-gold">
          <span className="bi"><Icon n="cal" /></span>
          <div style={{ flex: 1 }}>
            <b>Joyful proposed {formatYmd(r.proposed.date)}{r.proposed.time ? `, ${approxTime(r.proposed.time)}` : ''}</b>
            <p>{r.proposed.note || `We can’t do ${formatYmd(r.requestedDate)} — can we come on this date instead?`}</p>
            <div className="bt">
              <button className="btn btn-p btn-sm" disabled={busy} onClick={() => run(`${api}/accept-date`, {}, 'Date accepted — your service is confirmed')}>
                <Icon n="check" />Accept new date
              </button>
              <button className="btn btn-g btn-sm" disabled={busy} onClick={() => run(`${api}/decline-date`, {}, 'Sent back to Joyful for another date')}>Decline</button>
            </div>
          </div>
        </div>
      )}
      {r.status === 'info' && (
        <div className="banner bn-gold">
          <span className="bi"><Icon n="msg" /></span>
          <div style={{ flex: 1 }}>
            <b>Joyful needs a bit more information</b>
            {r.infoQuestion && <p>{r.infoQuestion}</p>}
            <textarea className="inp" rows={2} style={{ marginTop: 12 }} placeholder="Type your answer" value={reply} onChange={e => setReply(e.target.value)} aria-label="Your reply" maxLength={2000} />
            <div className="bt">
              <button className="btn btn-p btn-sm" disabled={busy || !reply.trim()} onClick={async () => { if (await run(`${api}/reply`, { message: reply }, 'Reply sent to Joyful')) setReply('') }}>
                Send reply
              </button>
            </div>
          </div>
        </div>
      )}
      {(r.status === 'submitted' || r.status === 'review') && (
        <div className="banner bn-lav">
          <span className="bi"><Icon n="clock" /></span>
          <div>
            <b>Waiting for Joyful to confirm</b>
            <p>The requested date is not confirmed yet. Nothing appears as scheduled until Joyful confirms it — you’ll get an email.</p>
            {r.canEdit && <p>Need to change something? You can edit or delete this request until Joyful starts reviewing it.</p>}
          </div>
        </div>
      )}
      {r.changeRequested && (
        <div className="banner bn-gold">
          <span className="bi"><Icon n="repeat" /></span>
          <div>
            <b>{r.changeRequested.kind === 'cancel' ? 'Cancellation requested' : `Reschedule to ${formatYmd(r.changeRequested.newDate!)} requested`}</b>
            <p>The service stays on the calendar until Joyful approves the change. You’ll get an email either way.</p>
          </div>
        </div>
      )}
      {r.status === 'scheduled' && !r.changeRequested && (
        <div className="banner bn-sage">
          <span className="bi"><Icon n="check" /></span>
          <div><b>Confirmed · {formatYmd(r.date)}{r.time ? `, ${approxTime(r.time)}` : ''}</b><p>{r.time ? APPROX_NOTE + ' ' : ''}Anything we should know? Use Add a note. To move or cancel it, use Request reschedule or Request cancellation.</p></div>
        </div>
      )}
      {r.status === 'progress' && (
        <div className="banner bn-blue"><span className="bi"><Icon n="spark" /></span><div><b>Service in progress</b><p>Joyful is working on this unit today.</p></div></div>
      )}
      {r.status === 'cancelled' && (
        <div className="banner bn-lav">
          <span className="bi"><Icon n="x" /></span>
          <div><b>{r.declined ? 'Joyful couldn’t take this request' : 'This service was cancelled'}</b>{r.rejectReason && <p>{r.rejectReason}</p>}</div>
        </div>
      )}

      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Service details</h3></div>
            <div className="facts">
              <div><small>{['scheduled', 'progress', 'done', 'invoiced'].includes(r.status) ? 'Date' : 'Requested date'}</small><b>{formatYmd(r.status === 'proposed' ? r.requestedDate : r.date)}</b></div>
              <div><small>Time</small><b>{['scheduled', 'progress', 'done', 'invoiced'].includes(r.status) && r.time ? approxTime(r.time) : r.timePending ? 'Time pending' : 'Pending'}</b></div>
              <div><small>Property</small><b>{r.propertyName}</b></div>
              <div><small>Building / unit</small><b>{r.unit}</b></div>
              <div><small>Bedroom size</small><b>{r.roomSize}</b></div>
              <div><small>Requested by</small><b>{r.requesterName}{r.requesterRole ? ` · ${r.requesterRole}` : ''}</b></div>
              <div style={{ gridColumn: '1/-1' }}>
                <small>Access</small>
                {r.access ? (
                  <span className="code">
                    <b>{r.access.type}{r.access.detail ? ' · ' + (reveal ? r.access.detail : '••••••') : ''}</b>
                    {r.access.detail && <button onClick={() => setReveal(!reveal)}>{reveal ? 'Hide' : 'Show'}</button>}
                  </span>
                ) : <b>{r.accessHidden ? 'Hidden after completion' : '—'}</b>}
              </div>
              {r.unitNotes && <div style={{ gridColumn: '1/-1' }}><small>Notes for this unit</small><b style={{ fontWeight: 500 }}>{r.unitNotes}</b></div>}
              {r.instructions && <div style={{ gridColumn: '1/-1' }}><small>Special instructions</small><b style={{ fontWeight: 500 }}>{r.instructions}</b></div>}
              {r.linked.length > 0 && (
                <div style={{ gridColumn: '1/-1' }}>
                  <small>Sent together with</small>
                  <b style={{ fontWeight: 500 }}>
                    {r.linked.map((l, i) => (
                      <span key={l.id}>{i > 0 && ', '}<Link href={`${base}/requests/${l.id}`}>{l.reference}</Link> (unit {l.unit})</span>
                    ))}
                  </b>
                </div>
              )}
            </div>
          </section>
          {photos.length > 0 && (
            <section className="card">
              <div className="ch"><h3>Photos you attached</h3><span style={{ fontSize: 13, color: 'var(--mute)' }}>{photos.length}</span></div>
              <div className="gal">
                {photos.map((p, i) => (
                  <button key={p.id} onClick={() => { const at = viewable.indexOf(p); if (at >= 0) setLb(at) }} aria-label={'Open photo ' + (i + 1)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.thumb ? <img src={p.thumb} alt={'Photo ' + (i + 1)} /> : <span style={{ fontSize: 12, color: 'var(--mute)' }}>HEIC</span>}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="stack">
          {r.service && <ServiceRating service={r.service} />}
          <section className="card">
            <div className="ch"><h3>Activity</h3></div>
            <div className="tl">
              {r.history.map((x, i) => (
                <div key={i}><i></i><span><b>{x.text}</b><span>{x.at} · {x.by}</span></span></div>
              ))}
            </div>
          </section>
          {r.messages.length > 0 && (
            <section className="card">
              <div className="ch"><h3>Messages</h3></div>
              <div className="msgs">
                {r.messages.map((m, i) => (
                  <div key={i} className={'msg ' + (m.mine ? 'me' : 'j')}><small>{m.by} · {m.at}</small>{m.text}</div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
      {r.service && (
        <div className="stack below">
          <ServiceNote service={r.service} />
          <ServicePhotos service={r.service} />
        </div>
      )}

      {modal === 'note' && r.service && (
        <AddNoteModal service={r.service} close={() => setModal(null)} sent={() => {
          setModal(null)
          setToast('Note sent to Joyful')
          setTimeout(() => setToast(null), 3200)
          router.refresh()
        }} />
      )}
      {modal === 'edit' && (
        <EditRequestModal r={r} opts={editOptions} busy={busy} error={modalError} close={() => setModal(null)} save={saveEdit} />
      )}
      {modal === 'delete' && (
        <DeleteRequestModal reference={r.reference} unit={r.unit} busy={busy} error={modalError} close={() => setModal(null)} confirm={confirmDelete} />
      )}
      {(modal === 'reschedule' || modal === 'cancel') && (
        <ChangeModal
          r={r}
          today={today}
          closedDays={editOptions.closedDays}
          initial={modal}
          busy={busy}
          close={() => setModal(null)}
          send={async body => { if (await run(`${api}/change`, body, 'Change request sent — Joyful will confirm')) setModal(null) }}
        />
      )}
      {lb >= 0 && viewable[lb] && (
        <div className="lbx" onClick={e => e.target === e.currentTarget && setLb(-1)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewable[lb].full!} alt={'Photo ' + (lb + 1)} />
          <button className="ib x" aria-label="Close" onClick={() => setLb(-1)}><Icon n="x" /></button>
          {viewable.length > 1 && <>
            <button className="ib nx" style={{ left: 20 }} aria-label="Previous photo" onClick={() => setLb((lb - 1 + viewable.length) % viewable.length)}><Icon n="chevl" /></button>
            <button className="ib nx" style={{ right: 20 }} aria-label="Next photo" onClick={() => setLb((lb + 1) % viewable.length)}><Icon n="chev" /></button>
          </>}
        </div>
      )}
      {toast && <div className="toast" role="status"><Icon n="check" />{toast}</div>}
    </div>
  )
}
