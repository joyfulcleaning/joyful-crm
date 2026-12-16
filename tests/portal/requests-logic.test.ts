import { describe, expect, it } from 'vitest'
import {
  canRequestChange, canTransition, inTab, isActivePortalStatus, portalStatusOf, TRANSITIONS,
  type RequestAction,
} from '@/lib/portal/request-status'
import { addDaysYmd, isTime, isYmd, todayYmd } from '@/lib/portal/dates'
import { calcPrices } from '@/lib/pricing'
import { deepCleanKind, portalSizeShort } from '@/lib/service-types'
import { dateProblem, duplicatesFor, priceModeFor, requestCreateSchema } from '@/lib/portal/requests'

const MGMT = {
  management: {
    priceConditions: {
      std1BR: { active: true, value: '95' }, std2BR: { active: true, value: '115' }, std3BR: { active: true, value: '135' },
      deepCleanFee: { active: true, value: '40' },
    },
  },
}

describe('request lifecycle', () => {
  const allowed: [string, RequestAction, boolean][] = [
    ['received', 'approve', true],
    ['in_review', 'approve', true],
    ['needs_info', 'approve', true],
    ['date_proposed', 'approve', true],
    ['approved', 'approve', false], // approving twice is refused
    ['rejected', 'approve', false],
    ['received', 'reply', false],
    ['needs_info', 'reply', true],
    ['date_proposed', 'accept_date', true],
    ['received', 'accept_date', false],
    ['approved', 'accept_date', false],
    ['date_proposed', 'decline_date', true],
    ['approved', 'reject', false],
    ['needs_info', 'propose_date', true],
    ['date_proposed', 'ask_info', true],
  ]
  it.each(allowed)('%s → %s allowed: %s', (from, action, ok) => {
    expect(canTransition(from, action)).toBe(ok)
  })

  it('client answers send the request back to Joyful', () => {
    expect(TRANSITIONS.reply.to).toBe('in_review')
    expect(TRANSITIONS.decline_date.to).toBe('in_review')
    expect(TRANSITIONS.accept_date.to).toBe('approved')
  })

  it('maps to what the client sees, following the service once approved', () => {
    expect(portalStatusOf({ status: 'received' }, null)).toBe('submitted')
    expect(portalStatusOf({ status: 'in_review' }, null)).toBe('review')
    expect(portalStatusOf({ status: 'needs_info' }, null)).toBe('info')
    expect(portalStatusOf({ status: 'date_proposed' }, null)).toBe('proposed')
    expect(portalStatusOf({ status: 'rejected' }, null)).toBe('cancelled')
    expect(portalStatusOf({ status: 'approved' }, { status: 'pending', invoicedAt: null })).toBe('scheduled')
    expect(portalStatusOf({ status: 'approved' }, { status: 'reschedule', invoicedAt: null })).toBe('scheduled')
    expect(portalStatusOf({ status: 'approved' }, { status: 'in_progress', invoicedAt: null })).toBe('progress')
    expect(portalStatusOf({ status: 'approved' }, { status: 'completed', invoicedAt: null })).toBe('done')
    expect(portalStatusOf({ status: 'approved' }, { status: 'completed', invoicedAt: new Date() })).toBe('invoiced')
    expect(portalStatusOf({ status: 'approved' }, { status: 'cancelled', invoicedAt: null })).toBe('cancelled')
    // Service deleted in the CRM after approval.
    expect(portalStatusOf({ status: 'approved' }, null)).toBe('cancelled')
  })

  it('only open or upcoming requests count as active for the duplicate warning', () => {
    expect(isActivePortalStatus('submitted')).toBe(true)
    expect(isActivePortalStatus('scheduled')).toBe(true)
    expect(isActivePortalStatus('done')).toBe(false)
    expect(isActivePortalStatus('cancelled')).toBe(false)
  })

  it('change requests only on confirmed, not-yet-past services, one at a time', () => {
    expect(canRequestChange('scheduled', '2026-12-10', '2026-12-08', false)).toBe(true)
    expect(canRequestChange('scheduled', '2026-12-08', '2026-12-08', false)).toBe(true)
    expect(canRequestChange('scheduled', '2026-12-07', '2026-12-08', false)).toBe(false)
    expect(canRequestChange('scheduled', '2026-12-10', '2026-12-08', true)).toBe(false)
    expect(canRequestChange('progress', '2026-12-10', '2026-12-08', false)).toBe(false)
    expect(canRequestChange('submitted', '2026-12-10', '2026-12-08', false)).toBe(false)
  })

  it('list tabs', () => {
    expect(inTab('reply', 'proposed')).toBe(true)
    expect(inTab('reply', 'scheduled')).toBe(false)
    expect(inTab('upcoming', 'progress')).toBe(true)
    expect(inTab('review', 'submitted')).toBe(true)
    expect(inTab('done', 'invoiced')).toBe(true)
  })
})

