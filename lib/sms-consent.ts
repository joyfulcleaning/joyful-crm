import { prisma } from './prisma'
import { normalizePhone } from './phone'

/**
 * The answer to the SMS consent checkbox on the website's quote form, for a
 * phone number: what its latest quote request said. true / false, or null
 * when the number never sent one, or sent it before the checkbox existed —
 * "not asked" is not a "no".
 *
 * A newer request replaces an older one, so ticking the box on a later quote
 * lifts an earlier "no".
 */
export async function websiteSmsConsent(phone: string | null | undefined): Promise<boolean | null> {
  const ten = phone ? normalizePhone(phone) : ''
  if (ten.length !== 10) return null
  const latest = await prisma.aiRequest.findFirst({
    where: { type: 'quote_request', callerPhone: ten },
    orderBy: { createdAt: 'desc' },
    select: { payload: true },
  })
  const consent = (latest?.payload as Record<string, unknown> | null)?.smsConsent
  return typeof consent === 'boolean' ? consent : null
}

/** True when the person said no to texts on the website's quote form. */
export async function declinedOnWebsite(phone: string | null | undefined): Promise<boolean> {
  return (await websiteSmsConsent(phone)) === false
}

export const DECLINED_ON_WEBSITE_ERROR =
  'This person did not agree to texts on the website quote form. Call or email them instead.'
