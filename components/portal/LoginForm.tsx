'use client'

import { useState } from 'react'
import Icon from './Icon'
import { usePortalHref } from './PortalBase'

export default function LoginForm() {
  const href = usePortalHref()
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!email.trim() || !pw) { setErr('Enter your email and password.'); return }
    setBusy(true); setErr('')
    try {
      const res = await fetch('/api/portal/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: pw, remember }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setErr(data?.error || 'Could not sign in. Please try again.'); setBusy(false); return }
      window.location.assign(href('/home'))
    } catch {
      setErr('Could not reach Joyful. Check your connection and try again.')
      setBusy(false)
    }
  }

  async function sendReset(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!email.trim()) { setErr('Enter the email you sign in with.'); return }
    setBusy(true); setErr('')
    try {
      const res = await fetch('/api/portal/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) setErr(data?.error || 'Could not send the email. Please try again.')
      else setForgotSent(true)
    } catch {
      setErr('Could not reach Joyful. Check your connection and try again.')
    }
    setBusy(false)
  }

  if (forgot) {
    return (
      <form onSubmit={sendReset} noValidate>
        <span className="ey">Client Portal</span>
        <h2 className="fd">Reset password</h2>
        <p>Enter the email you sign in with and we’ll send you a link to choose a new password.</p>
        {err && <div className="lg-err" role="alert">{err}</div>}
        {forgotSent && (
          <div className="lg-ok" role="status">
            If that email has a portal account, a reset link is on its way. It expires in 1 hour.
          </div>
        )}
        <div className="fld">
          <label htmlFor="pt-email">Email</label>
          <input className="inp" id="pt-email" type="email" autoComplete="username" value={email}
            onChange={e => { setEmail(e.target.value); setErr('') }} />
        </div>
        <button className="btn btn-p" type="submit" disabled={busy} style={{ width: '100%', padding: 15 }}>
          {busy ? 'Sending…' : 'Email me a reset link'}
        </button>
        <div className="row-b" style={{ marginTop: 18, justifyContent: 'center' }}>
          <button type="button" className="lnk" onClick={() => { setForgot(false); setForgotSent(false); setErr('') }}>
            Back to sign in
          </button>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={submit} method="post" noValidate>
      <span className="ey">Client Portal</span>
      <h2 className="fd">Welcome back</h2>
      <p>Sign in with the email and password you set up from Joyful’s invitation.</p>
      {err && <div className="lg-err" role="alert">{err}</div>}
      <div className="fld">
        <label htmlFor="pt-email">Email</label>
        <input className="inp" id="pt-email" name="username" type="email" autoComplete="username"
          placeholder="you@company.com" value={email} onChange={e => { setEmail(e.target.value); setErr('') }} />
      </div>
      <div className="fld">
        <label htmlFor="pt-pw">Password</label>
        <div className="pw">
          <input className="inp" id="pt-pw" name="password" type={show ? 'text' : 'password'} autoComplete="current-password"
            value={pw} onChange={e => { setPw(e.target.value); setErr('') }} />
          <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
            <Icon n={show ? 'eyeoff' : 'eye'} />
          </button>
        </div>
      </div>
      <div className="row-b">
        <label className="chk"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Remember me</label>
        <button type="button" className="lnk" onClick={() => { setForgot(true); setErr('') }}>Forgot password?</button>
      </div>
      <button className="btn btn-p" type="submit" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <Icon n="chev" /></>}</button>
    </form>
  )
}
