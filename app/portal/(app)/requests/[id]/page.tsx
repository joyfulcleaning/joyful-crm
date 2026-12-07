import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { getPortalRequest } from '@/lib/portal/requests'
import { todayYmd } from '@/lib/portal/dates'
import Icon from '@/components/portal/Icon'
import RequestDetail from '@/components/portal/RequestDetail'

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
  return <RequestDetail r={result.request} today={todayYmd()} />
}
