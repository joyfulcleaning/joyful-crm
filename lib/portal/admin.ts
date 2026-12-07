import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword, newTemporaryPassword, normalizeEmail, passwordProblem } from './credentials'
import { revokeAllPortalSessions } from './session'

// ─── Client Portal administration (CRM side, admin only) ───────────────────────
// Portal access is set up from the client's profile: the person's name, work
// email (their login) and work phone, plus a temporary password Joyful gives
// them. Nothing is emailed — Joyful hands the password over itself, and the
// portal makes the user replace it on their next sign-in.

const optionalText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional().transform(v => (v ? v : null))

const temporaryPassword = z
  .union([z.string(), z.null()])
  .optional()
  .transform(v => (v && v.trim() ? v.trim() : null))
  .refine(v => v === null || passwordProblem(v) === null, { message: 'The temporary password needs at least 10 characters.' })

export const portalUserCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  role: optionalText(80),
  email: z.string().trim().max(200).transform(normalizeEmail).pipe(z.email('Enter a valid work email')),
  phone: optionalText(40),
  clientIds: z.array(z.string().min(1)).min(1, 'Assign at least one property').max(50),
  primaryClientId: z.string().optional().nullable(),
  // Blank → one is generated and returned once.
  temporaryPassword,
})

export const portalUserUpdateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120).optional(),
  role: optionalText(80),
  email: z.string().trim().max(200).transform(normalizeEmail).pipe(z.email('Enter a valid work email')).optional(),
  phone: optionalText(40),
  status: z.enum(['active', 'disabled']).optional(),
  clientIds: z.array(z.string().min(1)).min(1, 'Assign at least one property').max(50).optional(),
  primaryClientId: z.string().optional().nullable(),
})

export const portalPasswordResetSchema = z.object({ temporaryPassword })

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Invalid data'
}

// What the admin screens show. Never includes the password or token hashes.
export const PORTAL_USER_ADMIN_SELECT = {
  id: true,
  name: true,
  role: true,
  email: true,
  phone: true,
  status: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  createdBy: { select: { name: true } },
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

// Sets a temporary password (the given one, or a generated one), forces a
// change on next sign-in and signs the user out everywhere. Returns the
// password so the admin can hand it over; it is never stored in clear.
export async function setTemporaryPassword(portalUserId: string, given: string | null): Promise<string> {
  const password = given ?? newTemporaryPassword()
  await prisma.portalUser.update({
    where: { id: portalUserId },
    data: {
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      resetTokenHash: null,
      resetExpiresAt: null,
    },
  })
  await revokeAllPortalSessions(portalUserId)
  return password
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002'
}
