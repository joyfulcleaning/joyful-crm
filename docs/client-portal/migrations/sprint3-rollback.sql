-- Client Portal — Sprint 3 rollback. Deploy code without Sprint 3 first (the
-- Sprint 3 Prisma client reads clients."portalReminders").
-- WARNING: deletes every portal rating and the reminder log.

BEGIN;
DROP TABLE IF EXISTS "portal_reminders";
DROP TABLE IF EXISTS "portal_ratings";
ALTER TABLE "portal_users" DROP COLUMN IF EXISTS "notificationsSeenAt";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "portalReminders";
COMMIT;
