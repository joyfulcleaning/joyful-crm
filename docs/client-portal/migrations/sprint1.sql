-- Client Portal — Sprint 1 schema (additive only)
-- Generated with: prisma migrate diff --from-schema-datamodel <master schema> --to-schema-datamodel prisma/schema.prisma --script
--
-- What it does: 3 NEW tables (portal_users, portal_user_clients, portal_sessions)
-- and 1 NEW column clients."portalPhotoAccess" (BOOLEAN NOT NULL DEFAULT false —
-- PostgreSQL 11+ adds it without rewriting the table). No existing column or
-- table is renamed, altered or dropped.
--
-- Order of deployment: apply this BEFORE deploying any build of
-- feature/client-portal (its Prisma client selects clients."portalPhotoAccess").
-- The current production build ignores the new column and tables.
--
-- Apply:    npx prisma db execute --file docs/client-portal/migrations/sprint1.sql --schema prisma/schema.prisma
-- Rollback: docs/client-portal/migrations/sprint1-rollback.sql

BEGIN;

-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "portalPhotoAccess" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "portal_users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "passwordHash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'invited',
    "inviteTokenHash" TEXT,
    "inviteExpiresAt" TIMESTAMP(3),
    "resetTokenHash" TEXT,
    "resetExpiresAt" TIMESTAMP(3),
    "notifyEmail" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "invitedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_user_clients" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_user_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_sessions" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_users_email_key" ON "portal_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "portal_users_inviteTokenHash_key" ON "portal_users"("inviteTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "portal_users_resetTokenHash_key" ON "portal_users"("resetTokenHash");

-- CreateIndex
CREATE INDEX "portal_user_clients_clientId_idx" ON "portal_user_clients"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "portal_user_clients_portalUserId_clientId_key" ON "portal_user_clients"("portalUserId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "portal_sessions_tokenHash_key" ON "portal_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "portal_sessions_portalUserId_idx" ON "portal_sessions"("portalUserId");

-- CreateIndex
CREATE INDEX "portal_sessions_expiresAt_idx" ON "portal_sessions"("expiresAt");

-- AddForeignKey
ALTER TABLE "portal_users" ADD CONSTRAINT "portal_users_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_user_clients" ADD CONSTRAINT "portal_user_clients_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_user_clients" ADD CONSTRAINT "portal_user_clients_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_sessions" ADD CONSTRAINT "portal_sessions_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
