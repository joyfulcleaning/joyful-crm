export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { canAccessClient, requirePortalUser } from '@/lib/portal/auth'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'
import { isOpenRequest } from '@/lib/portal/request-status'
import { clientActor, recordEvent } from '@/lib/portal/events'
import {
  createPhotoUploadUrl, isPhotoPathFor, MAX_PHOTO_BYTES, MAX_PHOTOS_PER_SUBMISSION, PHOTO_TYPES, photoPath, signedPhotoUrls,
} from '@/lib/portal/photos'

type Ctx = { params: Promise<{ id: string }> }

async function ownRequest(request: Request, ctx: Ctx) {
  const guard = await requirePortalUser(request)
  if (guard.response) return { response: guard.response }
  const { id } = await ctx.params
  const row = await prisma.portalRequest.findUnique({ where: { id }, select: { id: true, clientId: true, groupId: true, status: true } })
  if (!row) return { response: NextResponse.json({ error: 'Request not found.' }, { status: 404 }) }
  if (!canAccessClient(guard.user, row.clientId)) {
    return { response: NextResponse.json({ error: 'You do not have access to this request.' }, { status: 403 }) }
  }
  return { user: guard.user, row }
}

// GET — the photos attached to this request's submission, as 1-hour links.
export async function GET(request: Request, ctx: Ctx) {
  try {
    const own = await ownRequest(request, ctx)
    if (own.response) return own.response
    const photos = await prisma.portalRequestPhoto.findMany({
      where: { request: { groupId: own.row.groupId } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, storagePath: true, contentType: true },
    })
    const urls = await signedPhotoUrls(photos.map(p => p.storagePath))
    return NextResponse.json(photos.map(p => ({ id: p.id, contentType: p.contentType, ...urls[p.storagePath] })))
  } catch (error) {
    console.error('[GET /api/portal/requests/:id/photos]', error)
    return NextResponse.json({ error: 'Could not load the photos.' }, { status: 500 })
  }
}

// POST — two steps, like service photos: { prepare: true, contentType, size }
// returns a signed URL the browser uploads straight to storage; then
// { storagePath, contentType, size, fileName } records it. Up to 10 photos per
// submission, JPG / PNG / HEIC / WEBP, 10 MB each, while the request is open.
export async function POST(request: Request, ctx: Ctx) {
  try {
    const own = await ownRequest(request, ctx)
    if (own.response) return own.response
    const { user, row } = own
    if (!withinPortalLimits(request, 'photo', user.id, 60, 120)) return tooManyAttempts()
    if (!isOpenRequest(row.status)) return NextResponse.json({ error: 'Photos can only be added while the request is being reviewed.' }, { status: 409 })

    const body = (await readJson(request)) ?? {}
    const contentType = typeof body.contentType === 'string' ? body.contentType.toLowerCase() : ''
    const size = Number(body.size)
    if (!PHOTO_TYPES[contentType]) return badRequest('Only JPG, PNG, HEIC or WEBP photos.')
    if (!Number.isFinite(size) || size <= 0 || size > MAX_PHOTO_BYTES) return badRequest('Each photo can be up to 10 MB.')

    const count = await prisma.portalRequestPhoto.count({ where: { request: { groupId: row.groupId } } })
    if (count >= MAX_PHOTOS_PER_SUBMISSION) return badRequest(`Up to ${MAX_PHOTOS_PER_SUBMISSION} photos per request.`)

    if (body.prepare) {
      const storagePath = photoPath(row.id, contentType)
      const uploadUrl = await createPhotoUploadUrl(storagePath)
      return NextResponse.json({ uploadUrl, storagePath })
    }

    if (!isPhotoPathFor(row.id, body.storagePath)) return badRequest('Invalid photo.')
    const photo = await prisma.portalRequestPhoto.create({
      data: {
        requestId: row.id,
        storagePath: body.storagePath,
        contentType,
        sizeBytes: Math.round(size),
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : null,
      },
      select: { id: true },
    })
    // One history line per batch: the form sends `last: true` with its final photo.
    if (body.last) {
      await recordEvent(prisma, { requestId: row.id, who: clientActor(user), kind: 'photos_added', data: { count: count + 1 } })
    }
    return NextResponse.json(photo, { status: 201 })
  } catch (error) {
    console.error('[POST /api/portal/requests/:id/photos]', error)
    return NextResponse.json({ error: 'Could not attach the photo.' }, { status: 500 })
  }
}
