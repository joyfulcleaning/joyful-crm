import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { canAccessClient, getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { listPortalRequests } from '@/lib/portal/requests'
import { loadPortalProperties } from '@/lib/portal/properties'
import RequestsList from '@/components/portal/RequestsList'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Requests' }

type Props = { searchParams: Promise<{ property?: string; tab?: string }> }

export default async function PortalRequests({ searchParams }: Props) {
  const [user, base, sp] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), searchParams])
  if (!user) redirect(`${base}/login`)
  // A property the user doesn't have is ignored, not an error.
  const propertyId = sp.property && canAccessClient(user, sp.property) ? sp.property : undefined
  const [requests, properties] = await Promise.all([listPortalRequests(user), loadPortalProperties(user)])
  return (
    <RequestsList
      requests={requests}
      properties={properties.map(p => ({ id: p.id, name: p.name }))}
      initialProperty={propertyId ?? null}
      initialTab={sp.tab ?? null}
    />
  )
}
