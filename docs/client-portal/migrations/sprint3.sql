-- Client Portal — Sprint 3 (views, photos, invoices, ratings, reminders).
-- Additive only: two new nullable/defaulted columns and two new tables.
--   clients.portalReminders        — day-before reminder emails to the property's portal users (off by default)
--   portal_users.notificationsSeenAt — when the user last opened the bell
--   portal_ratings                 — one rating per completed service
--   portal_reminders               — which service/date was already reminded
-- Generated with `prisma migrate diff` (Sprint 2 schema → Sprint 3 schema), plus a range check on stars.
-- Apply before any build of this branch runs against the database (the new
-- Prisma client selects clients."portalReminders"):
--   npx prisma db execute --file docs/client-portal/migrations/sprint3.sql --schema prisma/schema.prisma
-- Rollback: docs/client-portal/migrations/sprint3-rollback.sql

BEGIN;

-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "portalReminders" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "portal_users" ADD COLUMN     "notificationsSeenAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "portal_ratings" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "portalUserId" TEXT,
    "raterName" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_reminders" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_ratings_serviceId_key" ON "portal_ratings"("serviceId");

-- CreateIndex
CREATE INDEX "portal_ratings_clientId_idx" ON "portal_ratings"("clientId");

-- CreateIndex
CREATE INDEX "portal_ratings_createdAt_idx" ON "portal_ratings"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "portal_reminders_serviceId_serviceDate_key" ON "portal_reminders"("serviceId", "serviceDate");

-- AddForeignKey
ALTER TABLE "portal_ratings" ADD CONSTRAINT "portal_ratings_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_ratings" ADD CONSTRAINT "portal_ratings_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_ratings" ADD CONSTRAINT "portal_ratings_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_reminders" ADD CONSTRAINT "portal_reminders_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "portal_ratings" ADD CONSTRAINT "portal_ratings_stars_range" CHECK ("stars" BETWEEN 1 AND 5);

COMMIT;
