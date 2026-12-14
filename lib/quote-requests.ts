import { prisma } from '@/lib/prisma'
import { normalizePhone } from '@/lib/phone'
import { sendPlainEmail } from '@/lib/email'
import { sendPushToRoles, pendingRequestCount, REQUEST_SOUND, REQUEST_THREAD } from '@/lib/push'

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The Business form's extra fields and the SMS consent, for the office email.
function extraLines(p: Record<string, unknown>): string {
  const lines: string[] = []
  if (p.companyName) lines.push(`<b>Company:</b> ${esc(p.companyName)}`)
  if (p.propertyName) lines.push(`<b>Property:</b> ${esc(p.propertyName)}`)
  if (p.units != null) lines.push(`<b>Units:</b> ${esc(p.units)}`)
  if (p.turnoversPerMonth != null) lines.push(`<b>Turnovers per month:</b> ${esc(p.turnoversPerMonth)}`)
  if (p.smsConsent === true) lines.push('<b>Texts:</b> agreed on the form')
  if (p.smsConsent === false) lines.push('<b>Texts:</b> did NOT agree — call or email only')
  return lines.length ? `<br/>${lines.join('<br/>')}` : ''
}

async function notifyAdminOfQuoteRequest(request: { id: string; summary: string; callerName: string | null; callerPhone: string | null; callerEmail: string | null; payload: unknown }) {
  try {
    const [emailSetting, toggleSetting] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'biz.email' } }),
      prisma.setting.findUnique({ where: { key: 'notif.quoteRequest' } }),
    ])
    const adminEmail = emailSetting?.value
    if (adminEmail && toggleSetting?.value !== 'false') {
      await sendPlainEmail(
        adminEmail,
        `New quote request: ${request.summary}`,
        `<p>Someone requested a quote on the website.</p>
         <p><b>From:</b> ${request.callerName || 'Unknown'} ${request.callerPhone || ''} ${request.callerEmail || ''}<br/>
         <b>Details:</b> ${request.summary}${extraLines((request.payload ?? {}) as Record<string, unknown>)}</p>
         <p><a href="https://joyful-crm.vercel.app/ai-requests">Review in the CRM</a></p>`
      )
    }
  } catch (err) {
    console.error('Error emailing admin of quote request:', err)
  }

  await sendPushToRoles(
    'quoteRequest', 'New quote request', request.summary,
    { type: 'quoteRequest', requestId: request.id },
    { sound: REQUEST_SOUND, threadId: REQUEST_THREAD, badge: await pendingRequestCount() },
  )
}

export type CreateQuoteRequestArgs = {
  name?: unknown
  phone?: unknown
  email?: unknown
  address?: unknown
  city?: unknown
  serviceNeeded?: unknown
  preferredDate?: unknown
  notes?: unknown
  // Business form only.
  companyName?: unknown
  propertyName?: unknown
  units?: unknown
  turnoversPerMonth?: unknown
  // The website's SMS consent checkbox (unchecked by default) and the exact
  // words next to it. Kept as proof for Twilio/10DLC. A form from before the
  // checkbox sends neither: smsConsent stays null ("not asked"), not false.
  smsConsent?: unknown
  smsConsentText?: unknown
  sourceIp?: string | null
  sourceUserAgent?: string | null
}

const str = (v: unknown, max = 500) => typeof v === 'string' ? v.trim().slice(0, max) : ''

// "12", 12 → 12; "10-15" stays as typed; anything else → null.
function countOrText(v: unknown): number | string | null {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v
  const s = str(v, 40)
  if (!s) return null
  return /^\d+$/.test(s) ? Number(s) : s
}

// Checkbox values as forms send them: true/"true"/"on"/"yes"/"1", and their
// opposites. Absent → null.
function consentOf(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null
  const s = str(v, 10).toLowerCase()
  if (['true', 'on', 'yes', '1'].includes(s)) return true
  if (['false', 'off', 'no', '0'].includes(s)) return false
  return null
}

export async function createQuoteRequest(args: CreateQuoteRequestArgs): Promise<{ status: number; body: any }> {
  const name = str(args.name)
  const phone = str(args.phone)
  const email = str(args.email)
  const address = str(args.address)
  const city = str(args.city)
  const serviceNeeded = str(args.serviceNeeded)
  const preferredDate = str(args.preferredDate)
  const notes = str(args.notes, 5000)
  const companyName = str(args.companyName)
  const propertyName = str(args.propertyName)
  const units = countOrText(args.units)
  const turnoversPerMonth = countOrText(args.turnoversPerMonth)
  const smsConsent = consentOf(args.smsConsent)
  const smsConsentText = str(args.smsConsentText, 1000)

  if (!name) return { status: 400, body: { error: 'name is required' } }
  if (!phone && !email) return { status: 400, body: { error: 'phone or email is required' } }

  const business = propertyName || companyName
  const summary = `${name}${business ? ` (${business})` : ''} wants a quote${serviceNeeded ? ` for ${serviceNeeded}` : ''}${city ? ` in ${city}` : ''}`

  const aiRequest = await prisma.aiRequest.create({
    data: {
      platform: 'website',
      type: 'quote_request',
      callerName: name,
      callerPhone: phone ? normalizePhone(phone) : null,
      callerEmail: email || null,
      summary,
      payload: {
        address: address || null,
        city: city || null,
        serviceNeeded: serviceNeeded || null,
        preferredDate: preferredDate || null,
        notes: notes || null,
        companyName: companyName || null,
        propertyName: propertyName || null,
        units,
        turnoversPerMonth,
        smsConsent,
        // What they agreed to and when: the server's clock, not the browser's.
        smsConsentText: smsConsent === null ? null : smsConsentText || null,
        smsConsentAt: smsConsent === null ? null : new Date().toISOString(),
        sourceIp: args.sourceIp || null,
        sourceUserAgent: args.sourceUserAgent ? args.sourceUserAgent.slice(0, 300) : null,
      },
    },
  })

  await notifyAdminOfQuoteRequest(aiRequest)

  return { status: 201, body: { ok: true, requestId: aiRequest.id } }
}

// Counts quote_request AiRequests created from a given IP within the last
// `windowMs` — used by the public (unauthenticated) endpoint to rate-limit,
// since anyone can read the endpoint URL out of the website's client JS.
export async function countRecentQuoteRequestsFromIp(ip: string, windowMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - windowMs)
  return prisma.aiRequest.count({
    where: {
      type: 'quote_request',
      createdAt: { gte: cutoff },
      payload: { path: ['sourceIp'], equals: ip },
    },
  })
}
