import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { canAccessClient, getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { todayYmd } from '@/lib/portal/dates'
import { parseFilters } from '@/lib/portal/request-filters'
import { listPortalRequests } from '@/lib/portal/requests'
import { listPortalServices, serviceListItem } from '@/lib/portal/services'
import { loadPortalProperties } from '@/lib/portal/properties'
import RequestsList from '@/components/portal/RequestsList'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Requests' }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function PortalRequests({ searchParams }: Props) {
  const [user, base, sp] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), searchParams])
  if (!user) redirect(`${base}/login`)
  const initial = parseFilters(sp)
  // A property the user doesn't have is ignored, not an error.
  if (initial.property && !canAccessClient(user, initial.property)) initial.property = null
  const [requests, services, properties] = await Promise.all([listPortalRequests(user), listPortalServices(user), loadPortalProperties(user)])
  // Services that came from a portal request are already shown by it.
  const scheduled = services.filter(s => !s.request).map(serviceListItem)
  return (
    <RequestsList
      requests={[...requests, ...scheduled]}
      properties={properties.map(p => ({ id: p.id, name: p.name }))}
      initial={initial}
      today={todayYmd()}
    />
  )
}
