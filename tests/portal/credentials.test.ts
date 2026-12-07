import { describe, expect, it } from 'vitest'
import {
  hashPassword, hashToken, isTokenShaped, newTemporaryPassword, newToken, normalizeEmail, passwordProblem, verifyPassword,
} from '@/lib/portal/credentials'

describe('portal credentials', () => {
  it('makes unguessable, token-shaped tokens and hashes them deterministically', () => {
    const a = newToken()
    const b = newToken()
    expect(a).not.toBe(b)
    expect(isTokenShaped(a)).toBe(true)
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken(a)).toBe(hashToken(a))
    expect(hashToken(a)).not.toBe(a)
  })

  it('rejects junk before it reaches a query', () => {
    for (const t of ['', 'short', "x' OR 1=1 --".padEnd(50, 'x'), null, undefined, 42, 'a'.repeat(100)]) {
      expect(isTokenShaped(t)).toBe(false)
    }
  })

  it('requires at least 10 characters', () => {
    expect(passwordProblem('123456789')).toMatch(/10/)
    expect(passwordProblem('1234567890')).toBeNull()
    expect(passwordProblem(undefined)).not.toBeNull()
    expect(passwordProblem('x'.repeat(201))).not.toBeNull()
  })

  it('verifies bcrypt hashes and fails closed without a hash', async () => {
    const hash = await hashPassword('correct horse battery')
    expect(await verifyPassword('correct horse battery', hash)).toBe(true)
    expect(await verifyPassword('wrong password!!', hash)).toBe(false)
    expect(await verifyPassword('anything at all', null)).toBe(false)
  }, 20_000)

  it('normalises emails', () => {
    expect(normalizeEmail('  Carlos@Example.COM ')).toBe('carlos@example.com')
    expect(normalizeEmail(undefined)).toBe('')
  })

  it('generates readable temporary passwords that meet the minimum', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const p = newTemporaryPassword()
      expect(p).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/)
      expect(passwordProblem(p)).toBeNull()
      seen.add(p)
    }
    expect(seen.size).toBe(200)
  })
})
