'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'
import { formatYmd } from '@/lib/portal/dates'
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

export default function RequestDetail({ r, today }: { r: PortalRequestDetail; today: string }) {
  const base = usePortalBase()
  const router = useRouter()
  const api = `/api/portal/requests/${r.id}`
  const [reveal, setReveal] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [modal, setModal] = useState<null | 'reschedule' | 'cancel'>(null)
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

  const doneish = r.status === 'done' || r.status === 'invoiced'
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
            <b>Joyful proposed {formatYmd(r.proposed.date)}{r.proposed.time ? `, ${r.proposed.time}` : ''}</b>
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
          <div><b>Confirmed · {formatYmd(r.date)}{r.time ? `, ${r.time}` : ''}</b><p>Need to change it? Use Request reschedule or Request cancellation above.</p></div>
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
              <div><small>Time</small><b>{['scheduled', 'progress', 'done', 'invoiced'].includes(r.status) && r.time ? r.time : 'Pending'}</b></div>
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
          {doneish && (
            <section className="card">
              <div className="ch"><h3>Service photos</h3></div>
              <div className="lock"><Icon n="lock" />Completion photos arrive with the next portal update.</div>
            </section>
          )}
        </div>
        <div className="stack">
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

      {modal && (
        <ChangeModal
          r={r}
          today={today}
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

function ChangeModal({ r, today, initial, busy, close, send }: {
  r: PortalRequestDetail
  today: string
  initial: 'reschedule' | 'cancel'
  busy: boolean
  close: () => void
  send: (body: { kind: string; newDate: string; reason: string }) => void
}) {
  const [kind, setKind] = useState(initial)
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && close()}>
      <div className="mod" role="dialog" aria-modal="true" aria-labelledby="cm-t">
        <h3 id="cm-t" className="fd">{kind === 'cancel' ? 'Request cancellation' : 'Request reschedule'}</h3>
        <p>{r.serviceType} · {r.propertyName} · {r.unit} · {formatYmd(r.date)}{r.time ? `, ${r.time}` : ''}</p>
        <div className="seg" style={{ margin: '14px 0 16px' }}>
          <button className={kind === 'reschedule' ? 'on' : ''} onClick={() => setKind('reschedule')}>Reschedule</button>
          <button className={kind === 'cancel' ? 'on' : ''} onClick={() => setKind('cancel')}>Cancel service</button>
        </div>
        {kind === 'reschedule' && (
          <div className="fld">
            <label className="lbl" htmlFor="cm-d">New preferred date</label>
            <input id="cm-d" type="date" className="inp" min={today} value={date} onChange={e => setDate(e.target.value)} />
          </div>
        )}
        <div className="fld">
          <label className="lbl" htmlFor="cm-r">Reason</label>
          <textarea id="cm-r" className="inp" rows={2} value={reason} maxLength={1000} onChange={e => setReason(e.target.value)} placeholder="e.g. Resident extended their move-out" />
        </div>
        <div className="fee f25" style={{ background: 'var(--lav)', color: 'var(--ink)' }}>
          <b>Joyful reviews every change</b>
          The service stays on the calendar until Joyful approves it. You’ll get an email either way.
        </div>
        <div className="bt" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn btn-g" onClick={close}>Keep as is</button>
          <button className="btn btn-p" disabled={busy || !reason.trim() || (kind === 'reschedule' && !date)} onClick={() => send({ kind, newDate: date, reason })}>
            Send to Joyful
          </button>
        </div>
      </div>
    </div>
  )
}
