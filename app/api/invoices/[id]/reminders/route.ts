export const dynamic = 'force-dynamic'
export const maxDuration = 60
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { invoiceReminderOverview, sendManualReminder, setInvoicePaused } from '@/lib/payment-reminders'

// Payment reminders of one invoice: what was sent and when the next goes out
// (GET), "Send reminder now" (POST), and stopping or resuming the automatic
// ones for this invoice only (PATCH { paused }). Admin only.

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
    const overview = await invoiceReminderOverview(id)
    if (!overview) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    return NextResponse.json(overview)
  } catch (error) {
    console.error('[GET /api/invoices/:id/reminders]', error)
    return NextResponse.json({ error: 'Could not load reminders.' }, { status: 500 })
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await context.params
    const sent = await sendManualReminder(id, a.authUser.id)
    if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: sent.status })
    logAudit(a.authUser, 'create', 'invoice_reminder', id, { to: sent.to, kind: 'manual' })
    return NextResponse.json(await invoiceReminderOverview(id))
  } catch (error) {
    console.error('[POST /api/invoices/:id/reminders]', error)
    return NextResponse.json({ error: 'Could not send the reminder.' }, { status: 500 })
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const a = await admin(request)
    if (a.response) return a.response
    const { id } = await context.params
    const body = await request.json().catch(() => null)
    if (typeof body?.paused !== 'boolean') return NextResponse.json({ error: 'paused must be true or false' }, { status: 400 })
    const overview = await setInvoicePaused(id, body.paused)
    if (!overview) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    logAudit(a.authUser, 'update', 'invoice', id, { paymentRemindersOff: body.paused })
    return NextResponse.json(overview)
  } catch (error) {
    console.error('[PATCH /api/invoices/:id/reminders]', error)
    return NextResponse.json({ error: 'Could not update reminders.' }, { status: 500 })
  }
}
