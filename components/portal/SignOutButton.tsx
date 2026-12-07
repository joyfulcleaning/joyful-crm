'use client'

import { useState } from 'react'
import Icon from './Icon'
import { usePortalHref } from './PortalBase'

export function useSignOut() {
  const href = usePortalHref()
  const [busy, setBusy] = useState(false)
  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      await fetch('/api/portal/auth/logout', { method: 'POST' })
    } finally {
      window.location.assign(href('/login'))
    }
  }
  return { signOut, busy }
}

export default function SignOutButton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const { signOut, busy } = useSignOut()
  return (
    <button type="button" className={className} style={style} onClick={signOut} disabled={busy}>
      <Icon n="out" />{busy ? 'Signing out…' : 'Sign out'}
    </button>
  )
}
