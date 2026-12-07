import { createHash, randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'

// ─── Client Portal credentials ─────────────────────────────────────────────────
// Tokens (session cookie, "forgot password" links) are 256-bit random
// strings; the database only ever stores their SHA-256 digest.

export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 200
export const RESET_TTL_MS = 60 * 60 * 1000 // 1 h

const BCRYPT_COST = 12

export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

// Temporary password Joyful hands to a portal user, e.g. "k7mp-3xqa-9fde".
// No look-alike characters (0/o, 1/l/i) so it can be read over the phone.
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export function newTemporaryPassword(): string {
  const bytes = randomBytes(12)
  const chars = Array.from(bytes, b => TEMP_ALPHABET[b % TEMP_ALPHABET.length])
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map(g => g.join('')).join('-')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

// A token-looking string: base64url, 43 chars for 32 bytes. Rejecting junk up
// front keeps random input from ever reaching a query.
export function isTokenShaped(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(token)
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  }
  if (password.length > MAX_PASSWORD_LENGTH) return 'That password is too long.'
  return null
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST)
}

// Compared against when the email doesn't exist, so a wrong email and a wrong
// password take the same time.
let dummyHash: Promise<string> | null = null

export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) {
    dummyHash ??= bcrypt.hash(newToken(), BCRYPT_COST)
    await bcrypt.compare(password, await dummyHash)
    return false
  }
  return bcrypt.compare(password, hash)
}

// True while a one-time link's expiry is still ahead of us.
export function isStillValid(expiresAt: Date | null | undefined): boolean {
  return !!expiresAt && expiresAt.getTime() > Date.now()
}

export function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}
