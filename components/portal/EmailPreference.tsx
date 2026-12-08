'use client'

import { useState } from 'react'

// "Email me updates" — the user's own switch (portal_users.notifyEmail).
export default function EmailPreference({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/portal/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notifyEmail: !on }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not save.'); return }
      setOn(!!data.notifyEmail)
    } catch {
      setError('Could not reach Joyful. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="set">
      <div style={{ flex: 1 }}>
        <b>Email</b>
        <span>Confirmations, new dates, questions from Joyful, changes and reminders.{error ? ` ${error}` : ''}</span>
      </div>
      <span className={'sw' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label="Email updates" tabIndex={0}
        onClick={() => !busy && toggle()} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !busy) { e.preventDefault(); toggle() } }}
        style={{ cursor: busy ? 'wait' : 'pointer' }} />
    </div>
  )
}
