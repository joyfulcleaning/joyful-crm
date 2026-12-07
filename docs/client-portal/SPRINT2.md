# Client Portal — Sprint 2 (Requests & approval)

Branch `feature/client-portal`. Scope and acceptance criteria: `IMPLEMENTATION.md` §4.

## Decisions (Julio, 2026-12-07)

- **Own tables**, not `AiRequest`: that queue is read by the staff mobile app, its badge and the ChatGPT connector,
  and its approval follows the phone assistant's rules. Portal requests show **only in the web CRM** for now
  (Requests → **Client Portal** tab, admin only); the phone app is untouched.
- **Fees for reschedule/cancellation: not applied yet** — decided after everything else is in place. The portal says
  "Joyful reviews every change"; no percentage is shown or charged.
- Services with no automatic price (`calcPrices()` returns nothing — e.g. Move In/Out, or a property without a
  Management) arrive as **manual price**: the admin must type the price to approve or to propose a date.
- The client only picks a **date**; Joyful sets the time on approval.
- The One at Fayetteville stays without a Management. Tests use the clients **Julio Rodríguez** and **Nathasha
  Salcedo**, in production. Both price manually (Julio's Management is "Private Customer" with no unit prices);
  automatic pricing is covered by the unit tests.
- The **Overdue invoices** card was brought forward from Sprint 3.

## What's in it

| Area | Files |
|---|---|
| Schema (additive, 4 new tables) | `PortalRequest`, `PortalRequestPhoto`, `PortalChangeRequest`, `PortalEvent` — SQL in `migrations/sprint2.sql` |
| Lifecycle (pure, tested) | `lib/portal/request-status.ts`, `lib/portal/dates.ts` (New York business day) |
| Create / list / read | `lib/portal/requests.ts` |
| Joyful's actions + approval | `lib/portal/approval.ts` |
| Client's actions | `lib/portal/request-actions.ts` |
| History, emails, alerts | `lib/portal/events.ts`, `lib/portal/request-emails.ts` |
| Photos | `lib/portal/photos.ts` — private bucket `portal-request-photos` (created on first upload; 10 MB, JPG/PNG/HEIC/WEBP enforced by storage) |
| Overdue card | `lib/portal/invoices.ts` |
| Portal API | `app/api/portal/requests` (GET list, POST create), `…/active-units`, `…/[id]` (GET), `…/[id]/reply`, `…/accept-date`, `…/decline-date`, `…/change`, `…/photos` |
| CRM API (admin) | `app/api/portal-requests` (GET), `…/[id]` (GET, POST action), `app/api/portal-change-requests/[id]` (POST) |
| Portal UI | `/new` (Request a Unit Turn), `/requests`, `/requests/[id]`, Home (waiting on you, next 7 days, overdue invoices), nav |
| CRM UI | `components/portal-admin/PortalRequestsPanel.tsx`; tab in `app/(dashboard)/ai-requests/page.tsx`; badge via `api/sync-status` (`portalRequestsPending`) + Sidebar |

## How it works

1. **Client sends "Request a Unit Turn"** — one request per unit row (shared `groupId`, reference `PR-1001`…), with the
   exact unit text. Property and "requested by" come from the portal profile. Duplicate unit → warning, not a block.
   The same submission retried returns the same requests (`idempotencyKey`). **Nothing goes on the calendar.**
   Client gets a "Request received" email; Joyful gets email + push (Settings → Notifications → AI requests toggles).
2. **Joyful (CRM → Requests → Client Portal)**: approve (date, time, price, crew, lockbox code) · propose another date
   (date, time, price if manual) · ask for info · decline. Each one emails the client and writes `AuditLog`.
3. **Approve = exactly one service**, created like "New Service" (JOYFUL CLEANING staff added, audit, "new service"
   alert). The request is claimed and the service created in one transaction; `serviceId` is unique.
   Access + instructions go to the service's note thread for the crew; the requester goes to internal notes.
4. **Client answers**: reply to a question → back to Joyful · accept the proposed date → the service is created with
   what Joyful proposed (the proposing admin is its creator) · decline → back to Joyful.
5. **Confirmed service** → "Request reschedule" / "Request cancellation" (until the service day). The service stays on
   the calendar until an admin approves; one pending change per service (partial unique index). Approving a reschedule
   moves the date (and re-arms the day-before reminder); approving a cancellation marks the service cancelled.
6. **Every email is recorded** in `portal_events` (sent / failed / skipped). Failed ones keep the message and can be
   resent from the request in the CRM ("Retry failed emails"). `PORTAL_EMAIL_MODE=log` records without sending.

Client-facing status: Request received → Pending approval / Needs info / New date proposed → Confirmed → In progress →
Completed → Invoiced (from the service itself) · Cancelled (declined, or service cancelled/deleted).

## Deploy order

1. Apply `migrations/sprint2.sql` (four new tables; no existing table changes) **before** testing this branch:
   `npx prisma db execute --file docs/client-portal/migrations/sprint2.sql --schema prisma/schema.prisma`
   Until then, the portal Home still loads (cards that need the new tables stay empty) and the CRM badge ignores them.
2. Push the branch → Preview. Optional env: `PORTAL_EMAIL_MODE=log`.
3. The photos bucket is created automatically by the first upload.

## Testing

```sh
npm test          # 108 tests: lifecycle, dates, form validation, pricing mode, one request per unit,
                  # idempotent resubmit, cross-property 403, double approval = one service, change rules
```

Manual pass (production, test clients only): portal users for **Julio Rodríguez** and **Nathasha Salcedo** (emails
are Julio's Gmail aliases) → send a 2-unit request with a photo → CRM shows 2 requests, nothing on the calendar →
approve one (auto price), propose a date on the other (manual price) → client accepts → one service each → request a
reschedule → approve → date moves. Then clean up the test services.

## Production test run (2026-12-07)

- `sprint2.sql` applied; clients / services / invoices unchanged (51 / 1854 / 411).
- Test portal users (Julio's Gmail aliases): `juliorodriguez0111+portal-julio@gmail.com` → Julio Rodríguez,
  `juliorodriguez0111+portal-nathasha@gmail.com` → Nathasha Salcedo. Left with a temporary password.
- End-to-end script (local `next start` on the production database): **55/55** — 2-unit request, replay, photo,
  cross-property 403s, double approval → one service, ask info → reply, propose → double accept → one service,
  reschedule approved, cancellation rejected, decline. Sprint 1 smoke signed in: **177/177**.
- Everything the test created was deleted afterwards (3 services, 7 requests, 3 photos). Service numbers
  #7896–#7898 were used and are now gaps.
- Found, not changed: Settings → Business → Primary Email is `nathashajoyfulcleaningservicesnc.com` (no `@`), so
  every email alert to Joyful fails ("No recipients defined") — portal ones and the existing CRM ones. Push works.

## Rollback

Code: redeploy without this branch. Database (after the code): `migrations/sprint2-rollback.sql` drops only the four
new tables. Services already created from approved requests stay in the CRM.
