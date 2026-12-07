-- Client Portal — Sprint 2 rollback. Drops only the four tables sprint2.sql
-- created (their indexes, constraints and sequence go with them). Nothing
-- outside the portal references them. Deploy code without Sprint 2 first.
-- WARNING: deletes every portal request, its photos rows, change requests and
-- history. Services already created from approved requests stay in the CRM.
-- Photo files in the "portal-request-photos" storage bucket are not removed.

BEGIN;
DROP TABLE IF EXISTS "portal_events";
DROP TABLE IF EXISTS "portal_request_photos";
DROP TABLE IF EXISTS "portal_change_requests";
DROP TABLE IF EXISTS "portal_requests";
COMMIT;
