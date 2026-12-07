# Client Portal — Implementation Brief for Claude Code

Owner: Julio (sole developer, Joyful CRM). Prepared 2026-12-07.

This brief turns the approved **Client Portal prototype** into a production feature of `joyful-crm`.
Read it fully before writing code. It sits on top of the product spec in
`Joyful_CRM_Unit_Turn_Portal_Requirements.pdf` (same folder). Where they differ, **this brief wins**
(it records decisions made after the PDF was written).

---

## 0. Ground rules

1. **Read `AGENTS.md` first.** This repo runs Next.js 16.x: APIs and conventions differ from older versions.
   Check `node_modules/next/dist/docs/` before using any Next API.
2. **Plan before code.** For each sprint: inspect the code, write a short gap analysis + plan
   (schema changes, routes, files touched), and **wait for Julio's approval** before editing.
3. **Never invent** property IDs, client names, prices, rates or credentials. Read them from the
   database or ask.
4. **Do not change** existing scheduling, pricing, invoicing, payroll, or the staff dashboard/mobile app
   behaviour unless Julio approves it explicitly.
5. **Migrations are additive.** New tables/columns only; no renames or drops of existing columns.
   Every migration must be safe to deploy before the UI ships.
6. **Secrets stay server-side.** Never expose CRM data, Supabase service keys or other clients' data to the browser.
7. Work on a branch (`feature/client-portal`), small commits, and deploy to a **Vercel Preview** first.

## 0.1 Decided: URL and entry point

- The portal runs inside this repo (Vercel) and is served on its own subdomain:
  **`https://portal.joyfulcleaningservicesnc.com`** (Julio adds a CNAME at IONOS DNS → Vercel when ready).
  Build it so the portal routes work both on that host and on Vercel Preview URLs
  (e.g. host-based rewrite in middleware to an `app/portal/*` route group, or equivalent for Next 16 — propose it in the plan).
- The public website (static, hosted on IONOS, separate from this repo) has **one** entry point only:
  a **"Client Portal"** link in the footer of the Business view pointing to the root of that subdomain.
  No "Request a Unit Turn" deep link on the website for now. The portal root must send signed-out users
  to the login and signed-in users to Home.
- The website link is published only when the portal is live — do not touch the website.

---

## 1. What already exists in the CRM (reuse it)

| Need | Already in repo | Notes |
|---|---|---|
| Property record | `Client` model | `name`, `email`, `contactName`, `contactPhone`, `propertyCode`, `managementId` |
| Pricing per property | `Management.priceConditions` + `lib/pricing.ts` → `calcPrices()` | Auto-prices only `Standard Clean`, `Deep Clean`, `Heavy Deep Clean`, `Office Clean` by room size |
| Service types | `lib/service-types.ts` → `SERVICE_TYPES` | `Service.type` is a free string |
| Room sizes | `components/modals/ServiceModal.tsx` → `ROOM_SIZES` = `1BR, 2BR, 3BR, Office/Amenities, Other` | Hard-coded in the modal — move to `lib/` |
| Services / calendar | `Service` model, `ServiceStatus` enum (`pending, in_progress, completed, cancelled, reschedule`) | `invoicedAt` marks billed |
| Review queue | `AiRequest` model + `app/api/ai-requests` + `lib/ai-requests.ts` | `pending/approved/rejected`, `payload Json`, `resultServiceId`, `resolvedBy` |
| Photos | `ServicePhoto` + `app/api/services/[id]/photos/*` + `lib/photo-url.ts` | Uploaded by staff from the app |
| Invoices | `Invoice` + `InvoiceStatus` (`draft, sent, paid, overdue`) + cron `mark-overdue-invoices` + `lib/invoice-overdue.ts`, `lib/invoice-pdf.ts` | Overdue already computed by the CRM |
| Email | `resend`, `lib/email.ts`, `lib/request-email.ts` (branded request emails) | |
| Admin alerts | `lib/notify-admin.ts`, `lib/push.ts` | |
| Audit | `AuditLog` model + `lib/audit.ts` | |
| Rate limiting | `lib/rate-limit.ts` | |
| Staff auth | `next-auth` v4 + `middleware.ts` (staff routes only), `lib/mobile-auth.ts` | **No client/portal login exists** |

