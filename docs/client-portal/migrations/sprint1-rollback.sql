-- Client Portal — Sprint 1 rollback
-- Removes only what sprint1.sql created. Deletes all portal users, their
-- property assignments and sessions, and the per-property photo-access flag.
-- Roll back the code first (redeploy master), then run this.
--
-- npx prisma db execute --file docs/client-portal/migrations/sprint1-rollback.sql --schema prisma/schema.prisma

BEGIN;

DROP TABLE IF EXISTS "portal_sessions";
DROP TABLE IF EXISTS "portal_user_clients";
DROP TABLE IF EXISTS "portal_users";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "portalPhotoAccess";

COMMIT;
