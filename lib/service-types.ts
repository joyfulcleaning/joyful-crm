// ─── Service types and their category ─────────────────────────────────────────
// Single source of truth for the type dropdown and for the accent colour that
// marks a service in the list, the calendar and the invoice builder.
//
// `Service.type` is a free string in the schema (and SelectWithAdd lets staff
// add their own), so the category is derived from the type name rather than
// stored — anything unknown falls back to `cleaning`, which is the business we
// were before painting.

// What a Client Portal user may pick when requesting a service. These are types
// of their own: the service, the calendar and the invoice carry this name.
export const PORTAL_SERVICE_TYPES: string[] = [
  'Standard Unit Turn',
  'Deep Clean Unit Turn',
  'Heavy Deep Clean Unit Turn',
  'Touch-Up Cleaning',
  'Office/Amenities',
  'Model Unit Cleaning',
]

// The older type each portal type is priced like, for the Management price
// tables and the deep-clean pay. Types left out here are priced by hand.
const PRICED_LIKE: Record<string, string> = {
  'Standard Unit Turn': 'Standard Clean',
  'Deep Clean Unit Turn': 'Deep Clean',
  'Heavy Deep Clean Unit Turn': 'Heavy Deep Clean',
  'Office/Amenities': 'Office Clean',
}

export function pricedLike(type: string): string {
  return PRICED_LIKE[type] ?? type
}

// 'deep' and 'heavy' carry an extra fee for the client and extra pay for the crew.
export function deepCleanKind(type?: string | null): 'deep' | 'heavy' | null {
  const t = pricedLike(type ?? '')
  return t === 'Deep Clean' ? 'deep' : t === 'Heavy Deep Clean' ? 'heavy' : null
}

export const SERVICE_TYPES = [
  'Standard Clean',
  'Deep Clean',
  'Heavy Deep Clean',
  'Office Clean',
  'Move In/Out',
  'Touch Up',
  'Construction Clean',
  'Airbnb Clean',
  'Window Cleaning',
  'Carpet Cleaning',
  'Painting',
  'Cancellation Fee',
  'Inspection Fee',
  'Monthly Cleaning',
  'Biweekly Cleaning',
  'Weekly Cleaning',
  ...PORTAL_SERVICE_TYPES,
]

// Bedroom size options for a service (Service.roomSize). Shared by the staff
// service modals and the Client Portal request form; `calcPrices()` keys its
// management price tables off these exact strings.
export const ROOM_SIZES: string[] = ['1BR', '2BR', '3BR', 'Office/Amenities', 'Other']

// Portal types whose size isn't a bedroom count, so the client never picks it.
// 'Modelo' is how staff already size a model unit.
export const FIXED_ROOM_SIZE: Record<string, string> = {
  'Office/Amenities': 'Office/Amenities',
  'Model Unit Cleaning': 'Modelo',
}

// The portal is in English.
export function portalRoomSize(roomSize: string): string {
  return roomSize === 'Modelo' ? 'Model' : roomSize
}

// The size on a portal calendar entry, in place of the service type (Julio,
// 2026-12-16). Only the sizes the portal itself offers; anything else (e.g.
// staff's "Residential") returns null and the calendar shows the type instead.
export function portalSizeShort(roomSize: string | null | undefined): string | null {
  const s = (roomSize ?? '').trim()
  const beds = /^(\d)\s*(br|bed|beds|bedroom|bedrooms)$/i.exec(s)
  if (beds) {
    const v = `${beds[1]}BR`
    return ROOM_SIZES.includes(v) ? v : null
  }
  if (s === 'Office/Amenities') return 'Office'
  if (s === 'Modelo' || s === 'Model') return 'Model'
  if (s === 'Other') return 'Other'
  return null
}

export type ServiceCategory = 'cleaning' | 'painting'

const PAINTING_TYPES = new Set(['Painting'])

export const CATEGORY_COLOR: Record<ServiceCategory, string> = {
  cleaning: '#4f8ef7',
  painting: '#f97316',
}

export function serviceCategory(type?: string | null): ServiceCategory {
  return type && PAINTING_TYPES.has(type) ? 'painting' : 'cleaning'
}

export function categoryColor(type?: string | null): string {
  return CATEGORY_COLOR[serviceCategory(type)]
}

// Left accent bar: only non-cleaning work gets a visible stripe, so the
// existing cleaning rows keep looking exactly as they did.
export function categoryAccent(type?: string | null): string | null {
  return serviceCategory(type) === 'painting' ? CATEGORY_COLOR.painting : null
}
