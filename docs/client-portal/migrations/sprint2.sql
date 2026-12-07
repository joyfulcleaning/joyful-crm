-- Client Portal — Sprint 2 (requests & approval). Additive only: four new
-- tables, no change to any existing table or column.
-- Generated with `prisma migrate diff` (Sprint 1 schema → Sprint 2 schema),
-- plus the two statements at the end that Prisma can't express.
-- Apply:    npx prisma db execute --file docs/client-portal/migrations/sprint2.sql --schema prisma/schema.prisma
-- Rollback: docs/client-portal/migrations/sprint2-rollback.sql

BEGIN;

-- CreateTable
CREATE TABLE "portal_requests" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "groupId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "portalUserId" TEXT,
    "requesterName" TEXT NOT NULL,
    "requesterEmail" TEXT NOT NULL,
    "requesterPhone" TEXT,
    "requesterRole" TEXT,
    "unit" TEXT NOT NULL,
    "roomSize" TEXT NOT NULL,
    "serviceType" TEXT NOT NULL,
    "requestedDate" DATE NOT NULL,
    "unitNotes" TEXT,
    "accessType" TEXT NOT NULL,
    "accessDetail" TEXT,
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'received',
    "priceMode" TEXT NOT NULL,
    "infoQuestion" TEXT,
    "proposedDate" DATE,
    "proposedTime" TEXT,
    "proposedPrice" DECIMAL(10,2),
    "proposedNote" TEXT,
    "proposedById" TEXT,
    "rejectReason" TEXT,
    "serviceId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_request_photos" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "fileName" TEXT,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_request_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_change_requests" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "requestId" TEXT,
    "portalUserId" TEXT,
    "requesterName" TEXT NOT NULL,
    "requesterEmail" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "newDate" DATE,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "adminNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_events" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "changeRequestId" TEXT,
    "actor" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "portalUserId" TEXT,
    "staffUserId" TEXT,
    "kind" TEXT NOT NULL,
    "message" TEXT,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "data" JSONB,
    "emailTo" TEXT,
    "emailStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_requests_number_key" ON "portal_requests"("number");

-- CreateIndex
CREATE UNIQUE INDEX "portal_requests_serviceId_key" ON "portal_requests"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "portal_requests_idempotencyKey_key" ON "portal_requests"("idempotencyKey");

-- CreateIndex
CREATE INDEX "portal_requests_clientId_status_idx" ON "portal_requests"("clientId", "status");

-- CreateIndex
CREATE INDEX "portal_requests_status_idx" ON "portal_requests"("status");

-- CreateIndex
CREATE INDEX "portal_requests_groupId_idx" ON "portal_requests"("groupId");

-- CreateIndex
CREATE INDEX "portal_requests_portalUserId_idx" ON "portal_requests"("portalUserId");

-- CreateIndex
CREATE UNIQUE INDEX "portal_request_photos_storagePath_key" ON "portal_request_photos"("storagePath");

-- CreateIndex
CREATE INDEX "portal_request_photos_requestId_idx" ON "portal_request_photos"("requestId");

-- CreateIndex
CREATE INDEX "portal_change_requests_serviceId_status_idx" ON "portal_change_requests"("serviceId", "status");

-- CreateIndex
CREATE INDEX "portal_change_requests_status_idx" ON "portal_change_requests"("status");

-- CreateIndex
CREATE INDEX "portal_change_requests_requestId_idx" ON "portal_change_requests"("requestId");

-- CreateIndex
CREATE INDEX "portal_events_requestId_createdAt_idx" ON "portal_events"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "portal_events_changeRequestId_idx" ON "portal_events"("changeRequestId");

-- CreateIndex
CREATE INDEX "portal_events_emailStatus_idx" ON "portal_events"("emailStatus");

-- AddForeignKey
ALTER TABLE "portal_requests" ADD CONSTRAINT "portal_requests_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_requests" ADD CONSTRAINT "portal_requests_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_requests" ADD CONSTRAINT "portal_requests_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_request_photos" ADD CONSTRAINT "portal_request_photos_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "portal_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_change_requests" ADD CONSTRAINT "portal_change_requests_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_change_requests" ADD CONSTRAINT "portal_change_requests_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_change_requests" ADD CONSTRAINT "portal_change_requests_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "portal_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_change_requests" ADD CONSTRAINT "portal_change_requests_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_events" ADD CONSTRAINT "portal_events_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "portal_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_events" ADD CONSTRAINT "portal_events_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "portal_change_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- At most one pending change request per service (two clicks or two people
-- can't stack a reschedule on top of a cancellation).
CREATE UNIQUE INDEX "portal_change_requests_one_pending_per_service"
    ON "portal_change_requests"("serviceId") WHERE "status" = 'pending';

-- Request references start at PR-1001.
ALTER SEQUENCE "portal_requests_number_seq" RESTART WITH 1001;

COMMIT;
