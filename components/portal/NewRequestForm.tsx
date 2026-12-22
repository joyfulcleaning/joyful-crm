'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { portalRoomSize } from '@/lib/service-types'
import { portalClosedMessage, type ClosedDay } from '@/lib/closed-days'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'

type Row = { k: string; unit: string; roomSize: string; serviceType: string; requestedDate: string; notes: string }
type Created = { id: string; reference: string; unit: string }

const MAX_PHOTOS = 10
const MAX_BYTES = 10 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/heic', 'image/webp']

const newRow = (date = ''): Row => ({ k: crypto.randomUUID(), unit: '', roomSize: '', serviceType: '', requestedDate: date, notes: '' })
const norm = (u: string) => u.trim().toLowerCase().replace(/\s+/g, ' ')

// Windows often reports HEIC files with no type.
function photoType(f: File): string {
  if (f.type) return f.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : f.type.toLowerCase()
  return /\.heic$/i.test(f.name) ? 'image/heic' : ''
}

export default function NewRequestForm(props: {
  properties: { id: string; name: string; address: string }[]
  initialProperty: string
  requester: { name: string; role: string | null; email: string; phone: string | null }
  roomSizes: string[]
  serviceTypes: string[]
  // Service types that set the size themselves (offices, model units).
  fixedSizes: Record<string, string>
  accessOptions: string[]
  today: string
  maxDate: string
  // Days Joyful doesn't work (Settings → Business Hours); refused here and on the server.
  closedDays: ClosedDay[]
  maxUnits: number
  prefillDate: string
}) {
  const base = usePortalBase()
  const router = useRouter()
  const { requester } = props
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [propertyId, setPropertyId] = useState(props.initialProperty)
  const [rows, setRows] = useState<Row[]>(() => [newRow(props.prefillDate)])
  const [access, setAccess] = useState('')
  const [accessDetail, setAccessDetail] = useState('')
  const [instructions, setInstructions] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const [photoErr, setPhotoErr] = useState('')
  const [tried, setTried] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<null | { requests: Created[]; photoProblems: number }>(null)
  const [active, setActive] = useState<{ unit: string; reference: string }[]>([])

  const property = props.properties.find(p => p.id === propertyId) ?? props.properties[0]

  // Units of this property that already have an active request.
  useEffect(() => {
    let cancelled = false
    fetch(`/api/portal/requests/active-units?property=${encodeURIComponent(propertyId)}`)
      .then(res => (res.ok ? res.json() : []))
      .then(list => { if (!cancelled) setActive(Array.isArray(list) ? list : []) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [propertyId])

  // Browsers can't preview HEIC; those show as a tag instead.
  const previews = useMemo(() => photos.map(f => (photoType(f) === 'image/heic' ? '' : URL.createObjectURL(f))), [photos])
  useEffect(() => () => previews.forEach(u => u && URL.revokeObjectURL(u)), [previews])

  const setRow = (k: string, field: keyof Row, value: string) => setRows(rs => rs.map(r => (r.k === k ? { ...r, [field]: value } : r)))
  const setType = (k: string, serviceType: string) => setRows(rs => rs.map(r => {
    if (r.k !== k) return r
    const wasFixed = r.serviceType in props.fixedSizes
    return { ...r, serviceType, roomSize: props.fixedSizes[serviceType] ?? (wasFixed ? '' : r.roomSize) }
  }))
  const bad = (r: Row, f: keyof Row) => tried && !String(r[f]).trim()
  const accessBad = !access || (access === 'Other' && !accessDetail.trim())
  const anyMissing = accessBad || rows.some(r => !r.unit.trim() || !r.roomSize || !r.serviceType || !r.requestedDate)
  const pastDate = rows.some(r => r.requestedDate && r.requestedDate < props.today)
  const closedMap = useMemo(() => new Map(props.closedDays.map(c => [c.date, c.reason])), [props.closedDays])
  const closedRows = rows.filter(r => r.requestedDate && closedMap.has(r.requestedDate))

  const dupes = useMemo(() => {
    const seen = new Map<string, string[]>()
    for (const r of rows) {
      const n = norm(r.unit)
      if (!n) continue
      const refs = active.filter(a => norm(a.unit) === n).map(a => a.reference)
      if (refs.length) seen.set(r.unit.trim(), refs)
    }
    return [...seen.entries()]
  }, [rows, active])

  function addPhotos(list: FileList | null) {
    if (!list) return
    const files = Array.from(list)
    const ok = files.filter(f => TYPES.includes(photoType(f)) && f.size <= MAX_BYTES)
    setPhotoErr(ok.length < files.length ? 'Only JPG, PNG, HEIC or WEBP photos up to 10 MB each.' : '')
    setPhotos(p => [...p, ...ok].slice(0, MAX_PHOTOS))
  }

  async function uploadPhotos(requestId: string): Promise<number> {
    let problems = 0
    for (let i = 0; i < photos.length; i++) {
      const f = photos[i]
      const contentType = photoType(f)
      try {
        const api = `/api/portal/requests/${requestId}/photos`
        const prep = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prepare: true, contentType, size: f.size }) })
        if (!prep.ok) { problems++; continue }
        const { uploadUrl, storagePath } = await prep.json()
        const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: f })
        if (!put.ok) { problems++; continue }
        const done = await fetch(api, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storagePath, contentType, size: f.size, fileName: f.name, last: i === photos.length - 1 }),
        })
        if (!done.ok) problems++
      } catch {
        problems++
      }
    }
    return problems
  }

  async function submit() {
    setTried(true)
    setError(null)
    if (anyMissing || pastDate || closedRows.length > 0) return
    setSending(true)
    try {
      const res = await fetch('/api/portal/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId,
          propertyId,
          units: rows.map(r => ({ unit: r.unit, roomSize: r.roomSize, serviceType: r.serviceType, requestedDate: r.requestedDate, notes: r.notes })),
          accessType: access,
          accessDetail,
          instructions,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not send your request. Please try again.'); return }
      const created: Created[] = data.requests
      const photoProblems = photos.length ? await uploadPhotos(created[0].id) : 0
      setSent({ requests: created, photoProblems })
      window.scrollTo(0, 0)
      router.refresh()
    } catch {
      setError('Could not reach Joyful. Check your connection and try again — your request won’t be sent twice.')
    } finally {
      setSending(false)
    }
  }

  function reset() {
    setSubmissionId(crypto.randomUUID())
    setRows([newRow()])
    setAccess('')
    setAccessDetail('')
    setInstructions('')
    setPhotos([])
    setTried(false)
    setSent(null)
    setError(null)
  }

  if (sent) {
    const many = sent.requests.length > 1
    return (
      <div className="card done-s">
        <div className="big"><Icon n="check" /></div>
        <h2 className="fd">Request received</h2>
        <p>{many ? `${sent.requests.length} linked requests were created:` : 'Your request reference is'} <b>{sent.requests.map(r => r.reference).join(', ')}</b>.</p>
        <p style={{ marginTop: 10, fontSize: 14 }}>
          <b>The requested date is not confirmed yet.</b> Joyful will review availability and email you as soon as it’s confirmed or if another date is proposed.
        </p>
        {sent.photoProblems > 0 && (
          <p className="nr-err">{sent.photoProblems} photo{sent.photoProblems === 1 ? '' : 's'} couldn’t be attached. You can send them to Joyful by email.</p>
        )}
        <div className="bt">
          <Link className="btn btn-p" href={many ? `${base}/requests` : `${base}/requests/${sent.requests[0].id}`}>{many ? 'View requests' : 'View request'}</Link>
          <button className="btn btn-g" onClick={reset}>Request another unit turn</button>
        </div>
      </div>
    )
  }

  return (
    <div className="nf">
      <header className="nf-h">
        <div><h2>Request a Unit Turn</h2><p>Requested dates are reviewed by Joyful before they’re confirmed.</p></div>
        <Link className="nf-x" aria-label="Close" href={`${base}/home`}><Icon n="x" /></Link>
      </header>
      <div className="nf-b">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 14px', borderRadius: 14, background: 'var(--lav)' }}>
            <span style={{ width: 36, height: 36, borderRadius: 10, background: '#fff', color: 'var(--indigo)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon n="bldg" /></span>
            <div style={{ minWidth: 0 }} className="nf-prop">
              <small style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--indigo)' }}>Property</small>
              {props.properties.length > 1 ? (
                <select value={propertyId} onChange={e => setPropertyId(e.target.value)} aria-label="Property">
                  {props.properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              ) : <b style={{ display: 'block', color: 'var(--ink)' }}>{property.name}</b>}
              <span style={{ display: 'block', fontSize: 13, color: 'var(--ink)', overflowWrap: 'anywhere' }}>{property.address || 'Address on file with Joyful'}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 14px', borderRadius: 14, background: 'var(--lav)' }}>
            <span style={{ width: 36, height: 36, borderRadius: 10, background: '#fff', color: 'var(--indigo)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon n="user" /></span>
            <div style={{ minWidth: 0 }}>
              <small style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--indigo)' }}>Requested by{requester.role ? ` · ${requester.role}` : ''}</small>
              <b style={{ display: 'block', color: 'var(--ink)' }}>{requester.name}</b>
              <span style={{ display: 'block', fontSize: 13, color: 'var(--ink)', overflowWrap: 'anywhere' }}>{[requester.email, requester.phone].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
        </div>
        <small className="nf-sm" style={{ margin: '8px 0 6px' }}><Icon n="lock" />Filled in from your client profile. To change it, contact Joyful.</small>

        <div className="nf-units">
          <div className="nf-uh"><span>Building / unit <i>*</i></span><span>Bedroom size <i>*</i></span><span>Service type <i>*</i></span><span>Requested date <i>*</i></span><span></span></div>
          {rows.map((r, i) => (
            <div className="nf-ur" key={r.k}>
              <div className={'nf-f' + (bad(r, 'unit') ? ' bad' : '')}>
                <label className="m-lbl">Building / unit *</label>
                <input placeholder="e.g. 1090-106" value={r.unit} maxLength={60} onChange={e => setRow(r.k, 'unit', e.target.value)} aria-label={'Unit ' + (i + 1)} />
              </div>
              <div className={'nf-f' + (bad(r, 'roomSize') ? ' bad' : '')}>
                <label className="m-lbl">Bedroom size *</label>
                <select value={r.roomSize} disabled={r.serviceType in props.fixedSizes} onChange={e => setRow(r.k, 'roomSize', e.target.value)} aria-label={'Bedroom size ' + (i + 1)}>
                  <option value="">Select…</option>
                  {props.roomSizes.map(x => <option key={x}>{x}</option>)}
                  {r.roomSize && !props.roomSizes.includes(r.roomSize) && <option value={r.roomSize}>{portalRoomSize(r.roomSize)}</option>}
                </select>
              </div>
              <div className={'nf-f' + (bad(r, 'serviceType') ? ' bad' : '')}>
                <label className="m-lbl">Service type *</label>
                <select value={r.serviceType} onChange={e => setType(r.k, e.target.value)} aria-label={'Service ' + (i + 1)}>
                  <option value="">Select…</option>
                  {props.serviceTypes.map(x => <option key={x}>{x}</option>)}
                </select>
              </div>
              <div className={'nf-f' + (bad(r, 'requestedDate') || (r.requestedDate && (r.requestedDate < props.today || closedMap.has(r.requestedDate))) ? ' bad' : '')}>
                <label className="m-lbl">Requested date *</label>
                <input type="date" min={props.today} max={props.maxDate} value={r.requestedDate} onChange={e => setRow(r.k, 'requestedDate', e.target.value)} aria-label={'Date ' + (i + 1)} />
              </div>
              <button className="nf-rm" aria-label="Remove unit" disabled={rows.length === 1} onClick={() => setRows(rows.filter(x => x.k !== r.k))}><Icon n="x" /></button>
              <div className="nf-f nf-rn">
                <input placeholder="Notes for this unit (optional)" value={r.notes} maxLength={500} onChange={e => setRow(r.k, 'notes', e.target.value)} aria-label={'Notes for unit ' + (i + 1)} />
              </div>
            </div>
          ))}
          {rows.length < props.maxUnits && (
            <button className="nf-add" onClick={() => setRows([...rows, newRow(rows[rows.length - 1].requestedDate)])}><Icon n="plus" />Add another unit</button>
          )}
          {closedRows.length > 0 && (
            <div className="nf-warn nf-closed" role="alert">
              <Icon n="alert" />
              <span>{[...new Set(closedRows.map(r => r.requestedDate))].map(d => portalClosedMessage(d, closedMap.get(d) ?? '')).join(' ')}</span>
            </div>
          )}
          {dupes.length > 0 && (
            <div className="nf-warn">
              <Icon n="alert" />
              <span>{dupes.map(([u, refs]) => `${u} already has an active request (${refs.join(', ')})`).join(' · ')}. You can still send it — Joyful will review it.</span>
            </div>
          )}
        </div>

        <div className="nf-g2">
          <div className={'nf-f' + (tried && !access ? ' bad' : '')}>
            <label htmlFor="nf-a">Unit access <i>*</i></label>
            <select id="nf-a" value={access} onChange={e => setAccess(e.target.value)}>
              <option value="">Select access…</option>
              {props.accessOptions.map(x => <option key={x}>{x}</option>)}
            </select>
          </div>
          <div className={'nf-f' + (tried && access === 'Other' && !accessDetail.trim() ? ' bad' : '')}>
            <label htmlFor="nf-ad">Access details {access === 'Other' && <i>*</i>}</label>
            <input id="nf-ad" autoComplete="off" placeholder="Lockbox code, contact name…" value={accessDetail} maxLength={200} onChange={e => setAccessDetail(e.target.value)} />
            <small className="nf-sm"><Icon n="lock" />Protected — only Joyful sees it.</small>
          </div>
        </div>
        <div className="nf-f">
          <label htmlFor="nf-n">Special instructions</label>
          <textarea id="nf-n" rows={2} placeholder="Cleaning requirements or unit condition" value={instructions} maxLength={1000} onChange={e => setInstructions(e.target.value)} />
        </div>
        <div className="nf-opts">
          <label className="nf-up">
            <Icon n="cam" />
            {photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''} attached` : 'Attach photos of unit condition (optional)'}
            <input type="file" accept="image/jpeg,image/png,image/heic,image/webp,.heic" multiple className="sr" onChange={e => { addPhotos(e.target.files); e.target.value = '' }} />
          </label>
          {photos.length > 0 && (
            <div className="thumbs sm" style={{ marginTop: 0 }}>
              {photos.map((f, i) => previews[i]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img key={i} src={previews[i]} alt="" title={f.name} onClick={() => setPhotos(p => p.filter((_, j) => j !== i))} style={{ cursor: 'pointer' }} />
                : <span key={i} title={f.name} className="tag" style={{ cursor: 'pointer' }} onClick={() => setPhotos(p => p.filter((_, j) => j !== i))}>HEIC</span>)}
            </div>
          )}
        </div>
        {photos.length > 0 && <p className="up-list">Tap a photo to remove it. Up to {MAX_PHOTOS}.</p>}
        {photoErr && <p className="nr-err">{photoErr}</p>}
        {tried && anyMissing && <p className="nr-err">Please fill in the required fields (*).</p>}
        {tried && pastDate && <p className="nr-err">The requested date can’t be in the past.</p>}
        {error && <p className="nr-err">{error}</p>}
      </div>
      <footer className="nf-ft">
        <Link className="btn btn-g" href={`${base}/home`}>Cancel</Link>
        <button className="btn btn-p" disabled={sending} onClick={submit}>
          <Icon n="plus" />{sending ? 'Sending…' : `Submit ${rows.length > 1 ? rows.length + ' unit turns' : 'request'}`}
        </button>
      </footer>
    </div>
  )
}
