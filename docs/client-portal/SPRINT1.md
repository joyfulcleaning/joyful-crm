# Client Portal — Sprint 1 (Foundation)

Branch `feature/client-portal`. Scope and acceptance criteria: `IMPLEMENTATION.md` §4.

## What's in it

| Area | Files |
|---|---|
| Shared lists | `lib/service-types.ts` → `ROOM_SIZES`, `PORTAL_SERVICE_TYPES` (both staff service modals now import `ROOM_SIZES`; same values) |
| Schema (additive) | `PortalUser`, `PortalUserClient`, `PortalSession`, `Client.portalPhotoAccess` — SQL in `migrations/sprint1.sql` |
| Routing | `proxy.ts` (replaces `middleware.ts`, Next 16) + `lib/portal/host.ts` |
| Portal auth | `lib/portal/{credentials,session,auth}.ts`, `app/api/portal/auth/*`, forced change at `/portal/change-password` |
| Portal API | `GET /api/portal/me`, `GET /api/portal/lists`, `GET /api/portal/properties/:id` |
| Portal UI | `app/portal/*`, `components/portal/*`, styles `app/portal/portal.css` (prototype CSS scoped under `.jp`) |
| Admin (CRM) | **Client profile → "Client Portal access"** (`components/clients/ClientPortalAccess.tsx`) and Clients → **Portal** tab (`components/clients/PortalTab.tsx`); APIs `app/api/portal-users/*`, `app/api/portal-access/[clientId]` — admin only, audited |
| Tests | `tests/` (Vitest in its own package), `scripts/portal-smoke.mjs` |

## How access works (Julio, 2026-12-07)

- Each client's profile in the CRM has a **Client Portal access** section: name, role, **work email (the login)**
  and **work phone** of each person with access.
- Joyful sets a **temporary password** (typed, or generated if left blank) and hands it over itself. **No email
  is sent** when access is created or reset.
- On the next sign-in the portal only shows "Choose your password" until the user replaces it; every portal API
  answers 403 `password_change_required` until then. "Reset password" in the CRM repeats this and signs the user
  out everywhere.
- The same work email on another client's profile adds that property to the same account (password unchanged).
- Removing access from a profile unlinks that property; if it was the last one the account is disabled.
- "Forgot password?" on the sign-in page still emails a 1-hour reset link — only when the user asks for it.

## How the portal is served

- **Subdomain** `portal.joyfulcleaningservicesnc.com` (any host starting with `portal.`): clean URLs (`/login`, `/home`).
  Only portal pages and `/api/portal/*` exist there; staff pages → portal 404, staff APIs → 404.
- **Any other host** (CRM domain, Vercel Preview, localhost): the portal is at `/portal/*`; staff routes unchanged.
- Locally: `http://portal.localhost:3000` in Chrome behaves like the subdomain.

Portal sessions use their own cookie (`jp_session`, opaque token, row in `portal_sessions`).
The staff guard `getAuthUser()` never reads it, so a portal session gets 401 on every staff API.

## Deploy order

1. **Applied to production on 2026-12-07** (Preview shares that database). For any other database, apply `migrations/sprint1.sql` to the target database **before** any build of this branch runs against it
   (the new Prisma client selects `clients."portalPhotoAccess"`):
   `npx prisma db execute --file docs/client-portal/migrations/sprint1.sql --schema prisma/schema.prisma`
2. Deploy. Optional env var: `PORTAL_PUBLIC_URL` (Production only, once the subdomain is live:
   `https://portal.joyfulcleaningservicesnc.com`). Without it, links in portal emails point back to the host that
   sent them (`…/portal/invite/…` on Preview).
3. Subdomain go-live (later): add `portal.joyfulcleaningservicesnc.com` to the Vercel project, CNAME `portal` →
   `cname.vercel-dns.com` at IONOS, set `PORTAL_PUBLIC_URL`.

## Testing

```sh
npm --prefix tests install   # once
npm test                     # 64 unit/route tests, no database needed

# against a running server (next start or a Preview URL)
SMOKE_PORTAL_EMAIL=… SMOKE_PORTAL_PASSWORD=… SMOKE_OTHER_CLIENT_ID=<a property not assigned to that user> \
  node scripts/portal-smoke.mjs --base <url> [--portal-base <url> --portal-host portal.localhost:3000]
```

The smoke test checks: staff pages without a session still redirect to `/login?callbackUrl=…`; portal pages
redirect to the portal sign-in; own property → 200, any other → 403; every `app/api` route outside `/api/portal`
refuses the portal cookie; the portal host serves nothing but the portal; sign-out revokes the session.

Manual pass: sign in as the test user (Gmail `+portal`, The One at Fayetteville as primary) with the temporary
password → "Choose your password" → Home/Properties show only that property → change the property id in the URL →
"You don't have access" → in the CRM, open The One at Fayetteville's profile → "Client Portal access" → Reset
password → the open portal tab is signed out on next load and asks for the new temporary password.

## Rollback

Code: redeploy `master`. Database (after the code): `migrations/sprint1-rollback.sql` — drops only the three
portal tables and the `portalPhotoAccess` column.
