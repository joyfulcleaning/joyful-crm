'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Icon, { PortalIconName } from './Icon'
import { usePortalBase } from './PortalBase'
import SignOutButton from './SignOutButton'
import { JOYFUL_PHONE_DISPLAY } from '@/lib/portal/constants'

// Calendar and Invoices join in Sprint 3.
const NAV: { path: string; label: string; icon: PortalIconName }[] = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/requests', label: 'Requests', icon: 'list' },
  { path: '/properties', label: 'Properties', icon: 'bldg' },
  { path: '/account', label: 'Account', icon: 'user' },
]

export default function PortalShell({
  userName,
  companyLabel,
  needsReply,
  children,
}: {
  userName: string
  companyLabel: string
  // Requests waiting on the user's answer (badge on Requests).
  needsReply: number
  children: React.ReactNode
}) {
  const base = usePortalBase()
  const full = usePathname() || ''
  const path = base && full.startsWith(base) ? full.slice(base.length) || '/' : full
  const active = NAV.find(n => path === n.path || path.startsWith(n.path + '/'))
  const isPropertyDetail = /^\/properties\/[^/]+/.test(path)
  const isRequestDetail = /^\/requests\/[^/]+/.test(path)
  const isNew = path === '/new'
  const title = isNew ? 'Request a Unit Turn' : isPropertyDetail ? 'Property' : isRequestDetail ? 'Request' : active?.label ?? 'Client Portal'
  const back = isPropertyDetail ? { href: '/properties', label: 'Properties' } : isRequestDetail ? { href: '/requests', label: 'Requests' } : null

  return (
    <div className="app">
      <aside className="side">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src="/Joyful_logo_transparent.png" alt="Joyful Cleaning Services Corp" />
        <div className="co">Client Portal<b>{companyLabel}</b></div>
        {NAV.map(n => (
          <Link key={n.path} href={base + n.path} className={'nv' + (active?.path === n.path ? ' on' : '')}>
            <Icon n={n.icon} />{n.label}
            {n.path === '/requests' && needsReply > 0 && <span className="n">{needsReply}</span>}
          </Link>
        ))}
        <Link className="btn btn-gold new" href={base + '/new'} style={{ textDecoration: 'none' }}>
          <Icon n="plus" />Request a Unit Turn
        </Link>
        <div className="bottom">
          Questions? {JOYFUL_PHONE_DISPLAY}
          <SignOutButton />
        </div>
      </aside>
      <div className="main">
        <header className="top">
          {back && (
            <Link className="back" href={base + back.href} style={{ textDecoration: 'none' }}>
              <Icon n="chevl" />{back.label}
            </Link>
          )}
          <h1 className="fd">{title}</h1>
          {!isNew && (
            <Link className="btn btn-p newb" href={base + '/new'} style={{ textDecoration: 'none' }}>
              <Icon n="plus" />Request a Unit Turn
            </Link>
          )}
          <span className="av" aria-hidden="true">{(userName.trim()[0] || '?').toUpperCase()}</span>
        </header>
        <main className="pg">{children}</main>
      </div>
      <nav className="mnav" aria-label="Portal">
        {NAV.slice(0, 2).map(n => (
          <Link key={n.path} href={base + n.path} className={active?.path === n.path ? 'on' : ''}>
            <Icon n={n.icon} />{n.label}
          </Link>
        ))}
        <Link className="plus" aria-label="Request a Unit Turn" href={base + '/new'}><Icon n="plus" /></Link>
        {NAV.slice(2).map(n => (
          <Link key={n.path} href={base + n.path} className={active?.path === n.path ? 'on' : ''}>
            <Icon n={n.icon} />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