---

## 2. Decisions taken in the design (must be honoured)

- **Request form ("Request a Unit Turn")**
  - **No property picker.** The property is the one assigned to the signed-in portal user
    (if a user has several, default to their primary; a switcher is a later enhancement).
  - **Requested by is not typed.** Name, work email and work phone come from the portal user's
    profile (role shown, e.g. *Maintenance Supervisor*). Read-only, with "contact Joyful to change it".
  - **Bedroom size** (replaces "Floor plan"): exactly the CRM `ROOM_SIZES` list.
  - **Service type**: the CRM `SERVICE_TYPES` list **minus** `Cancellation Fee` and `Inspection Fee`.
  - Multiple unit rows per submission → one linked request per unit (shared group id).
  - Unit access (Keys at leasing office / Maintenance provides access / Unit unlocked / Other + details),
    special instructions, optional photos (JPG/PNG/HEIC/WEBP ≤ 10 MB, max 10).
  - Warn (don't block) when the same property + unit already has an active request.
  - Success screen shows the reference(s) and states **the date is not confirmed yet**.
- **Service detail (confirmed service)**: two buttons, **Request reschedule** and **Request cancellation**.
  Both create a change request for admin approval; the service stays on the calendar until approved.
  Fee shown to the client: **0%** with ≥ 48 h notice, **25%** under 48 h, **50%** same day
  (confirm these percentages with Julio against the contract before launch).
- **Crew/team is NOT shown** to clients anywhere (keep it in data, hide in UI).
- **Photos**: visible in the service detail only when the service is completed/invoiced, the
  service belongs to the user's property, and photo access is enabled for that client.
- **Home** shows an **Overdue invoices** card: total past due + each overdue invoice
  (number, amount, property, due date, days late) linking to Invoices. Invoices list marks them "Overdue".
- Branding: Joyful purple palette and Plus Jakarta Sans as in `prototype/portal.css`.

---

## 3. What must be built

### 3.1 Data model (additive)

- `PortalUser` — `id, name, role (string: "Maintenance Supervisor", "Leasing", "Property Manager"…), email (unique), phone, passwordHash or login-token fields, status, lastLoginAt, timestamps`.
- `PortalUserClient` — join table `portalUserId ↔ clientId` (+ `isPrimary`). Authorisation is always by this table.
- `Client.portalPhotoAccess Boolean @default(false)` (or a `Setting`) — controls photo visibility.
- Portal requests: **reuse `AiRequest`** with `platform = "portal"` and new `type`s
  (`portal_unit_turn`, `portal_reschedule`, `portal_cancel`), plus nullable `portalUserId` and `groupId`.
  If reuse turns out to be awkward, propose a dedicated `PortalRequest` table in the plan — don't decide alone.
- Status mapping for the portal (no enum changes unless approved):

| Portal label | Source |
|---|---|
| Request received / Pending approval | `AiRequest.status = pending` |
| Needs info / New date proposed | `AiRequest` pending + admin message / proposed date in `payload` |
| Confirmed | `Service.status = pending` with a linked request (approved) |
| In progress | `Service.status = in_progress` |
| Completed | `Service.status = completed` and `invoicedAt` null |
| Invoiced | `invoicedAt` not null |
| Cancelled | `AiRequest.status = rejected` (cancelled) or `Service.status = cancelled` |

### 3.2 Auth (separate from staff)

- Portal login at `/portal/login` (email + password, or magic link via Resend — **ask Julio which**).
- Separate session/cookie from staff `next-auth`; a portal session must **never** reach staff routes or APIs.
- Admin screen in the CRM to invite/disable portal users and assign properties.

### 3.3 API (all under `/api/portal/*`, server-side checks on every call)

- `GET me` — profile + assigned properties.
- `GET lists` — room sizes + allowed service types (from the shared `lib/` constants).
- `POST requests` — zod validation, rate limit, idempotency key, one request per unit, duplicate warning, admin notification, receipt email.
- `GET requests`, `GET requests/:id` — only for the user's properties.
- `POST requests/:id/change` — reschedule/cancel request with reason (+ new date for reschedule).
- `POST requests/:id/reply`, `POST requests/:id/accept-date`, `POST requests/:id/decline-date`.
- `POST requests/:id/rating`.
- `GET services/:id/photos` — signed URLs, only when allowed.
- `GET invoices`, `GET invoices/:id/pdf` — user's properties only; overdue uses the CRM's own `overdue` logic.
- Photo uploads on requests: protected storage (reuse the existing upload-url pattern), type/size validated.

### 3.4 Admin side (CRM)

- Portal requests appear in the existing requests/AI queue with a "Portal" badge.
- Approve → creates **exactly one** `Service` (idempotent, keeps `resultServiceId`), price via `calcPrices()`;
  types without auto-price are flagged for manual price.
- Propose new date / ask for info / approve or reject change requests.
- Every action writes `AuditLog` and sends the matching email.

### 3.5 Portal UI

Rebuild the prototype screens in the app (React/TSX, the repo's styling conventions):
Login, Home, Calendar, Requests list, Request detail (+ change modal, rating, photos lightbox),
New request form, Properties, Invoices, Account, Notifications.
Use `prototype/` for layout, copy and states. Remove the prototype-only "simulate Joyful" buttons.

---

## 4. Sprints and acceptance criteria

### Sprint 1 — Foundation
- Shared `lib/` constants for room sizes and portal service types (staff modal keeps working).
- `PortalUser`, `PortalUserClient`, photo-access flag; migration applied on a Preview DB.
- Portal login/logout, session isolation, admin invite/assign screen.
- **Done when:** a portal user signs in and sees only their properties; any other property ID returns 403;
  a portal session gets 401/403 on every staff route.

### Sprint 2 — Requests & approval
- New request form + API, change requests, replies, accept/decline proposed date.
- Admin queue integration, approval → one `Service`, emails, audit log.
- **Done when:** one submission = one request per unit in the queue with the exact unit text;
  nothing is on the calendar before approval; approving twice creates one service;
  every state change sends (or logs for retry) an email and writes an audit entry.

### Sprint 3 — Portal views, photos, invoices
- Home, calendar, lists, detail, photos (rules above), invoices + PDF, overdue card, notifications, account.
- **Done when:** photos never show for incomplete services or other properties; invoice list and PDF
  are limited to the user's properties; overdue totals match the CRM.

### Before production
- Tests for authorisation (cross-property access must fail), request creation, approval idempotency,
  fee calculation. The repo has no test runner yet — propose one (e.g. Vitest) in the Sprint 1 plan.
- Rate limits on login and submissions; input sanitising; upload validation.
- Deploy to Vercel Preview with a copy of the data → Julio tests → merge to `master` → production deploy.
- Rollback note for each migration.
- Pilot with one property (The One at Fayetteville) for 1–2 weeks before inviting all clients.

---

## 5. Open questions for Julio (ask, don't assume)

1. ~~Portal URL~~ — decided: `portal.joyfulcleaningservicesnc.com` (see 0.1).
2. Login method: password or magic link?
3. Exact list of properties (`Client` records) and their supervisors for the pilot.
4. Pricing for service types without auto-price (Move In/Out, Touch Up, …): manual review?
5. Reschedule/cancellation fee percentages — confirm against the contracts.
6. Should clients see photos while a service is still in progress? (Design: no.)

---

## 6. Files in this folder

- `IMPLEMENTATION.md` — this brief.
- `Joyful_CRM_Unit_Turn_Portal_Requirements.pdf` — original product spec.
- `prototype/` — the approved design: `Client Portal - Prototype.html`, `portal.css`, `portal-data.js`
  (demo data + status/fee rules), `portal-ui.jsx`, `portal-screens.jsx`. Images referenced as `assets/…`
  are not included; use the CRM's real photos/logos. `portal-data.js` holds **demo data only**.
