import { prisma } from '@/lib/prisma'
import type { PortalPrincipal } from './session'
import { portalClientIds } from './auth'

// The only Client fields a portal user ever receives. Internal notes, pricing,
// payment terms and contact details stay in the CRM.
export const PORTAL_PROPERTY_SELECT = {
  id: true,
  name: true,
  address: true,
  city: true,
  state: true,
  zip: true,
  propertyCode: true,
  portalPhotoAccess: true,
  portalReminders: true,
} as const

export type PortalProperty = {
  id: string
  name: string
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  propertyCode: string | null
  photoAccess: boolean
  // Day-before reminder emails turned on by Joyful.
  reminders: boolean
  isPrimary: boolean
}

type Row = {
  id: string; name: string; address: string | null; city: string | null; state: string | null
  zip: string | null; propertyCode: string | null; portalPhotoAccess: boolean; portalReminders?: boolean
}

function toPortalProperty(row: Row, user: PortalPrincipal): PortalProperty {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    city: row.city,
    state: row.state,
    zip: row.zip,
    propertyCode: row.propertyCode,
    photoAccess: row.portalPhotoAccess,
    reminders: !!row.portalReminders,
    isPrimary: user.clients.some(c => c.clientId === row.id && c.isPrimary),
  }
}

// Every property assigned to the user, primary first, then by name.
export async function loadPortalProperties(user: PortalPrincipal): Promise<PortalProperty[]> {
  const ids = portalClientIds(user)
  if (ids.length === 0) return []
  const rows = await prisma.client.findMany({
    where: { id: { in: ids } },
    select: PORTAL_PROPERTY_SELECT,
    orderBy: { name: 'asc' },
  })
  return rows
    .map(r => toPortalProperty(r, user))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
}

// One property — callers must check canAccessClient() first.
export async function loadPortalProperty(user: PortalPrincipal, clientId: string): Promise<PortalProperty | null> {
  const row = await prisma.client.findUnique({ where: { id: clientId }, select: PORTAL_PROPERTY_SELECT })
  return row ? toPortalProperty(row, user) : null
}

export function propertyAddressLine(p: Pick<PortalProperty, 'address' | 'city' | 'state'>): string {
  const cityState = [p.city, p.state].filter(Boolean).join(', ')
  return [p.address, cityState].filter(Boolean).join(' · ')
}
