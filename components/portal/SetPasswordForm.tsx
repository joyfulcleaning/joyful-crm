'use client'

import { useState } from 'react'
import Icon from './Icon'
import { usePortalHref } from './PortalBase'

const MIN = 10

// Used by the invitation link (create password) and the reset link.
export default function SetPasswordForm({ token, mode }: { token: string; mode: 'invite' | 'reset' }) {
  const href = usePortalHref()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (pw.length < MIN) { setErr(`Use at least ${MIN} characters.`); return }
    if (pw !== pw2) { setErr('The two passwords don’t match.'); return }
    setBusy(true); setErr('')
    try {
      const res = await fetch(mode === 'invite' ? '/api/portal/auth/accept-invite' : '/api/portal/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: pw }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setErr(data?.error || 'Something went wrong. Please try again.'); setBusy(false); return }
      window.location.assign(href('/home'))
    } catch {
      setErr('Could not reach Joyful. Check your connection and try again.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {err && <div className="lg-err" role="alert">{err}</div>}
      <div className="fld">
        <label htmlFor="sp-pw">{mode === 'invite' ? 'Create a password' : 'New password'}</label>
        <div className="pw">
          <input className="inp" id="sp-pw" type={show ? 'text' : 'password'} autoComplete="new-password"
            value={pw} onChange={e => { setPw(e.target.value); setErr('') }} />
          <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
            <Icon n={show ? 'eyeoff' : 'eye'} />
          </button>
        </div>
      </div>
      <p className="pw-rules">At least {MIN} characters.</p>
      <div className="fld">
        <label htmlFor="sp-pw2">Confirm password</label>
        <input className="inp" id="sp-pw2" type={show ? 'text' : 'password'} autoComplete="new-password"
          value={pw2} onChange={e => { setPw2(e.target.value); setErr('') }} />
      </div>
      <button className="btn btn-p" type="submit" disabled={busy} style={{ width: '100%', padding: 15, marginTop: 8 }}>
        {busy ? 'Saving…' : mode === 'invite' ? <>Create password and sign in <Icon n="chev" /></> : <>Save and sign in <Icon n="chev" /></>}
      </button>
    </form>
  )
}
