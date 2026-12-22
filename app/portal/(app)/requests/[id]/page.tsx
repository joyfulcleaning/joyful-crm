import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { getPortalRequest, MAX_DAYS_AHEAD } from '@/lib/portal/requests'
import { addDaysYmd, todayYmd } from '@/lib/portal/dates'
import { UNIT_ACCESS_OPTIONS } from '@/lib/portal/constants'
import { FIXED_ROOM_SIZE, PORTAL_SERVICE_TYPES, ROOM_SIZES } from '@/lib/service-types'
import Icon from '@/components/portal/Icon'
import RequestDetail from '@/components/portal/RequestDetail'
import { closedDaysBetween } from '@/lib/closed-days'
import { loadClosedDays } from '@/lib/closed-days-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Request' }

type Props = { params: Promise<{ id: string }> }

export default async function PortalRequestPage({ params }: Props) {
  const [user, base, { id }] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), params])
  if (!user) redirect(`${base}/login`)

  const result = await getPortalRequest(user, id)
  if (result.status !== 200) {
    return (
      <div className="card">
        <div className="lock">
          <Icon n="lock" />
          {result.status === 403
            ? 'You don’t have access to this request. If you think you should, contact Joyful.'
            : 'We couldn’t find this request.'}
        </div>
        <Link className="btn btn-g btn-sm" href={`${base}/requests`} style={{ marginTop: 16 }}>Back to your requests</Link>
      </div>
    )
  }
  const today = todayYmd()
  const maxDate = addDaysYmd(today, MAX_DAYS_AHEAD)
  const closedDays = closedDaysBetween(today, maxDate, await loadClosedDays(), { portal: true })
  return (
    <RequestDetail
      r={result.request}
      today={today}
      editOptions={{
        roomSizes: ROOM_SIZES, serviceTypes: PORTAL_SERVICE_TYPES, fixedSizes: FIXED_ROOM_SIZE,
        accessOptions: UNIT_ACCESS_OPTIONS, today, maxDate, closedDays,
      }}
    />
  )
}
