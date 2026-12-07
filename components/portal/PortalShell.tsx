'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Icon, { PortalIconName } from './Icon'
import { usePortalBase } from './PortalBase'
import SignOutButton from './SignOutButton'
import { JOYFUL_PHONE_DISPLAY } from '@/lib/portal/constants'

// Sprint 1 navigation. Calendar, Requests and Invoices join in Sprints 2–3.
const NAV: { path: string; label: string; icon: PortalIconName }[] = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/properties', label: 'Properties', icon: 'bldg' },
  { path: '/account', label: 'Account', icon: 'user' },
]

export default function PortalShell({
  userName,
  companyLabel,
  children,
}: {
  userName: string
  companyLabel: string
  children: React.ReactNode
}) {
  const base = usePortalBase()
  const full = usePathname() || ''
  const path = base && full.startsWith(base) ? full.slice(base.length) || '/' : full
  const active = NAV.find(n => path === n.path || path.startsWith(n.path + '/'))
  const isPropertyDetail = /^\/properties\/[^/]+/.test(path)
  const title = isPropertyDetail ? 'Property' : active?.label ?? 'Client Portal'

  return (
    <div className="app">
      <aside className="side">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src="/Joyful_logo_transparent.png" alt="Joyful Cleaning Services Corp" />
        <div className="co">Client Portal<b>{companyLabel}</b></div>
        {NAV.map(n => (
          <Link key={n.path} href={base + n.path} className={'nv' + (active?.path === n.path ? ' on' : '')}>
            <Icon n={n.icon} />{n.label}
          </Link>
        ))}
        <div className="bottom">
          Questions? {JOYFUL_PHONE_DISPLAY}
          <SignOutButton />
        </div>
      </aside>
      <div className="main">
        <header className="top">
          {isPropertyDetail && (
            <Link className="back" href={base + '/properties'} style={{ textDecoration: 'none' }}>
              <Icon n="chevl" />Properties
            </Link>
          )}
          <h1 className="fd">{title}</h1>
          <span className="av" aria-hidden="true">{(userName.trim()[0] || '?').toUpperCase()}</span>
        </header>
        <main className="pg">{children}</main>
      </div>
      <nav className="mnav" aria-label="Portal">
        {NAV.map(n => (
          <Link key={n.path} href={base + n.path} className={active?.path === n.path ? 'on' : ''}>
            <Icon n={n.icon} />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
