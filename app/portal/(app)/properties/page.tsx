import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperties, propertyAddressLine } from '@/lib/portal/properties'
import Icon from '@/components/portal/Icon'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Properties' }

export default async function PortalProperties() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  const properties = await loadPortalProperties(user)

  if (properties.length === 0) {
    return <div className="card"><div className="empty"><b>No properties yet</b>Joyful hasn’t assigned a property to your account.</div></div>
  }

  return (
    <div className="pg3">
      {properties.map(p => (
        <div className="prop" key={p.id}>
          <div className="ph"><Icon n="bldg" /></div>
          <div className="pb">
            <h3>{p.name}</h3>
            <p className="pa">{propertyAddressLine(p) || 'Address on file with Joyful'}</p>
            <div className="ps">
              <div><b>{p.propertyCode || '—'}</b><span>Property code</span></div>
              <div><b>{p.isPrimary ? 'Yes' : 'No'}</b><span>Primary</span></div>
            </div>
            <Link className="btn btn-g btn-sm" href={`${base}/properties/${p.id}`}>Details <Icon n="chev" /></Link>
          </div>
        </div>
      ))}
    </div>
  )
}
