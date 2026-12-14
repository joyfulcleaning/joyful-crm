-- Client Portal — "Service completed" emails, per property.
-- Additive only: one new column with a default, so existing rows and the
-- current production build are unaffected.
--   clients.portalCompletedEmails — email the property's portal users when a
--                                   service is marked completed (off by default)
-- Apply before any build that selects clients."portalCompletedEmails":
--   npx prisma db execute --file docs/client-portal/migrations/completed-emails.sql --schema prisma/schema.prisma
-- Rollback: docs/client-portal/migrations/completed-emails-rollback.sql

BEGIN;

ALTER TABLE "clients" ADD COLUMN "portalCompletedEmails" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
