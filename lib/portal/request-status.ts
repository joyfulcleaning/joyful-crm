// Client Portal request lifecycle. Pure (no database) so it can be unit tested
// and imported by both server code and client components.
//
//   received ─┬─ ask_info ──────► needs_info ── reply ──► in_review
//             ├─ propose_date ──► date_proposed ─┬─ accept_date ─► approved
//             │                                  └─ decline_date ► in_review
//             ├─ approve ───────► approved (service created)
//             └─ reject ────────► rejected
//
// in_review behaves like received. After approval the client-facing status
// comes from the service itself (confirmed, in progress, completed, invoiced,
// cancelled).

export const REQUEST_STATUSES = ['received', 'in_review', 'needs_info', 'date_proposed', 'approved', 'rejected'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

// Still waiting on Joyful or on the client — nothing is on the calendar yet.
export const OPEN_REQUEST_STATUSES: RequestStatus[] = ['received', 'in_review', 'needs_info', 'date_proposed']
// Waiting on Joyful (counts toward the CRM badge).
export const JOYFUL_TURN_STATUSES: RequestStatus[] = ['received', 'in_review']
// Waiting on the client (counts toward the portal "Needs your reply").
export const CLIENT_TURN_STATUSES: RequestStatus[] = ['needs_info', 'date_proposed']

export type RequestAction =
  | 'ask_info' | 'propose_date' | 'approve' | 'reject'   // Joyful
  | 'reply' | 'accept_date' | 'decline_date'              // client

export const TRANSITIONS: Record<RequestAction, { from: RequestStatus[]; to: RequestStatus }> = {
  ask_info: { from: ['received', 'in_review', 'date_proposed'], to: 'needs_info' },
  propose_date: { from: ['received', 'in_review', 'needs_info'], to: 'date_proposed' },
  approve: { from: OPEN_REQUEST_STATUSES, to: 'approved' },
  reject: { from: OPEN_REQUEST_STATUSES, to: 'rejected' },
  reply: { from: ['needs_info'], to: 'in_review' },
  accept_date: { from: ['date_proposed'], to: 'approved' },
  decline_date: { from: ['date_proposed'], to: 'in_review' },
}

export function canTransition(from: string, action: RequestAction): boolean {
  return (TRANSITIONS[action].from as string[]).includes(from)
}

export function isOpenRequest(status: string): boolean {
  return (OPEN_REQUEST_STATUSES as string[]).includes(status)
}

// ─── What the client sees ──────────────────────────────────────────────────────
// Keys match the prototype's chip classes (portal.css → .st-*).
export type PortalStatusKey =
  | 'submitted' | 'review' | 'info' | 'proposed'
  | 'scheduled' | 'progress' | 'done' | 'invoiced' | 'cancelled'

export const PORTAL_STATUS: Record<PortalStatusKey, { label: string; cls: string }> = {
  submitted: { label: 'Request received', cls: 'st-sub' },
  review: { label: 'Pending approval', cls: 'st-rev' },
  info: { label: 'Needs info', cls: 'st-info' },
  proposed: { label: 'New date proposed', cls: 'st-prop' },
  scheduled: { label: 'Confirmed', cls: 'st-sch' },
  progress: { label: 'In progress', cls: 'st-prog' },
  done: { label: 'Completed', cls: 'st-done' },
  invoiced: { label: 'Invoiced', cls: 'st-inv' },
  cancelled: { label: 'Cancelled', cls: 'st-can' },
}

export type LinkedService = { status: string; invoicedAt: Date | string | null } | null | undefined

export function portalStatusOf(request: { status: string }, service: LinkedService): PortalStatusKey {
  switch (request.status) {
    case 'received': return 'submitted'
    case 'in_review': return 'review'
    case 'needs_info': return 'info'
    case 'date_proposed': return 'proposed'
    case 'rejected': return 'cancelled'
    case 'approved': {
      // Approved but the service was later deleted in the CRM.
      if (!service) return 'cancelled'
      if (service.status === 'cancelled') return 'cancelled'
      if (service.invoicedAt) return 'invoiced'
      if (service.status === 'completed') return 'done'
      if (service.status === 'in_progress') return 'progress'
      return 'scheduled' // pending | reschedule
    }
    default: return 'submitted'
  }
}

// Requests that still count as "active" for the duplicate-unit warning.
export function isActivePortalStatus(key: PortalStatusKey): boolean {
  return !['done', 'invoiced', 'cancelled'].includes(key)
}

export function isDoneish(key: PortalStatusKey): boolean {
  return key === 'done' || key === 'invoiced'
}

// A confirmed service can be moved or cancelled from the portal until its day
// has passed, and only one change request can be pending at a time.
export function canRequestChange(key: PortalStatusKey, serviceYmd: string | null, todayYmd: string, hasPendingChange: boolean): boolean {
  return key === 'scheduled' && !!serviceYmd && serviceYmd >= todayYmd && !hasPendingChange
}

// A note never moves anything, so a pending change request doesn't block it.
export function canAddServiceNote(key: PortalStatusKey, serviceYmd: string | null, todayYmd: string): boolean {
  return key === 'scheduled' && !!serviceYmd && serviceYmd >= todayYmd
}

// The portal's request list tabs.
export const REQUEST_TABS = [
  ['all', 'All'],
  ['reply', 'Needs your reply'],
  ['upcoming', 'Upcoming'],
  ['review', 'Pending approval'],
  ['done', 'Completed'],
  ['cancelled', 'Cancelled'],
] as const
export type RequestTab = (typeof REQUEST_TABS)[number][0]

export function inTab(tab: RequestTab, key: PortalStatusKey): boolean {
  switch (tab) {
    case 'all': return true
    case 'reply': return key === 'proposed' || key === 'info'
    case 'upcoming': return key === 'scheduled' || key === 'progress'
    case 'review': return key === 'submitted' || key === 'review'
    case 'done': return isDoneish(key)
    case 'cancelled': return key === 'cancelled'
  }
}

export function reference(number: number): string {
  return `PR-${number}`
}
