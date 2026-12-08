#!/usr/bin/env node
// ─── Client Portal smoke test ──────────────────────────────────────────────────
// Runs against a live server — `next start` locally or a Vercel Preview URL —
// and checks the Sprint 1 guarantees end to end:
//   1. Staff pages without a session still redirect to /login?callbackUrl=…
//   2. Portal pages without a session go to the portal sign-in.
//   3. A portal user sees only their properties (own → 200, any other → 403).
//   4. A portal session gets nothing from ANY staff API (every app/api route
//      outside /api/portal is called with the portal cookie) or staff page.
//   5. On the portal subdomain only the portal exists (staff pages/APIs → 404).
//   6. Sign-out revokes the session server-side.
//
// Read-only except for creating and revoking portal sessions (and, with
// SMOKE_PORTAL_NEW_PASSWORD, replacing the test user's temporary password).
//
// Usage:
//   node scripts/portal-smoke.mjs --base http://localhost:3000 [--portal-base http://portal.localhost:3000]
//   Locally, where Node can't resolve portal.localhost, send the portal-host
//   requests to the same server with a Host header instead:
//   node scripts/portal-smoke.mjs --base http://localhost:3000 --portal-base http://localhost:3000 --portal-host portal.localhost:3000
// Env:
//   SMOKE_PORTAL_EMAIL, SMOKE_PORTAL_PASSWORD   portal test user (steps 3, 4, 6)
//   SMOKE_PORTAL_NEW_PASSWORD                  if that user still has a temporary password: the
//                                              password to change it to (checks the forced change)
//   SMOKE_OTHER_CLIENT_ID                      a real property NOT assigned to that user (optional)
//   VERCEL_AUTOMATION_BYPASS_SECRET            for protected Preview deployments (optional)

import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
)
const BASE = (args.base || 'http://localhost:3000').replace(/\/+$/, '')
const PORTAL_BASE = args['portal-base']?.replace(/\/+$/, '')
const PORTAL_HOST = args['portal-host'] // Host header override for PORTAL_BASE requests
const EMAIL = process.env.SMOKE_PORTAL_EMAIL
const PASSWORD = process.env.SMOKE_PORTAL_PASSWORD
const NEW_PASSWORD = process.env.SMOKE_PORTAL_NEW_PASSWORD
const OTHER_ID = process.env.SMOKE_OTHER_CLIENT_ID || '00000000-0000-4000-8000-000000000000'
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const STAFF_PAGES = ['/dashboard', '/calendar', '/map', '/services', '/clients', '/staff', '/finances', '/analytics', '/export', '/settings']

// Staff API routes that answer 200 to anyone by design. None returns user data.
const PUBLIC_BY_DESIGN = new Set([
  '/api/calendar/test.ics', // fake sample feed
  '/api/oauth/authorization-server', // OAuth discovery documents
  '/api/oauth/protected-resource',
  '/api/auth/session', // next-auth: must be {} for a portal user (checked below)
  '/api/auth/providers',
  '/api/auth/csrf',
])

