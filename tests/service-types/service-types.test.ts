import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SERVICE_TYPE, PORTAL_SERVICE_TYPES, POST_CONSTRUCTION, RENOVATION, RETIRED_SERVICE_TYPES, SERVICE_TYPES,
  deepCleanKind, isFeeType, phasedType, reportingType, serviceCategory, splitPhase,
} from '@/lib/service-types'
import { calcPrices, isAutoPriced } from '@/lib/pricing'

describe('service type menu', () => {
  it('keeps every portal type, unchanged', () => {
    for (const t of PORTAL_SERVICE_TYPES) expect(SERVICE_TYPES).toContain(t)
    expect(PORTAL_SERVICE_TYPES).toContain('Office/Amenities')
  })
  it('defaults to Standard Unit Turn and drops the retired names', () => {
    expect(DEFAULT_SERVICE_TYPE).toBe('Standard Unit Turn')
    for (const t of RETIRED_SERVICE_TYPES) expect(SERVICE_TYPES).not.toContain(t)
  })
})

describe('retired names keep working', () => {
  const client = { management: { priceConditions: {
    std2BR: { active: true, value: '120' }, office: { active: true, value: '200' },
    deepCleanFee: { active: true, value: '40' }, hdcFee: { active: true, value: '80' },
  } } }
  it('prices old and new names the same', () => {
    expect(calcPrices(client, 'Standard Clean', '2BR')).toEqual(calcPrices(client, 'Standard Unit Turn', '2BR'))
    expect(calcPrices(client, 'Deep Clean', '2BR')).toEqual({ base: 120, fee: 40 })
    expect(calcPrices(client, 'Professional Deep Cleaning', '2BR')).toEqual({ base: 120, fee: 40 })
    expect(calcPrices(client, 'Office Cleaning', '')).toEqual({ base: 200, fee: 0 })
    expect(calcPrices(client, 'Common Areas & Amenity Cleaning', '')).toEqual({ base: 200, fee: 0 })
    expect(isAutoPriced('Commercial Janitorial Cleaning')).toBe(false)
  })
  it('keeps the crew deep-clean pay', () => {
    expect(deepCleanKind('Deep Clean')).toBe('deep')
    expect(deepCleanKind('Professional Deep Cleaning')).toBe('deep')
    expect(deepCleanKind('Heavy Deep Clean')).toBe('heavy')
    expect(deepCleanKind('Office Cleaning')).toBeNull()
  })
})

describe('post-construction and renovation phases', () => {
  it('are two separate menu entries', () => {
    expect(SERVICE_TYPES).toContain('Post-Construction Cleaning')
    expect(SERVICE_TYPES).toContain('Renovation Cleaning')
  })
  it('round-trip the phase through the stored name', () => {
    expect(phasedType(POST_CONSTRUCTION, 'Final')).toBe('Post-Construction Cleaning – Final')
    expect(splitPhase(phasedType(RENOVATION, 'Touch-Up'))).toEqual({ base: RENOVATION, phase: 'Touch-Up' })
    expect(splitPhase(RENOVATION)).toEqual({ base: RENOVATION, phase: '' })
    expect(splitPhase('Touch-Up Cleaning')).toBeNull()
  })
})

describe('fees and categories', () => {
  it('treats every spelling of a fee as a fee', () => {
    expect(isFeeType('Same day cancellation fee')).toBe(true)
    expect(isFeeType('Same Day Cancellation Fee')).toBe(true)
    expect(isFeeType('Cancellation Fee')).toBe(true)
    expect(isFeeType('Inspection Fee')).toBe(true)
    expect(isFeeType('Standard Unit Turn')).toBe(false)
  })
  it('colours every painting type as painting', () => {
    expect(serviceCategory('Painting')).toBe('painting')
    expect(serviceCategory('Painting Services')).toBe('painting')
    expect(serviceCategory('Drywall repair & Painting')).toBe('painting')
    expect(serviceCategory('Standard Unit Turn')).toBe('cleaning')
  })
  it('reports retired names under the type that replaced them', () => {
    expect(reportingType('Standard Clean')).toBe('Standard Unit Turn')
    expect(reportingType('Standard Clean', true)).toBe('Standard Clean')
    expect(reportingType('Deep Clean', true)).toBe('Professional Deep Cleaning')
    expect(reportingType('Same day cancellation fee')).toBe('Same Day Cancellation Fee')
    expect(reportingType(phasedType(POST_CONSTRUCTION, 'Rough'))).toBe(POST_CONSTRUCTION)
    expect(reportingType(phasedType(RENOVATION, 'Final'))).toBe(RENOVATION)
    expect(reportingType('Construction Clean')).toBe(POST_CONSTRUCTION)
  })
})
