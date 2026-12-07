import { hashToken, newToken } from '@/lib/portal/credentials'

// Minimal in-memory stand-in for the Prisma calls the portal makes. Each test
// file wires it into vi.mock('@/lib/prisma', …).

export type FakeSession = {
  id: string
  revokedAt: Date | null
  expiresAt: Date
  lastSeenAt: Date | null
  portalUser: {
    id: string; name: string; email: string; role: string | null; phone: string | null; status: string
    mustChangePassword: boolean
    clients: { clientId: string; isPrimary: boolean }[]
  }
}

export type FakeDb = {
  sessions: Map<string, FakeSession>
  clients: Map<string, Record<string, unknown>>
}

export function createFakeDb(): FakeDb {
  return { sessions: new Map(), clients: new Map() }
}

function pick(row: Record<string, unknown> | undefined, select?: Record<string, unknown>) {
  if (!row) return null
  if (!select) return row
  return Object.fromEntries(Object.keys(select).filter(k => select[k]).map(k => [k, row[k]]))
}

export function fakePrisma(db: FakeDb) {
  return {
    portalSession: {
      findUnique: async ({ where }: any) => db.sessions.get(where.tokenHash) ?? null,
      update: async () => ({}),
      updateMany: async () => ({ count: 0 }),
      create: async () => ({}),
    },
    client: {
      findUnique: async ({ where, select }: any) => pick(db.clients.get(where.id), select),
      findMany: async ({ where, select }: any) =>
        (where?.id?.in ?? [...db.clients.keys()]).map((id: string) => pick(db.clients.get(id), select)).filter(Boolean),
    },
    // Staff users: anyone who managed to turn a portal credential into a user
    // id would get an active admin back — so a null result proves they didn't.
    user: {
      findUnique: async ({ where }: any) => ({ id: where.id, role: 'admin', name: 'Should Never Resolve', status: 'active' }),
    },
    management: { findMany: async () => [] },
    portalUser: { findMany: async () => [], findUnique: async () => null },
    auditLog: { create: async () => ({}) },
  }
}

export function addSession(
  db: FakeDb,
  opts: {
    userId?: string
    status?: string
    clients?: { clientId: string; isPrimary: boolean }[]
    revoked?: boolean
    expired?: boolean
    mustChangePassword?: boolean
  } = {},
): string {
  const token = newToken()
  db.sessions.set(hashToken(token), {
    id: 'sess-' + Math.random().toString(36).slice(2),
    revokedAt: opts.revoked ? new Date() : null,
    expiresAt: new Date(Date.now() + (opts.expired ? -1000 : 3_600_000)),
    lastSeenAt: new Date(),
    portalUser: {
      id: opts.userId ?? 'pu-1',
      name: 'Carlos Rivera',
      email: 'carlos@example.com',
      role: 'Maintenance Supervisor',
      phone: null,
      status: opts.status ?? 'active',
      mustChangePassword: opts.mustChangePassword ?? false,
      clients: opts.clients ?? [{ clientId: 'prop-A', isPrimary: true }],
    },
  })
  return token
}

export function addClient(db: FakeDb, id: string, name: string) {
  db.clients.set(id, {
    id, name, address: '1 Main St', city: 'Fayetteville', state: 'NC', zip: '28301', propertyCode: '1435',
    portalPhotoAccess: false,
    // Internal fields that must never reach the portal:
    notes: 'INTERNAL NOTE', priceRef: { weekly: 100 }, email: 'office@property.com', contactPhone: '555',
  })
}

export function req(url: string, init: { cookie?: string; authorization?: string; host?: string } = {}) {
  const headers: Record<string, string> = {}
  if (init.cookie) headers.cookie = init.cookie
  if (init.authorization) headers.authorization = init.authorization
  if (init.host) headers.host = init.host
  return new Request(url, { headers })
}