describe('business dates (New York)', () => {
  it('today is the New York calendar day, not UTC', () => {
    // 11:30 PM in New York on Dec 7 is already Dec 8 in UTC.
    expect(todayYmd(new Date('2026-12-08T04:30:00Z'))).toBe('2026-12-07')
    expect(todayYmd(new Date('2026-12-08T05:30:00Z'))).toBe('2026-12-08')
  })
  it('validates real dates and times', () => {
    expect(isYmd('2026-12-31')).toBe(true)
    expect(isYmd('2026-02-30')).toBe(false)
    expect(isYmd('12/31/2026')).toBe(false)
    expect(isTime('09:00')).toBe(true)
    expect(isTime('9:00')).toBe(false)
    expect(isTime('24:00')).toBe(false)
  })
  it('requested dates: today up to a year ahead', () => {
    expect(dateProblem('2026-12-07', '2026-12-07')).toBeNull()
    expect(dateProblem('2026-12-06', '2026-12-07')).toMatch(/past/)
    expect(dateProblem(addDaysYmd('2026-12-07', 366), '2026-12-07')).toMatch(/year/)
  })
})

describe('Request a Unit Turn form', () => {
  const valid = {
    submissionId: '7d0a6a52-5b8e-4f43-9a5f-3f3f3f3f3f3f',
    propertyId: 'prop-A',
    units: [{ unit: '1090-106', roomSize: '2BR', serviceType: 'Touch-Up Cleaning', requestedDate: '2026-12-20' }],
    accessType: 'Keys at leasing office',
  }

  it('accepts a complete request and trims text', () => {
    const r = requestCreateSchema.safeParse({ ...valid, units: [{ ...valid.units[0], unit: '  1090-106 ' }] })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.units[0].unit).toBe('1090-106')
  })
  it('bedroom size must be one of the CRM sizes', () => {
    expect(requestCreateSchema.safeParse({ ...valid, units: [{ ...valid.units[0], roomSize: '4BR' }] }).success).toBe(false)
  })
  it('offices and model units get their own size, whatever the form sent', () => {
    const size = (serviceType: string, roomSize: string) => {
      const r = requestCreateSchema.safeParse({ ...valid, units: [{ ...valid.units[0], serviceType, roomSize }] })
      return r.success && r.data.units[0].roomSize
    }
    expect(size('Office/Amenities', '2BR')).toBe('Office/Amenities')
    expect(size('Model Unit Cleaning', '2BR')).toBe('Modelo')
    expect(size('Model Unit Cleaning', 'Modelo')).toBe('Modelo')
    expect(size('Standard Unit Turn', '2BR')).toBe('2BR')
    expect(size('Standard Unit Turn', 'Modelo')).toBe(false)
  })
  it('clients can only request the portal service types', () => {
    for (const t of ['Cancellation Fee', 'Inspection Fee', 'Standard Clean', 'Something else']) {
      expect(requestCreateSchema.safeParse({ ...valid, units: [{ ...valid.units[0], serviceType: t }] }).success).toBe(false)
    }
  })
  it('"Other" access needs details', () => {
    expect(requestCreateSchema.safeParse({ ...valid, accessType: 'Other' }).success).toBe(false)
    expect(requestCreateSchema.safeParse({ ...valid, accessType: 'Other', accessDetail: 'Lockbox 1234' }).success).toBe(true)
  })
  it('needs 1–20 units and a submission id', () => {
    expect(requestCreateSchema.safeParse({ ...valid, units: [] }).success).toBe(false)
    expect(requestCreateSchema.safeParse({ ...valid, units: Array(21).fill(valid.units[0]) }).success).toBe(false)
    expect(requestCreateSchema.safeParse({ ...valid, submissionId: 'x' }).success).toBe(false)
  })
})

