'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import Icon, { type PortalIconName } from './Icon'
import { usePortalBase } from './PortalBase'
import type { PortalNotification } from '@/lib/portal/notifications'

const LOOK: Record<PortalNotification['kind'], [PortalIconName, string, string]> = {
  reply: ['msg', 'var(--lav)', 'var(--indigo)'],
  info: ['msg', 'var(--gold-s)', 'var(--gold-d)'],
  proposed: ['cal', 'var(--gold-s)', 'var(--gold-d)'],
  confirmed: ['check', 'var(--sage-s)', 'var(--sage)'],
  declined: ['x', 'var(--red-s)', 'var(--red)'],
  change: ['repeat', 'var(--lav)', 'var(--indigo)'],
  done: ['cam', 'var(--sage-s)', 'var(--sage)'],
  reminder: ['clock', 'var(--lav)', 'var(--indigo)'],
}

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return `${d} d ago`
}

// The bell: loads on every page change, marks everything seen when opened.
export default function NotificationBell() {
  const base = usePortalBase()
  const path = usePathname()
  const [items, setItems] = useState<PortalNotification[]>([])
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/portal/notifications')
      .then(res => (res.ok ? res.json() : []))
      .then(list => { if (!cancelled && Array.isArray(list)) setItems(list) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [path])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const unread = items.some(n => n.unread)

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && unread) {
      fetch('/api/portal/notifications', { method: 'POST' }).catch(() => {})
      // Keep the highlight while it's open; the dot goes away now.
      setTimeout(() => setItems(list => list.map(n => ({ ...n, unread: false }))), 4000)
    }
  }

  return (
    <div style={{ position: 'relative' }} ref={box}>
      <button className="ib" aria-label="Notifications" aria-expanded={open} onClick={toggle}>
        <Icon n="bell" />{unread && !open && <span className="dot"></span>}
      </button>
      {open && (
        <div className="np">
          <h4>Notifications</h4>
          {items.length === 0 && <p style={{ padding: '4px 10px 12px', fontSize: 13.5 }}>Nothing new. Updates from Joyful show up here.</p>}
          {items.map(n => {
            const [ic, bg, col] = LOOK[n.kind]
            return (
              <Link key={n.id} href={base + n.path} className={'np-i' + (n.unread ? ' unread' : '')} onClick={() => setOpen(false)}>
                <span className="ni" style={{ background: bg, color: col }}><Icon n={ic} /></span>
                <span><b>{n.title}</b><span>{n.text} · {ago(n.at)}</span></span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
