import { beforeEach, describe, expect, it, vi } from 'vitest'

// What createQuoteRequest writes, without a database.
const state = vi.hoisted(() => ({ created: [] as any[] }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    aiRequest: { create: async ({ data }: any) => { state.created.push(data); return { id: 'req1', ...data } } },
    setting: { findUnique: async () => null },
  },
}))
vi.mock('@/lib/email', () => ({ sendPlainEmail: async () => {} }))
vi.mock('@/lib/push', () => ({ sendPushToRoles: async () => {}, pendingRequestCount: async () => 0, REQUEST_SOUND: 's', REQUEST_THREAD: 't' }))

import { createQuoteRequest } from '@/lib/quote-requests'

const base = { name: 'Maria Lopez', phone: '(910) 555-0101', email: 'm@x.com' }

beforeEach(() => { state.created = [] })

describe('website quote form → AiRequest payload', () => {
  it('keeps the SMS consent, its exact text, a server timestamp, the IP and the browser', async () => {
    const before = Date.now()
    await createQuoteRequest({ ...base, smsConsent: true, smsConsentText: 'I agree to receive texts…', sourceIp: '1.2.3.4', sourceUserAgent: 'Safari' })
    const p = state.created[0].payload
    expect(p.smsConsent).toBe(true)
    expect(p.smsConsentText).toBe('I agree to receive texts…')
    expect(new Date(p.smsConsentAt).getTime()).toBeGreaterThanOrEqual(before)
    expect(p.sourceIp).toBe('1.2.3.4')
    expect(p.sourceUserAgent).toBe('Safari')
  })

  it('records a "no" as false, with the time it was submitted', async () => {
    await createQuoteRequest({ ...base, smsConsent: 'false' })
    expect(state.created[0].payload.smsConsent).toBe(false)
    expect(state.created[0].payload.smsConsentAt).toBeTruthy()
  })

  it('reads checkbox values as forms send them', async () => {
    await createQuoteRequest({ ...base, smsConsent: 'on' })
    expect(state.created[0].payload.smsConsent).toBe(true)
  })

  it('leaves consent empty for forms that never asked (not a "no")', async () => {
    await createQuoteRequest(base)
    const p = state.created[0].payload
    expect(p.smsConsent).toBeNull()
    expect(p.smsConsentText).toBeNull()
    expect(p.smsConsentAt).toBeNull()
  })

  it("keeps the Business form's fields and names the property in the summary", async () => {
    await createQuoteRequest({ ...base, companyName: 'Acme Mgmt', propertyName: 'Bristol Park', units: '120', turnoversPerMonth: '10-15', serviceNeeded: 'Turnovers' })
    const { payload, summary } = state.created[0]
    expect(payload).toMatchObject({ companyName: 'Acme Mgmt', propertyName: 'Bristol Park', units: 120, turnoversPerMonth: '10-15' })
    expect(summary).toBe('Maria Lopez (Bristol Park) wants a quote for Turnovers')
  })
})
