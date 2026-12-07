'use client'

import { useState } from 'react'

const MIN = 10

export default function ChangePasswordForm() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setOk('')
    if (next.length < MIN) { setErr(`Use at least ${MIN} characters.`); return }
    if (next !== confirm) { setErr('The two new passwords don’t match.'); return }
    setBusy(true); setErr('')
    try {
      const res = await fetch('/api/portal/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) setErr(data?.error || 'Could not change the password.')
      else {
        setOk('Password changed. Other devices were signed out.')
        setCurrent(''); setNext(''); setConfirm(''); setOpen(false)
      }
    } catch {
      setErr('Could not reach Joyful. Check your connection and try again.')
    }
    setBusy(false)
  }

  if (!open) {
    return (
      <>
        {ok && <div className="lg-ok" role="status" style={{ marginTop: 16 }}>{ok}</div>}
        <button type="button" className="btn btn-g btn-sm" onClick={() => { setOpen(true); setErr('') }}>Change password</button>
      </>
    )
  }

  return (
    <form onSubmit={submit} noValidate style={{ marginTop: 18, maxWidth: 380 }}>
      {err && <div className="lg-err" role="alert">{err}</div>}
      <div className="fld">
        <label htmlFor="cp-cur">Current password</label>
        <input className="inp" id="cp-cur" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />
      </div>
      <div className="fld">
        <label htmlFor="cp-new">New password</label>
        <input className="inp" id="cp-new" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />
      </div>
      <p className="pw-rules">At least {MIN} characters.</p>
      <div className="fld">
        <label htmlFor="cp-conf">Confirm new password</label>
        <input className="inp" id="cp-conf" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn btn-p btn-sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        <button className="btn btn-g btn-sm" type="button" onClick={() => { setOpen(false); setErr('') }}>Cancel</button>
      </div>
    </form>
  )
}
