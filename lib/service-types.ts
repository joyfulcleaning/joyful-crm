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

// ─── The menu (Julio, 2026-12-26) ────────────────────────────────────────────
// What staff pick for a new service or an estimate line, in groups. Names
// that left the menu (RETIRED_SERVICE_TYPES) are never renamed on existing
// rows: the invoice PDF reads Service.type live, so a rename would rewrite
// invoices already sent. They keep their price, colour and calendar code.

// Post-construction and renovation work are two menu entries, each with a
// phase. The phase is part of the stored name ("Renovation Cleaning – Final")
// so the calendar, the invoice and the mobile app show it with no extra column.
export const POST_CONSTRUCTION = 'Post-Construction Cleaning'
export const RENOVATION = 'Renovation Cleaning'
export const PHASED_TYPES = [POST_CONSTRUCTION, RENOVATION]
export const PHASES = ['Rough', 'Final', 'Touch-Up']
const PHASE_SEP = ' – '

export function phasedType(base: string, phase: string): string {
  return phase ? `${base}${PHASE_SEP}${phase}` : base
}

// Every phased name, for lists that show one entry per phase.
export const PHASED_TYPE_NAMES = PHASED_TYPES.flatMap(b => PHASES.map(p => phasedType(b, p)))

// The base and phase of a phased type (phase '' when none was picked yet), or
// null when the type has no phases.
export function splitPhase(type?: string | null): { base: string; phase: string } | null {
  if (!type) return null
  for (const base of PHASED_TYPES) {
    if (type === base) return { base, phase: '' }
    if (type.startsWith(base + PHASE_SEP)) return { base, phase: type.slice(base.length + PHASE_SEP.length) }
  }
  return null
}

export const SERVICE_TYPE_GROUPS: { label: string; types: string[] }[] = [
  { label: 'Unit Turns',  types: PORTAL_SERVICE_TYPES },
  { label: 'Recurring',   types: ['Weekly Cleaning', 'Biweekly Cleaning', 'Monthly Cleaning'] },
  { label: 'Residential', types: ['Professional Deep Cleaning', 'Move In/Move Out Cleaning'] },
  { label: 'Construction', types: PHASED_TYPES },
  { label: 'Commercial',  types: ['Commercial Janitorial Cleaning', 'Office Cleaning', 'Common Areas & Amenity Cleaning'] },
  { label: 'Painting',    types: ['Painting Services'] },
  { label: 'Fees',        types: ['Same Day Cancellation Fee', 'Inspection Fee'] },
]

export const SERVICE_TYPES: string[] = SERVICE_TYPE_GROUPS.flatMap(g => g.types)

export const DEFAULT_SERVICE_TYPE = 'Standard Unit Turn'

// Off the menu since 2026-12-26 but still on existing services.
export const RETIRED_SERVICE_TYPES = [
  'Standard Clean', 'Deep Clean', 'Heavy Deep Clean', 'Office Clean', 'Move In/Out',
  'Touch Up', 'Construction Clean', 'Airbnb Clean', 'Window Cleaning', 'Carpet Cleaning',
  'Painting', 'Cancellation Fee',
]

// The older type a newer one is priced like, for the Management price tables
// and the deep-clean fee and crew pay. Types left out here are priced by hand.
const PRICED_LIKE: Record<string, string> = {
  'Standard Unit Turn': 'Standard Clean',
  'Deep Clean Unit Turn': 'Deep Clean',
  'Heavy Deep Clean Unit Turn': 'Heavy Deep Clean',
  'Office/Amenities': 'Office Clean',
  'Office Cleaning': 'Office Clean',
  'Common Areas & Amenity Cleaning': 'Office Clean',
  // Private-home deep cleans used 'Deep Clean': same fee and crew extra pay.
  'Professional Deep Cleaning': 'Deep Clean',
}

export function pricedLike(type: string): string {
  return PRICED_LIKE[type] ?? type
}

// 'deep' and 'heavy' carry an extra fee for the client and extra pay for the crew.
export function deepCleanKind(type?: string | null): 'deep' | 'heavy' | null {
  const t = pricedLike(type ?? '')
  return t === 'Deep Clean' ? 'deep' : t === 'Heavy Deep Clean' ? 'heavy' : null
}

// ─── Fees: billing lines, not visits ──────────────────────────────────────────
// They never show as visits (portal, reminders, client activity). Matched in
// any letter case — staff once typed "Same day cancellation fee" by hand.
const FEE_TYPES = ['Same Day Cancellation Fee', 'Cancellation Fee', 'Inspection Fee']
const FEE_TYPES_LC = new Set(FEE_TYPES.map(t => t.toLowerCase()))

export function isFeeType(type?: string | null): boolean {
  return FEE_TYPES_LC.has((type ?? '').trim().toLowerCase())
}

// For database filters, which compare exactly: every spelling in use.
export const FEE_TYPE_NAMES = [...FEE_TYPES, 'Same day cancellation fee']

// ─── Reporting: one name per kind of work ─────────────────────────────────────
// Analytics groups a retired name with the one that replaced it, so the
// history isn't split in two. 'Standard Clean' / 'Deep Clean' at a private
// customer were house cleans, not unit turns.
export function reportingType(type: string, privateCustomer = false): string {
  const phased = splitPhase(type)
  if (phased) return phased.base
  if (type === 'Construction Clean') return POST_CONSTRUCTION
  if (isFeeType(type)) return /cancel/i.test(type) ? 'Same Day Cancellation Fee' : 'Inspection Fee'
  if (serviceCategory(type) === 'painting') return 'Painting Services'
  switch (type) {
    case 'Standard Clean':   return privateCustomer ? 'Standard Clean' : 'Standard Unit Turn'
    case 'Deep Clean':       return privateCustomer ? 'Professional Deep Cleaning' : 'Deep Clean Unit Turn'
    case 'Heavy Deep Clean': return 'Heavy Deep Clean Unit Turn'
    case 'Office Clean':     return 'Office Cleaning'
    case 'Touch Up':         return 'Touch-Up Cleaning'
    case 'Move In/Out':      return 'Move In/Move Out Cleaning'
    default:                 return type
  }
}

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


export const CATEGORY_COLOR: Record<ServiceCategory, string> = {
  cleaning: '#4f8ef7',
  painting: '#f97316',
}

// 'Painting', 'Painting Services', 'Drywall repair & Painting'…
export function serviceCategory(type?: string | null): ServiceCategory {
  return type && /painting/i.test(type) ? 'painting' : 'cleaning'
}

export function categoryColor(type?: string | null): string {
  return CATEGORY_COLOR[serviceCategory(type)]
}

// Left accent bar: only non-cleaning work gets a visible stripe, so the
// existing cleaning rows keep looking exactly as they did.
export function categoryAccent(type?: string | null): string | null {
  return serviceCategory(type) === 'painting' ? CATEGORY_COLOR.painting : null
}
