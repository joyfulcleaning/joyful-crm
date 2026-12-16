import crypto from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase'

// ─── Photos clients attach to a request (unit condition) ──────────────────────
// Private bucket: files are reached only through short-lived signed URLs.
// Storage itself enforces the type and size limits, so a client can't upload
// something else even with a valid upload URL.

export const PORTAL_PHOTOS_BUCKET = 'portal-request-photos'
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_PHOTOS_PER_SUBMISSION = 10
export const PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/webp': 'webp',
}

let bucketReady: Promise<void> | null = null

export function ensurePortalPhotosBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const admin = supabaseAdmin()
      const settings = { public: false, fileSizeLimit: MAX_PHOTO_BYTES, allowedMimeTypes: Object.keys(PHOTO_TYPES) }
      const { data } = await admin.storage.getBucket(PORTAL_PHOTOS_BUCKET)
      if (!data) {
        const { error } = await admin.storage.createBucket(PORTAL_PHOTOS_BUCKET, settings)
        if (error) throw error
      } else if (data.public) {
        const { error } = await admin.storage.updateBucket(PORTAL_PHOTOS_BUCKET, settings)
        if (error) throw error
      }
    })().catch(err => {
      bucketReady = null
      throw err
    })
  }
  return bucketReady
}

export function photoPath(requestId: string, contentType: string): string {
  return `${requestId}/${crypto.randomUUID()}.${PHOTO_TYPES[contentType]}`
}

// Only paths this server handed out for this same request.
export function isPhotoPathFor(requestId: string, path: unknown): path is string {
  if (typeof path !== 'string') return false
  const escaped = requestId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped}/[0-9a-f-]{36}\\.(jpg|png|heic|webp)$`).test(path)
}

export async function createPhotoUploadUrl(path: string): Promise<string> {
  await ensurePortalPhotosBucket()
  const { data, error } = await supabaseAdmin().storage.from(PORTAL_PHOTOS_BUCKET).createSignedUploadUrl(path)
  if (error || !data) throw error ?? new Error('No upload URL')
  return data.signedUrl
}

// Signed links (1 hour): a resized one for the grid and the original.
export async function signedPhotoUrls(paths: string[]): Promise<Record<string, { thumb: string | null; full: string | null }>> {
  const out: Record<string, { thumb: string | null; full: string | null }> = {}
  if (paths.length === 0) return out
  const storage = supabaseAdmin().storage.from(PORTAL_PHOTOS_BUCKET)
  const full = await storage.createSignedUrls(paths, 3600)
  for (const p of paths) out[p] = { thumb: null, full: null }
  for (const f of full.data ?? []) if (f.path && f.signedUrl) out[f.path].full = f.signedUrl
  await Promise.all(paths.map(async p => {
    if (p.endsWith('.heic')) return // browsers can't show HEIC thumbnails
    const { data } = await storage.createSignedUrl(p, 3600, { transform: { width: 400, height: 400, resize: 'cover', quality: 60 } })
    out[p].thumb = data?.signedUrl ?? null
  }))
  return out
}

// Files of a deleted request that no other request of the submission uses.
export async function removePortalPhotos(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await supabaseAdmin().storage.from(PORTAL_PHOTOS_BUCKET).remove(paths)
  if (error) throw error
}
