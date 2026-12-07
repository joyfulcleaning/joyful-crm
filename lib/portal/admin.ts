import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashToken, INVITE_TTL_MS, newToken, normalizeEmail } from './credentials'
import { portalLinkBase, sendPortalInviteEmail } from './emails'

// ─── Client Portal administration (CRM side, admin only) ───────────────────────

const optionalText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional().transform(v => (v ? v : null))

export const portalUserCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  role: optionalText(80),
  email: z.string().trim().max(200).transform(normalizeEmail).pipe(z.email('Enter a valid email')),
  phone: optionalText(40),
  clientIds: z.array(z.string().min(1)).min(1, 'Assign at least one property').max(50),
  primaryClientId: z.string().optional().nullable(),
  sendInvite: z.boolean().optional().default(true),
})

export const portalUserUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120).optional(),
  role: optionalText(80),
  email: z.string().trim().max(200).transform(normalizeEmail).pipe(z.email('Enter a valid email')).optional(),
  phone: optionalText(40),
  status: z.enum(['active', 'disabled']).optional(),
  clientIds: z.array(z.string().min(1)).min(1, 'Assign at least one property').max(50).optional(),
  primaryClientId: z.string().optional().nullable(),
})

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Invalid data'
}

// The list the admin screen shows. Never includes password or token hashes.
export const PORTAL_USER_ADMIN_SELECT = {
  id: true,
  name: true,
  role: true,
  email: true,
  phone: true,
  status: true,
  inviteExpiresAt: true,
  lastLoginAt: true,
  createdAt: true,
  invitedBy: { select: { name: true } },
  clients: {
    select: { clientId: true, isPrimary: true, client: { select: { name: true, propertyCode: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
} as const

// Ids that don't exist are dropped; returns the valid ones in the given order.
export async function existingClientIds(ids: string[]): Promise<string[]> {
  const unique = Array.from(new Set(ids))
  const rows = await prisma.client.findMany({ where: { id: { in: unique } }, select: { id: true } })
  const found = new Set(rows.map(r => r.id))
  return unique.filter(id => found.has(id))
}

export function pickPrimary(clientIds: string[], requested?: string | null): string {
  return requested && clientIds.includes(requested) ? requested : clientIds[0]
}

// Replaces the user's property assignments with exactly `clientIds`.
export async function setPortalUserClients(portalUserId: string, clientIds: string[], primaryClientId: string) {
  await prisma.$transaction([
    prisma.portalUserClient.deleteMany({ where: { portalUserId, clientId: { notIn: clientIds } } }),
    ...clientIds.map(clientId =>
      prisma.portalUserClient.upsert({
        where: { portalUserId_clientId: { portalUserId, clientId } },
        create: { portalUserId, clientId, isPrimary: clientId === primaryClientId },
        update: { isPrimary: clientId === primaryClientId },
      }),
    ),
  ])
}

// Issues a fresh 72-hour invitation link (replacing any earlier one) and
// emails it. The link is returned so the admin can copy it if email fails.
export async function issuePortalInvite(request: Request, portalUserId: string) {
  const token = newToken()
  const user = await prisma.portalUser.update({
    where: { id: portalUserId },
    data: { inviteTokenHash: hashToken(token), inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    select: { name: true, email: true, clients: { select: { client: { select: { name: true } } } } },
  })
  const link = `${portalLinkBase(request)}/invite/${token}`
  let emailError: string | null = null
  try {
    await sendPortalInviteEmail({
      to: user.email,
      name: user.name,
      link,
      properties: user.clients.map(c => c.client.name),
    })
  } catch (err) {
    console.error('[portal] invite email failed for', portalUserId, err)
    emailError = 'The invitation email could not be sent. Copy the link and send it yourself.'
  }
  return { inviteLink: link, emailSent: !emailError, emailError }
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002'
}
