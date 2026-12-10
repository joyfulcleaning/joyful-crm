-- Rollback of docs/payment-reminders/migration.sql. Deploy a build without
-- this branch first: its Prisma client selects the columns dropped here.
BEGIN;
DROP TABLE IF EXISTS "invoice_reminders";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "paymentRemindersOff";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "paymentReminders",
  DROP COLUMN IF EXISTS "paymentReminderRepeat";
COMMIT;
