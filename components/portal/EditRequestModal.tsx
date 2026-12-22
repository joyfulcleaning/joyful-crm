'use client'

import { useState } from 'react'
import { portalRoomSize } from '@/lib/service-types'
import { portalClosedMessage, type ClosedDay } from '@/lib/closed-days'

export type EditOptions = {
  roomSizes: string[]
  serviceTypes: string[]
  // Service types that set the size themselves (offices, model units).
  fixedSizes: Record<string, string>
  accessOptions: string[]
  today: string
  maxDate: string
  // Days Joyful doesn't work (Settings → Business Hours).
  closedDays: ClosedDay[]
}

export type EditBody = {
  unit: string; roomSize: string; serviceType: string; requestedDate: string
  notes: string; accessType: string; accessDetail: string; instructions: string
}

// "Edit request" while it's still "Request received": the same fields as one
// unit of the Request a Unit Turn form.
export default function EditRequestModal({ r, opts, busy, error, close, save }: {
  r: {
    reference: string; propertyName: string; unit: string; roomSize: string; serviceType: string; requestedDate: string
    unitNotes: string | null; instructions: string | null; access: { type: string; detail: string | null } | null
  }
  opts: EditOptions
  busy: boolean
  error: string | null
  close: () => void
  save: (body: EditBody) => void
}) {
  const [f, setF] = useState<EditBody>(() => ({
    unit: r.unit,
    // The detail view shows "Model"; the form works with the stored value.
    roomSize: opts.fixedSizes[r.serviceType] ?? r.roomSize,
    serviceType: r.serviceType,
    requestedDate: r.requestedDate,
    notes: r.unitNotes ?? '',
    accessType: r.access?.type ?? '',
    accessDetail: r.access?.detail ?? '',
    instructions: r.instructions ?? '',
  }))
  const [tried, setTried] = useState(false)
  const set = (k: keyof EditBody, v: string) => setF(x => ({ ...x, [k]: v }))
  const setType = (serviceType: string) => setF(x => {
    const wasFixed = x.serviceType in opts.fixedSizes
    return { ...x, serviceType, roomSize: opts.fixedSizes[serviceType] ?? (wasFixed ? '' : x.roomSize) }
  })
  const fixed = f.serviceType in opts.fixedSizes
  const dateMoved = f.requestedDate !== r.requestedDate
  const pastDate = dateMoved && !!f.requestedDate && f.requestedDate < opts.today
  const closed = dateMoved ? opts.closedDays.find(c => c.date === f.requestedDate) : undefined
  const missing = !f.unit.trim() || !f.roomSize || !f.serviceType || !f.requestedDate || !f.accessType || (f.accessType === 'Other' && !f.accessDetail.trim())
  const bad = (cond: boolean) => (tried && cond ? ' bad' : '')

  function submit() {
    setTried(true)
    if (missing || pastDate || closed) return
    save(f)
  }

  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && !busy && close()}>
      <div className="mod er-mod" role="dialog" aria-modal="true" aria-labelledby="er-t">
        <h3 id="er-t" className="fd">Edit request</h3>
        <p>{r.reference} · {r.propertyName}</p>

        <div className="er-g">
          <div className={'fld' + bad(!f.unit.trim())}>
            <label className="lbl" htmlFor="er-u">Building / unit <em className="req">*</em></label>
            <input id="er-u" className="inp" value={f.unit} maxLength={60} onChange={e => set('unit', e.target.value)} />
          </div>
          <div className={'fld' + bad(!f.requestedDate || pastDate) + (closed ? ' bad' : '')}>
            <label className="lbl" htmlFor="er-d">Requested date <em className="req">*</em></label>
            <input id="er-d" type="date" className="inp" min={opts.today} max={opts.maxDate} value={f.requestedDate} onChange={e => set('requestedDate', e.target.value)} />
            {closed && <small className="cl-msg" role="alert">{portalClosedMessage(closed.date, closed.reason)}</small>}
          </div>
          <div className={'fld' + bad(!f.serviceType)}>
            <label className="lbl" htmlFor="er-s">Service type <em className="req">*</em></label>
            <select id="er-s" className="inp" value={f.serviceType} onChange={e => setType(e.target.value)}>
              <option value="">Select…</option>
              {opts.serviceTypes.map(x => <option key={x}>{x}</option>)}
              {f.serviceType && !opts.serviceTypes.includes(f.serviceType) && <option value={f.serviceType}>{f.serviceType}</option>}
            </select>
          </div>
          <div className={'fld' + bad(!f.roomSize)}>
            <label className="lbl" htmlFor="er-b">Bedroom size <em className="req">*</em></label>
            <select id="er-b" className="inp" value={f.roomSize} disabled={fixed} onChange={e => set('roomSize', e.target.value)}>
              <option value="">Select…</option>
              {opts.roomSizes.map(x => <option key={x}>{x}</option>)}
              {f.roomSize && !opts.roomSizes.includes(f.roomSize) && <option value={f.roomSize}>{portalRoomSize(f.roomSize)}</option>}
            </select>
          </div>
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="er-n">Notes for this unit</label>
          <input id="er-n" className="inp" value={f.notes} maxLength={500} placeholder="Optional" onChange={e => set('notes', e.target.value)} />
        </div>
        <div className="er-g">
          <div className={'fld' + bad(!f.accessType)}>
            <label className="lbl" htmlFor="er-a">Unit access <em className="req">*</em></label>
            <select id="er-a" className="inp" value={f.accessType} onChange={e => set('accessType', e.target.value)}>
              <option value="">Select access…</option>
              {opts.accessOptions.map(x => <option key={x}>{x}</option>)}
            </select>
          </div>
          <div className={'fld' + bad(f.accessType === 'Other' && !f.accessDetail.trim())}>
            <label className="lbl" htmlFor="er-ad">Access details {f.accessType === 'Other' && <em className="req">*</em>}</label>
            <input id="er-ad" className="inp" autoComplete="off" value={f.accessDetail} maxLength={200} placeholder="Lockbox code, contact name…" onChange={e => set('accessDetail', e.target.value)} />
          </div>
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="er-i">Special instructions</label>
          <textarea id="er-i" className="inp" rows={2} value={f.instructions} maxLength={1000} placeholder="Cleaning requirements or unit condition" onChange={e => set('instructions', e.target.value)} />
        </div>

        {tried && missing && <p className="nr-err">Please fill in the required fields (*).</p>}
        {tried && pastDate && <p className="nr-err">The requested date can’t be in the past.</p>}
        {error && <p className="nr-err">{error}</p>}
        <div className="bt" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn btn-g" disabled={busy} onClick={close}>Cancel</button>
          <button className="btn btn-p" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>
    </div>
  )
}

// "Delete request" confirmation.
export function DeleteRequestModal({ reference, unit, busy, error, close, confirm }: {
  reference: string; unit: string; busy: boolean; error: string | null; close: () => void; confirm: () => void
}) {
  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && !busy && close()}>
      <div className="mod" role="alertdialog" aria-modal="true" aria-labelledby="dr-t" aria-describedby="dr-p">
        <h3 id="dr-t" className="fd">Delete {reference}?</h3>
        <p id="dr-p">The request for unit <b>{unit}</b> will be removed and Joyful will be told. This can’t be undone — to ask again, send a new request.</p>
        {error && <p className="nr-err">{error}</p>}
        <div className="bt" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 18 }}>
          <button className="btn btn-g" disabled={busy} onClick={close}>Keep it</button>
          <button className="btn btn-p er-del" disabled={busy} onClick={confirm}>{busy ? 'Deleting…' : 'Delete request'}</button>
        </div>
      </div>
    </div>
  )
}