describe('pricing mode', () => {
  it('auto when the Management prices it, manual otherwise', () => {
    expect(priceModeFor(MGMT, 'Standard Clean', '2BR')).toBe('auto')
    expect(priceModeFor(MGMT, 'Deep Clean', '1BR')).toBe('auto')
    expect(priceModeFor(MGMT, 'Move In/Out', '2BR')).toBe('manual')
    expect(priceModeFor(MGMT, 'Touch-Up Cleaning', '2BR')).toBe('manual')
    expect(priceModeFor(MGMT, 'Model Unit Cleaning', 'Modelo')).toBe('manual')
    expect(priceModeFor({ management: null }, 'Standard Clean', '2BR')).toBe('manual')
  })
})

describe('portal types are priced like the type they stand for', () => {
  const client = { management: { priceConditions: {
    std2BR: { active: true, value: '115' }, deepCleanFee: { active: true, value: '40' },
    hdcFee: { active: true, value: '80' }, office: { active: true, value: '195' },
  } } }
  it.each([
    ['Standard Unit Turn', '2BR', { base: 115, fee: 0 }],
    ['Deep Clean Unit Turn', '2BR', { base: 115, fee: 40 }],
    ['Heavy Deep Clean Unit Turn', '2BR', { base: 115, fee: 80 }],
    ['Office/Amenities', 'Office/Amenities', { base: 195, fee: 0 }],
  ])('%s', (type, size, price) => expect(calcPrices(client, type, size)).toEqual(price))

  it('deep cleans count for the crew extra pay', () => {
    expect(deepCleanKind('Deep Clean Unit Turn')).toBe('deep')
    expect(deepCleanKind('Heavy Deep Clean Unit Turn')).toBe('heavy')
    expect(deepCleanKind('Deep Clean')).toBe('deep')
    expect(deepCleanKind('Heavy Deep Clean')).toBe('heavy')
    expect(deepCleanKind('Standard Unit Turn')).toBeNull()
    expect(deepCleanKind(null)).toBeNull()
  })
})

describe('duplicate warning', () => {
  it('matches units ignoring case and spacing', () => {
    const active = [{ unit: '1090-106', reference: 'PR-1001' }, { unit: 'Bldg C', reference: 'PR-1002' }]
    expect(duplicatesFor(['1090-106 ', 'bldg  c', '200'], active).map(d => d.reference)).toEqual(['PR-1001', 'PR-1002'])
  })
})

describe('calendar size label', () => {
  it('shows the portal sizes, short', () => {
    expect(['1BR', '2BR', '3BR', '1 bedroom', '2 Bedroom', 'Office/Amenities', 'Modelo', 'Model', 'Other'].map(portalSizeShort))
      .toEqual(['1BR', '2BR', '3BR', '1BR', '2BR', 'Office', 'Model', 'Model', 'Other'])
  })
  it('anything the portal does not offer falls back to the service type', () => {
    expect(['Residential', '', null, undefined, '5BR'].map(portalSizeShort)).toEqual([null, null, null, null, null])
  })
})