let failures = 0
let passes = 0
function check(ok, label, detail = '') {
  if (ok) passes++
  else failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `  — ${detail}` : ''}`)
}

// node:http instead of fetch so a Host header can be set (fetch forbids it).
function hit(url, { cookie, method = 'GET', body, portal = false } = {}) {
  const u = new URL(url)
  const headers = {}
  if (cookie) headers.cookie = cookie
  if (BYPASS) headers['x-vercel-protection-bypass'] = BYPASS
  if (portal && PORTAL_HOST) headers.host = PORTAL_HOST
  const payload = body ? JSON.stringify(body) : undefined
  if (payload) {
    headers['content-type'] = 'application/json'
    headers['content-length'] = Buffer.byteLength(payload)
  }
  const lib = u.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const r = lib.request(u, { method, headers }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        const h = res.headers
        resolve({
          status: res.statusCode,
          headers: { get: name => { const v = h[name.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null } },
          json: async () => JSON.parse(text),
          text: async () => text,
        })
      })
    })
    r.on('error', reject)
    if (payload) r.write(payload)
    r.end()
  })
}

function locationPath(res, base) {
  const loc = res.headers.get('location')
  if (!loc) return null
  const u = new URL(loc, base)
  return { pathname: u.pathname, callbackUrl: u.searchParams.get('callbackUrl') }
}

// Every app/api route outside /api/portal, with dynamic segments filled in.
function staffApiPaths() {
  const out = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name === 'route.ts') {
        const rel = path.relative(path.join(repoRoot, 'app'), path.dirname(full)).split(path.sep).join('/')
        if (rel === 'api/portal' || rel.startsWith('api/portal/')) continue
        out.push(
          '/' + rel
            .replace(/\[\.\.\.nextauth\]/, 'session')
            .replace(/\[\.\.\.[^\]]+\]/g, 'x')
            .replace(/\[[^\]]+\]/g, '00000000-0000-4000-8000-000000000000'),
        )
      }
    }
  }
  walk(path.join(repoRoot, 'app', 'api'))
  return out.sort()
}

async function main() {
  console.log(`Base: ${BASE}${PORTAL_BASE ? `   Portal host: ${PORTAL_BASE}` : ''}\n`)

  // 1 ── staff pages without a session: unchanged behaviour
  console.log('# Staff pages without a session')
  for (const p of STAFF_PAGES) {
    const res = await hit(BASE + p)
    const loc = locationPath(res, BASE)
    check(
      [307, 308].includes(res.status) && loc?.pathname === '/login' && loc?.callbackUrl === p,
      `${p} → /login?callbackUrl=${p}`,
      `got ${res.status} ${res.headers.get('location') ?? ''}`,
    )
  }

  // 2 ── portal pages without a session
  console.log('\n# Portal pages without a session')
  // In production the CRM's domain sends /portal/* to the portal subdomain
  // (308, PORTAL_PUBLIC_URL); elsewhere the portal lives at /portal.
  const movesToSubdomain = (res, rest) =>
    res.status === 308 && PORTAL_BASE !== BASE && res.headers.get('location') === PORTAL_BASE.replace(/\/+$/, '') + rest
  for (const p of ['/portal', '/portal/home', '/portal/properties', '/portal/account']) {
    const res = await hit(BASE + p)
    const rest = p.slice('/portal'.length) || '/'
    check(locationPath(res, BASE)?.pathname === '/portal/login' || movesToSubdomain(res, rest),
      `${p} → /portal/login (or the portal subdomain in production)`, `got ${res.status} ${res.headers.get('location') ?? ''}`)
  }
  {
    const res = await hit(BASE + '/portal/login')
    check(res.status === 200 || movesToSubdomain(res, '/login'), '/portal/login renders (or moves to the subdomain)', `got ${res.status}`)
    const me = await hit(BASE + '/api/portal/me')
    check(me.status === 401, '/api/portal/me → 401 without a session', `got ${me.status}`)
  }

  // 3, 4, 6 ── with a portal session
  if (!EMAIL || !PASSWORD) {
    console.log('\n(skipping signed-in checks: set SMOKE_PORTAL_EMAIL and SMOKE_PORTAL_PASSWORD)')
  } else {
    console.log('\n# Signed in as the portal test user')
    const login = await hit(BASE + '/api/portal/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } })
    const setCookie = login.headers.get('set-cookie') || ''
    const token = setCookie.match(/jp_session=([^;]+)/)?.[1]
    check(login.status === 200 && !!token, 'portal login', `got ${login.status}`)
    if (!token) return
    const cookie = `jp_session=${token}`
    const loginBody = await login.json().catch(() => null)

    if (loginBody?.mustChangePassword) {
      console.log('\n# Temporary password: everything but the password change is blocked')
      const page = await hit(BASE + '/portal/home', { cookie })
      check(locationPath(page, BASE)?.pathname === '/portal/change-password', '/portal/home → /portal/change-password', `got ${page.status}`)
      for (const p of ['/api/portal/lists', `/api/portal/properties/${OTHER_ID}`]) {
        const r = await hit(BASE + p, { cookie })
        const b = await r.json().catch(() => null)
        check(r.status === 403 && b?.code === 'password_change_required', `${p} → 403 password_change_required`, `got ${r.status}`)
      }
      if (!NEW_PASSWORD) {
        console.log('(set SMOKE_PORTAL_NEW_PASSWORD to continue past the forced change)')
        await hit(BASE + '/api/portal/auth/logout', { method: 'POST', cookie })
        return
      }
      const ch = await hit(BASE + '/api/portal/auth/change-password', { method: 'POST', cookie, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } })
      check(ch.status === 200, 'replace the temporary password', `got ${ch.status}`)
    }

    const meRes = await hit(BASE + '/api/portal/me', { cookie })
    const me = await meRes.json().catch(() => null)
    check(meRes.status === 200 && Array.isArray(me?.properties), '/api/portal/me → 200', `got ${meRes.status}`)
    const own = me?.properties ?? []
    console.log(`      properties: ${own.map(p => `${p.name}${p.isPrimary ? ' (primary)' : ''}`).join(', ') || '(none)'}`)

    if (own[0]) {
      const r = await hit(`${BASE}/api/portal/properties/${own[0].id}`, { cookie })
      check(r.status === 200, `own property ${own[0].name} → 200`, `got ${r.status}`)
    }
    if (!own.some(p => p.id === OTHER_ID)) {
      const r = await hit(`${BASE}/api/portal/properties/${OTHER_ID}`, { cookie })
      check(r.status === 403, `other property ${OTHER_ID} → 403`, `got ${r.status}`)
    }

    console.log('\n# Staff pages with the portal cookie')
    for (const p of STAFF_PAGES) {
      const res = await hit(BASE + p, { cookie })
      check(locationPath(res, BASE)?.pathname === '/login', `${p} → /login`, `got ${res.status}`)
    }

    console.log('\n# Every staff API with the portal cookie (GET)')
    for (const p of staffApiPaths()) {
      const res = await hit(BASE + p, { cookie })
      if (p === '/api/auth/session') {
        const body = await res.json().catch(() => null)
        check(!body?.user, `${p} → no staff user`, JSON.stringify(body))
      } else if (PUBLIC_BY_DESIGN.has(p)) {
        check(res.status < 500, `${p} (public by design) → ${res.status}`)
      } else {
        check(res.status >= 300, `${p} → ${res.status}`, 'a portal session got a success response')
      }
    }

    if (PORTAL_BASE) {
      console.log('\n# Portal host with the portal cookie')
      for (const p of ['/api/services', '/api/clients', '/api/portal-users', '/api/auth/session']) {
        const res = await hit(PORTAL_BASE + p, { cookie, portal: true })
        check(res.status === 404, `${p} → 404 on the portal host`, `got ${res.status}`)
      }
    }

    console.log('\n# Sign out')
    const out = await hit(BASE + '/api/portal/auth/logout', { method: 'POST', cookie })
    check(out.status === 200, 'logout', `got ${out.status}`)
    const after = await hit(BASE + '/api/portal/me', { cookie })
    check(after.status === 401, 'old cookie is revoked server-side → 401', `got ${after.status}`)
  }

  // 5 ── the portal subdomain only serves the portal
  if (PORTAL_BASE) {
    console.log('\n# Portal host')
    {
      const res = await hit(PORTAL_BASE + '/', { portal: true })
      check(locationPath(res, PORTAL_BASE)?.pathname === '/login', '/ → /login', `got ${res.status} ${res.headers.get('location') ?? ''}`)
    }
    {
      const res = await hit(PORTAL_BASE + '/login', { portal: true })
      check(res.status === 200, '/login renders', `got ${res.status}`)
    }
    // The portal has its own /calendar (Sprint 3): there it is a portal page,
    // so signed-out visitors go to the portal sign-in instead of a 404.
    for (const p of [...STAFF_PAGES.filter(x => x !== '/calendar'), '/ai-requests', '/login/../dashboard']) {
      const res = await hit(PORTAL_BASE + p, { portal: true })
      check(res.status === 404, `${p} → 404`, `got ${res.status}`)
    }
    {
      const res = await hit(PORTAL_BASE + '/calendar', { portal: true })
      check(locationPath(res, PORTAL_BASE)?.pathname === '/login', '/calendar → portal /login', `got ${res.status} ${res.headers.get('location') ?? ''}`)
    }
    for (const p of ['/api/services', '/api/management', '/api/auth/session', '/api/portal-users', '/api/portal-requests', '/api/portal-ratings', '/api/invoices']) {
      const res = await hit(PORTAL_BASE + p, { portal: true })
      check(res.status === 404, `${p} → 404`, `got ${res.status}`)
    }
    {
      const res = await hit(PORTAL_BASE + '/portal/home', { portal: true })
      check(locationPath(res, PORTAL_BASE)?.pathname === '/home', '/portal/home → /home', `got ${res.status}`)
    }
  }

  console.log(`\n${passes} passed, ${failures} failed`)
}

main()
  .catch(err => { console.error(err); failures++ })
  .finally(() => process.exit(failures ? 1 : 0))
