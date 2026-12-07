import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperties, propertyAddressLine } from '@/lib/portal/properties'
import { firstName, greeting, longToday } from '@/lib/portal/format'
import Icon from '@/components/portal/Icon'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Home' }

export default async function PortalHome() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  const properties = await loadPortalProperties(user)

  return (
    <div>
      <section className="hello">
        <small>{longToday()}</small>
        <h2 className="fd">{greeting()}, {firstName(user.name)}.</h2>
        <p>
          {properties.length === 1
            ? `You have access to ${properties[0].name}.`
            : `You have access to ${properties.length} properties.`}
        </p>
      </section>
      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch">
              <h3>Your properties</h3>
              <Link className="lnk" href={`${base}/properties`} style={{ textDecoration: 'none' }}>See all</Link>
            </div>
            {properties.length === 0 && (
              <div className="empty"><b>No properties yet</b>Joyful hasn’t assigned a property to your account.</div>
            )}
            {properties.map(p => (
              <Link key={p.id} className="prop-link" href={`${base}/properties/${p.id}`}>
                <span className="pi"><Icon n="bldg" /></span>
                <span className="tx">
                  <b>{p.name}{p.isPrimary && <span className="tag" style={{ marginLeft: 8 }}>Primary</span>}</b>
                  <span>{propertyAddressLine(p) || 'Address on file with Joyful'}</span>
                </span>
                <Icon n="chev" />
              </Link>
            ))}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Coming soon</h3></div>
            <p style={{ fontSize: 14 }}>
              Unit turn requests, your service calendar, completion photos and invoices will appear here as Joyful
              turns them on.
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}
