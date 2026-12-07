import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { canAccessClient, getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperty } from '@/lib/portal/properties'
import Icon from '@/components/portal/Icon'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Property' }

type Props = { params: Promise<{ id: string }> }

export default async function PortalPropertyDetail({ params }: Props) {
  const [user, base, { id }] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), params])
  if (!user) redirect(`${base}/login`)

  // Same answer whether the id belongs to someone else or doesn't exist.
  const property = canAccessClient(user, id) ? await loadPortalProperty(user, id) : null
  if (!property) {
    return (
      <div className="card">
        <div className="lock"><Icon n="lock" />You don’t have access to this property. If you think you should, contact Joyful.</div>
        <Link className="btn btn-g btn-sm" href={`${base}/properties`} style={{ marginTop: 16 }}>Back to your properties</Link>
      </div>
    )
  }

  return (
    <div className="g2">
      <section className="card">
        <div className="ch"><h3>{property.name}</h3>{property.isPrimary && <span className="tag">Primary</span>}</div>
        <div className="facts" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          <div><small>Property code</small><b>{property.propertyCode || '—'}</b></div>
          <div><small>City</small><b>{[property.city, property.state].filter(Boolean).join(', ') || '—'}</b></div>
          <div style={{ gridColumn: '1/-1' }}><small>Address</small><b>{[property.address, property.zip].filter(Boolean).join(' ') || '—'}</b></div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
          <Link className="btn btn-p btn-sm" href={`${base}/new?property=${property.id}`}><Icon n="plus" />Request a Unit Turn</Link>
          <Link className="btn btn-g btn-sm" href={`${base}/requests?property=${property.id}`}>See requests <Icon n="chev" /></Link>
        </div>
      </section>
      <section className="card">
        <div className="ch"><h3>Service photos</h3></div>
        <div className="set">
          <div style={{ flex: 1 }}>
            <b>Completion photos</b>
            <span>{property.photoAccess
              ? 'Enabled by Joyful — you’ll see photos on completed services.'
              : 'Not enabled yet. Joyful turns this on for your property.'}</span>
          </div>
          <span className={'chip ' + (property.photoAccess ? 'st-sch' : 'st-sub')}><i></i>{property.photoAccess ? 'On' : 'Off'}</span>
        </div>
      </section>
    </div>
  )
}
