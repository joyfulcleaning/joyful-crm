# Client Portal — Sprint 3 (Portal views, photos, invoices)

Branch `feature/client-portal`. Scope and acceptance criteria: `IMPLEMENTATION.md` §4.

## Decisions (Julio, 2026-12-07)

1. The portal shows **every service of the property**, including those Joyful schedules in the CRM — 90 days back
   plus everything ahead. Never price, crew, internal/staff notes or the lockbox code. Fee-only lines
   (Cancellation Fee, Inspection Fee) are billing items and stay out.
2. Completion photos: **before and after only, no videos**.
3. **Day-before reminder** to the property's portal users, **turned on per client** in the CRM profile
   ("Client Portal access" → "24-hour reminders"). Off by default.
4. Completed services: **in-portal notification only** (no email).
5. **No "Pay now"** button on invoices.
6. "Forgot password?" and the subdomain go-live are separate tasks.
7. Fees for changes are still not applied (Sprint 2 decision).

## What's in it

| Area | Files |
|---|---|
| Schema (additive) | `clients.portalReminders`, `portal_users.notificationsSeenAt`, `portal_ratings`, `portal_reminders` — SQL in `migrations/sprint3.sql` |
| Services view | `lib/portal/services.ts` — list/detail, photo rule, photos (resized public links via `lib/photo-url.ts`) |
| Change requests on CRM services | `requestServiceChange` in `lib/portal/request-actions.ts`; `POST /api/portal/services/:id/change`; CRM: Requests → Client Portal → "Changes to scheduled services" |
| Ratings | `lib/portal/ratings.ts`; `POST /api/portal/services/:id/rating`; ≤ 3 stars → email + push to Joyful; CRM: Client Portal → "Ratings" |
| Invoices | `lib/portal/invoices.ts`; `GET /api/portal/invoices`, `GET /api/portal/invoices/:id/pdf` (same PDF as the CRM through `lib/invoice-pdf-data.ts`, now shared with the staff route) |
| Notifications (bell) | `lib/portal/notifications.ts`, `GET/POST /api/portal/notifications` — built from Joyful's answers, services completed (14 days) and services tomorrow |
| Reminder cron | `app/api/cron/portal-reminders` (daily 13:00 UTC, `vercel.json`); claims `portal_reminders` before sending, so never twice |
| Portal UI | `/calendar`, `/invoices`, `/services/[id]`, bell in the header, Account → Notifications; Requests list includes CRM services; Home "next 7 days" uses all services; request detail shows photos + rating once done |
| CRM UI | profile switches (`components/clients/ClientPortalAccess.tsx` → `PortalSettings`), `components/portal-admin/PortalChangesAndRatings.tsx` |

Photo rule: shown only when the service belongs to the user's property **and** is completed or invoiced **and**
Joyful turned photo access on for that property. Service photos live in the public `service-photos` bucket (as for
staff); the portal only hands out links when the rule passes.

Existing code touched: the staff invoice PDF route (now calls the shared loader — verified identical data on the 40
latest invoices), `vercel.json` (one cron added), `app/api/portal-access/[clientId]` (GET + `reminders`).

## Deploy order

1. Apply `migrations/sprint3.sql` **before** any build of this branch runs against the database (the new Prisma
   client reads `clients."portalReminders"`).
2. Push → Preview. The reminder cron only runs on Production deployments.

## Testing

`npm test` — 123 tests. Sprint 3 adds: no prices/crew/notes in the services view, other property → 403, photos
never for incomplete services / other properties / access off, no videos, invoices never drafts or other properties,
PDF 403, overdue total = invoices list, one rating per completed service, low-rating alert, change request on a CRM
service, reminder only where turned on, only to users with email on, never twice.

## Production test run (2026-12-07)

- `sprint3.sql` applied; clients / services / invoices unchanged by it (51 / 1855 / 411).
- End-to-end on the production database with the **Nathasha Salcedo** test client (local `next start`, same code):
  **46/46** — services view (60 real + 3 temporary TEST services, no prices/notes/crew), photos (before → after, no
  video, resized), other-property 403s (service, photos, rating, change, invoice PDF), ratings (only completed, once,
  2-star alert), change request on a CRM service (pending → rejected, service untouched), invoices + PDF (portal and
  staff), bell (unread → read), email preference, profile switches, reminder cron (sent once, second run 0).
- Sprint 1 smoke (signed out): **38/38** (portal host `/calendar` is now a portal page). Every GET route outside
  `/api/portal` refuses the portal cookie, except `/api/calendar/test.ics`, a pre-existing public test feed with
  made-up data (no session involved).
- Cleanup: the 3 TEST services (and their photos rows, rating, change request, reminder log) deleted; Nathasha's
  photo access and reminders back off; test session removed; her portal user back to "must change password".

## Rollback

Code first (redeploy without Sprint 3), then `migrations/sprint3-rollback.sql`.
