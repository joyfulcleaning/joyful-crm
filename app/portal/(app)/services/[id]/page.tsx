import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { getPortalService, portalServiceMessages } from '@/lib/portal/services'
import { todayYmd } from '@/lib/portal/dates'
import Icon from '@/components/portal/Icon'
import ServiceDetail from '@/components/portal/ServiceDetail'
import { addDaysYmd } from '@/lib/portal/dates'
import { MAX_DAYS_AHEAD } from '@/lib/portal/requests'
import { closedDaysBetween } from '@/lib/closed-days'
import { loadClosedDays } from '@/lib/closed-days-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Service' }

type Props = { params: Promise<{ id: string }> }

// A service of the user's property. Services that came from a portal request
// open on the request, which shows the whole story.
export default async function PortalServicePage({ params }: Props) {
  const [user, base, { id }] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), params])
  if (!user) redirect(`${base}/login`)
  const result = await getPortalService(user, id)
  if (result.status === 200 && result.service.request) redirect(`${base}/requests/${result.service.request.id}`)
  if (result.status !== 200) {
    return (
      <div className="card">
        <div className="lock">
          <Icon n="lock" />
          {result.status === 403 ? 'You don’t have access to this service. If you think you should, contact Joyful.' : 'We couldn’t find this service.'}
        </div>
        <Link className="btn btn-g btn-sm" href={`${base}/requests`} style={{ marginTop: 16 }}>Back to your requests</Link>
      </div>
    )
  }
  const today = todayYmd()
  const closedDays = closedDaysBetween(today, addDaysYmd(today, MAX_DAYS_AHEAD), await loadClosedDays(), { portal: true })
  const messages = await portalServiceMessages(user, id)
  return <ServiceDetail s={result.service} messages={messages} today={today} closedDays={closedDays} />
}
