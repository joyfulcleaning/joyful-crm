import { prisma } from '@/lib/prisma'

// Every new service is staffed with the shared JOYFUL CLEANING account on top
// of whoever was picked, so it shows up on that account's calendar no matter
// which path created it (web form, mobile, AI phone assistant, ChatGPT).
// Looked up by email rather than a hard-coded id so a re-created account still
// works; if the account is missing or inactive, creation carries on without it.
export const DEFAULT_STAFF_EMAIL = 'joyful@joyfulcleaningservices.com'

export async function withDefaultStaff(staffIds: string[] = []): Promise<string[]> {
  const joyful = await prisma.user.findFirst({
    where: { email: { equals: DEFAULT_STAFF_EMAIL, mode: 'insensitive' }, status: 'active' },
    select: { id: true },
  })
  const ids = new Set(staffIds)
  if (joyful) ids.add(joyful.id)
  return [...ids]
}
