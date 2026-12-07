'use client'

import { useState } from 'react'
import Icon from './Icon'
import { usePortalHref } from './PortalBase'
import { useSignOut } from './SignOutButton'

const MIN = 10

// First sign-in (or after Joyful resets the password): the user replaces the
// temporary password before they can use the portal.
export default function ForcedPasswordForm() {
  const href = usePortalHref()
  const { signOut } = useSignOut()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!current) { setErr('Enter the temporary password Joyful gave you.'); return }
    if (next.length < MIN) { setErr(`Use at least ${MIN} characters.`); return }
    if (next !== confirm) { setErr('The two new passwords don’t match.'); return }
    if (next === current) { setErr('Choose a password different from the temporary one.'); return }
    setBusy(true); setErr('')
    try {
      const res = await fetch('/api/portal/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setErr(data?.error || 'Could not save the password.'); setBusy(false); return }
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
        <label htmlFor="fp-cur">Temporary password</label>
        <input className="inp" id="fp-cur" type={show ? 'text' : 'password'} autoComplete="current-password"
          value={current} onChange={e => { setCurrent(e.target.value); setErr('') }} />
      </div>
      <div className="fld">
        <label htmlFor="fp-new">New password</label>
        <div className="pw">
          <input className="inp" id="fp-new" type={show ? 'text' : 'password'} autoComplete="new-password"
            value={next} onChange={e => { setNext(e.target.value); setErr('') }} />
          <button type="button" aria-label={show ? 'Hide passwords' : 'Show passwords'} onClick={() => setShow(!show)}>
            <Icon n={show ? 'eyeoff' : 'eye'} />
          </button>
        </div>
      </div>
      <p className="pw-rules">At least {MIN} characters.</p>
      <div className="fld">
        <label htmlFor="fp-conf">Confirm new password</label>
        <input className="inp" id="fp-conf" type={show ? 'text' : 'password'} autoComplete="new-password"
          value={confirm} onChange={e => { setConfirm(e.target.value); setErr('') }} />
      </div>
      <button className="btn btn-p" type="submit" disabled={busy} style={{ width: '100%', padding: 15, marginTop: 8 }}>
        {busy ? 'Saving…' : <>Save and continue <Icon n="chev" /></>}
      </button>
      <div className="row-b" style={{ marginTop: 18, justifyContent: 'center' }}>
        <button type="button" className="lnk" onClick={signOut}>Sign out</button>
      </div>
    </form>
  )
}
