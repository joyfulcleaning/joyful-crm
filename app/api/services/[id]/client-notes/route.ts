export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { loadServiceMessages, replyToClientNote } from '@/lib/portal/client-notes'
import { portalLinkBase } from '@/lib/portal/emails'
import { actionError, readJson } from '@/lib/portal/http'

// The Client Portal conversation of a service — admin only, apart from the
// crew's notes. GET lists it; POST { message } answers the client.

type Ctx = { params: Promise<{ id: string }> }

async function rejectNonAdmin(request: Request) {
  const user = await getAuthUser(request)
  if (!user) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (user.role !== 'admin') return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { user }
}

const list = async (id: string) => (await loadServiceMessages(id)).map(m => ({ id: m.id, from: m.from, name: m.name, text: m.text, at: m.at }))

export async function GET(request: Request, ctx: Ctx) {
  try {
    const auth = await rejectNonAdmin(request)
    if (auth.response) return auth.response
    return NextResponse.json(await list((await ctx.params).id))
  } catch (error) {
    return actionError(error, 'GET /api/services/:id/client-notes', 'Failed to load the client notes')
  }
}

export async function POST(request: Request, ctx: Ctx) {
  try {
    const auth = await rejectNonAdmin(request)
    if (auth.response) return auth.response
    const { id } = await ctx.params
    await replyToClientNote(id, (await readJson(request)) ?? {}, auth.user, portalLinkBase(request))
    return NextResponse.json(await list(id))
  } catch (error) {
    return actionError(error, 'POST /api/services/:id/client-notes', 'Failed to send the reply')
  }
}
