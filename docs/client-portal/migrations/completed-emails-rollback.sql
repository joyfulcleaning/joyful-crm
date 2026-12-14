-- Undo completed-emails.sql. Deploy a build that no longer reads the column first.
BEGIN;

ALTER TABLE "clients" DROP COLUMN IF EXISTS "portalCompletedEmails";

COMMIT;
