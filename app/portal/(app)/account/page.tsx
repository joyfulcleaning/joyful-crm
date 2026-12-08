import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperties } from '@/lib/portal/properties'
import ChangePasswordForm from '@/components/portal/ChangePasswordForm'
import SignOutButton from '@/components/portal/SignOutButton'
import { JOYFUL_PHONE_DISPLAY } from '@/lib/portal/constants'
import { prisma } from '@/lib/prisma'
import EmailPreference from '@/components/portal/EmailPreference'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Account' }

export default async function PortalAccount() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  const [properties, prefs] = await Promise.all([
    loadPortalProperties(user),
    prisma.portalUser.findUnique({ where: { id: user.id }, select: { notifyEmail: true } }),
  ])

  return (
    <div className="g2">
      <section className="card">
        <div className="ch"><h3>Account</h3></div>
        <div className="facts" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          <div><small>Name</small><b>{user.name}</b></div>
          <div><small>Role</small><b>{user.role || '—'}</b></div>
          <div><small>Email</small><b style={{ overflowWrap: 'anywhere' }}>{user.email}</b></div>
          <div><small>Phone</small><b>{user.phone || '—'}</b></div>
        </div>
        <p className="nf-sm" style={{ marginTop: 14 }}>
          These details appear on your requests. To change them, contact Joyful at {JOYFUL_PHONE_DISPLAY}.
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 auto' }}><ChangePasswordForm /></div>
          <SignOutButton className="btn btn-red btn-sm" />
        </div>
      </section>
      <section className="card">
        <div className="ch"><h3>Notifications</h3></div>
        <EmailPreference initial={prefs?.notifyEmail ?? true} />
        <p className="nf-sm" style={{ marginTop: 10 }}>Updates also appear under the bell at the top of the portal.</p>
        <div className="ch" style={{ marginTop: 22 }}><h3>Your properties</h3></div>
        {properties.map(p => (
          <div className="set" key={p.id}>
            <div style={{ flex: 1 }}>
              <b>{p.name}</b>
              <span>
                {p.isPrimary ? 'Primary property · ' : ''}
                Service photos {p.photoAccess ? 'enabled' : 'not enabled yet'} ·
                Day-before reminders {p.reminders ? 'on' : 'off'}
              </span>
            </div>
          </div>
        ))}
        {properties.length > 0 && <p className="nf-sm" style={{ marginTop: 10 }}>Photos and reminders are turned on by Joyful for each property.</p>}
        {properties.length === 0 && <div className="empty"><b>No properties yet</b>Contact Joyful to get access.</div>}
      </section>
    </div>
  )
}
