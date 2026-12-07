export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { PORTAL_SERVICE_TYPES, ROOM_SIZES } from '@/lib/service-types'
import { UNIT_ACCESS_OPTIONS } from '@/lib/portal/constants'

// Dropdown options for the request form, from the same lists the CRM uses.
export async function GET(request: Request) {
  const guard = await requirePortalUser(request)
  if (guard.response) return guard.response
  return NextResponse.json({
    roomSizes: ROOM_SIZES,
    serviceTypes: PORTAL_SERVICE_TYPES,
    unitAccess: UNIT_ACCESS_OPTIONS,
  })
}
