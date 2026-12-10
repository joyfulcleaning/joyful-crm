export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { clientReminderOverview, previewForClient, scheduleFor } from '@/lib/payment-reminders'
import { normalizeDays, normalizeRepeat } from '@/lib/payment-reminders-core'

// A client's payment reminder emails: the settings, what the next runs would
// send, and what was sent. Admin only. ?preview=1 returns the email itself.

async function admin(request: Request) {
  const authUser = await getAuthUser(request)
  if (!authUser) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (authUser.role !== 'admin') return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { authUser }
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await context.params
    const url = new URL(request.url)

    if (url.searchParams.get('preview') === '1') {
      const mail = await previewForClient(id)
      if (!mail) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
      const banner = `<div style="font-family:Arial,sans-serif;background:#111827;color:#e5e7eb;padding:10px 16px;font-size:12px">Preview — Subject: <strong>${mail.subject.replace(/</g, '&lt;')}</strong> · the invoice PDFs go attached.</div>`
      return new Response(mail.html.replace(/<body([^>]*)>/, `<body$1>${banner}`), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    }

    // ?days=0,7&repeat=14 — what that schedule would do, before saving it.
    if (url.searchParams.has('days')) {
      const days = normalizeDays((url.searchParams.get('days') || '').split(',').filter(Boolean))
      const repeat = normalizeRepeat(url.searchParams.get('repeat'))
      return NextResponse.json({ invoices: await scheduleFor(id, days, repeat) })
    }

    const overview = await clientReminderOverview(id)
    if (!overview) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    return NextResponse.json(overview)
  } catch (error) {
    console.error('[GET /api/clients/:id/payment-reminders]', error)
    return NextResponse.json({ error: 'Could not load payment reminders.' }, { status: 500 })
  }
}

// { enabled?: boolean, days?: number[], repeat?: number | null }
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await context.params
    const body = await request.json().catch(() => null)

    const data: { paymentReminders?: boolean; paymentReminderDays?: number[]; paymentReminderRepeat?: number | null } = {}
    if (typeof body?.enabled === 'boolean') data.paymentReminders = body.enabled
    if (body?.days !== undefined) {
      if (!Array.isArray(body.days)) return NextResponse.json({ error: 'days must be a list' }, { status: 400 })
      data.paymentReminderDays = normalizeDays(body.days)
    }
    if (body?.repeat !== undefined) data.paymentReminderRepeat = normalizeRepeat(body.repeat)
    if (Object.keys(data).length === 0) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })

    const current = await prisma.client.findUnique({
      where: { id }, select: { name: true, paymentReminders: true, paymentReminderDays: true, paymentReminderRepeat: true },
    })
    if (!current) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    const days = data.paymentReminderDays ?? current.paymentReminderDays
    const repeat = data.paymentReminderRepeat !== undefined ? data.paymentReminderRepeat : current.paymentReminderRepeat
    const enabled = data.paymentReminders ?? current.paymentReminders
    if (enabled && days.length === 0 && !repeat) {
      return NextResponse.json({ error: 'Pick at least one day to send reminders on.' }, { status: 400 })
    }

    await prisma.client.update({ where: { id }, data })
    logAudit(a.authUser, 'update', 'client', id, { name: current.name, paymentReminders: enabled, paymentReminderDays: days, paymentReminderRepeat: repeat })
    return NextResponse.json(await clientReminderOverview(id))
  } catch (error) {
    console.error('[PATCH /api/clients/:id/payment-reminders]', error)
    return NextResponse.json({ error: 'Could not save payment reminders.' }, { status: 500 })
  }
}
