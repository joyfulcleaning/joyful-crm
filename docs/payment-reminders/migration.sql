-- Payment reminder emails to clients (feature/overdue-reminders).
-- Additive only: two defaulted columns on clients, one on invoices, and one new table.
--   clients.paymentReminders       — reminders on/off for the client (off by default)
--   clients.paymentReminderRepeat  — after the one on the due date, every N days until paid (null = only that one)
--   invoices.paymentRemindersOff   — stops the reminders for one invoice (off = reminders run)
--   invoice_reminders              — every reminder sent, and the claim that stops a double send
-- Generated with `prisma migrate diff` (master schema → this branch's schema).
-- Apply before any build of this branch runs against the database (the new
-- Prisma client selects the new client columns):
--   npx prisma db execute --file docs/payment-reminders/migration.sql --schema prisma/schema.prisma
-- Rollback: docs/payment-reminders/rollback.sql

BEGIN;

-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "paymentReminderRepeat" INTEGER DEFAULT 7,
ADD COLUMN     "paymentReminders" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "paymentRemindersOff" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "invoice_reminders" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "milestone" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'auto',
    "channel" TEXT NOT NULL DEFAULT 'email',
    "status" TEXT NOT NULL DEFAULT 'sending',
    "toEmail" TEXT,
    "batchId" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "sentById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "invoice_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoice_reminders_clientId_createdAt_idx" ON "invoice_reminders"("clientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_reminders_invoiceId_dueDate_milestone_key" ON "invoice_reminders"("invoiceId", "dueDate", "milestone");

-- AddForeignKey
ALTER TABLE "invoice_reminders" ADD CONSTRAINT "invoice_reminders_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
