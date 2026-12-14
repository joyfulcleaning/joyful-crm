import { beforeEach, describe, expect, it, vi } from 'vitest'

// The latest quote request per phone, as findFirst(orderBy createdAt desc) returns it.
const state = vi.hoisted(() => ({ latest: new Map<string, any>(), asked: [] as string[] }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    aiRequest: {
      findFirst: async ({ where }: any) => { state.asked.push(where.callerPhone); return state.latest.get(where.callerPhone) ?? null },
    },
  },
}))

import { declinedOnWebsite, websiteSmsConsent } from '@/lib/sms-consent'

beforeEach(() => { state.latest.clear(); state.asked = [] })

describe('website SMS consent', () => {
  it('blocks a number whose latest quote request said no', async () => {
    state.latest.set('9105550101', { payload: { smsConsent: false } })
    expect(await declinedOnWebsite('(910) 555-0101')).toBe(true)
  })
  it('matches the number however it is written', async () => {
    state.latest.set('9105550101', { payload: { smsConsent: true } })
    expect(await websiteSmsConsent('+1 910.555.0101')).toBe(true)
    expect(state.asked).toEqual(['9105550101'])
  })
  it('does not block a yes, a request from before the checkbox, or no request at all', async () => {
    state.latest.set('9105550101', { payload: { smsConsent: true } })
    state.latest.set('9105550102', { payload: { notes: 'old form' } })
    expect(await declinedOnWebsite('9105550101')).toBe(false)
    expect(await declinedOnWebsite('9105550102')).toBe(false)
    expect(await declinedOnWebsite('9105550199')).toBe(false)
  })
  it('never looks anything up without a valid 10-digit number', async () => {
    expect(await websiteSmsConsent(null)).toBeNull()
    expect(await websiteSmsConsent('555-0101')).toBeNull()
    expect(state.asked).toEqual([])
  })
})
