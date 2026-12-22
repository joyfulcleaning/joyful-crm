import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { canAccessClient, getPortalUserFromCookies, primaryClientId } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperties, propertyAddressLine } from '@/lib/portal/properties'
import { FIXED_ROOM_SIZE, PORTAL_SERVICE_TYPES, ROOM_SIZES } from '@/lib/service-types'
import { UNIT_ACCESS_OPTIONS } from '@/lib/portal/constants'
import { addDaysYmd, todayYmd } from '@/lib/portal/dates'
import { MAX_DAYS_AHEAD, MAX_UNITS_PER_SUBMISSION } from '@/lib/portal/requests'
import NewRequestForm from '@/components/portal/NewRequestForm'
import { closedDaysBetween } from '@/lib/closed-days'
import { loadClosedDays } from '@/lib/closed-days-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Request a Unit Turn' }

type Props = { searchParams: Promise<{ property?: string; date?: string }> }

// The property and "requested by" come from the user's portal profile — the
// client never types them (design decision §2).
export default async function NewRequestPage({ searchParams }: Props) {
  const [user, base, sp] = await Promise.all([getPortalUserFromCookies(), getPortalBase(), searchParams])
  if (!user) redirect(`${base}/login`)
  const properties = await loadPortalProperties(user)
  if (properties.length === 0) {
    return (
      <div className="card">
        <div className="empty"><b>No property yet</b>Joyful hasn’t assigned a property to your account. Call (919) 322-9092.</div>
        <div style={{ textAlign: 'center' }}><Link className="btn btn-g btn-sm" href={`${base}/home`}>Back to Home</Link></div>
      </div>
    )
  }
  const initial = sp.property && canAccessClient(user, sp.property) ? sp.property : primaryClientId(user)
  const today = todayYmd()
  const maxDate = addDaysYmd(today, MAX_DAYS_AHEAD)
  const closedDays = closedDaysBetween(today, maxDate, await loadClosedDays(), { portal: true })
  return (
    <NewRequestForm
      key={initial ?? 'none'}
      properties={properties.map(p => ({ id: p.id, name: p.name, address: propertyAddressLine(p) }))}
      initialProperty={initial ?? properties[0].id}
      requester={{ name: user.name, role: user.role, email: user.email, phone: user.phone }}
      roomSizes={ROOM_SIZES}
      serviceTypes={PORTAL_SERVICE_TYPES}
      fixedSizes={FIXED_ROOM_SIZE}
      accessOptions={UNIT_ACCESS_OPTIONS}
      today={today}
      maxDate={maxDate}
      closedDays={closedDays}
      maxUnits={MAX_UNITS_PER_SUBMISSION}
      prefillDate={sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date >= today ? sp.date : ''}
    />
  )
}
