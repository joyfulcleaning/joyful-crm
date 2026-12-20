export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { invoiceShareLink, invoiceShareMessage } from '@/lib/invoice-share'
import { DECLINED_ON_WEBSITE_ERROR, declinedOnWebsite } from '@/lib/sms-consent'

// POST /api/invoices/[id]/share  { channel: 'sms' | 'share' }
// Nothing is sent from here: the office texts from its own phone (like the
// estimates), so this returns the message — with a no-login link to the PDF —
// for the app to drop into Messages or the share sheet.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(req)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (authUser.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await params
    const body = await req.json().catch(() => ({}))
    const channel = body?.channel === 'sms' ? 'sms' : 'share'

    const inv = await prisma.invoice.findUnique({
      where: { id },
      select: {
        id: true, invoiceNumber: true, total: true, balanceDue: true, status: true,
        paymentLinkStripe: true, paymentLinkSquare: true, paymentLinkVisible: true,
        client: { select: { name: true, phone: true, email: true } },
      },
    })
    if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const phone = inv.client?.phone?.trim() || null
    if (channel === 'sms') {
      if (!phone) return NextResponse.json({ error: 'This client has no phone number on file.', code: 'no_phone' }, { status: 400 })
      // Said no to texts on the website's quote form.
      if (await declinedOnWebsite(phone)) {
        return NextResponse.json({ error: DECLINED_ON_WEBSITE_ERROR, code: 'no_consent' }, { status: 409 })
      }
    }

    const link = invoiceShareLink(inv.id, req)
    const payLink = inv.status !== 'paid' && inv.paymentLinkVisible
      ? (inv.paymentLinkStripe || inv.paymentLinkSquare || null)
      : null

    return NextResponse.json({
      message: invoiceShareMessage({
        clientName:    inv.client?.name || '',
        invoiceNumber: inv.invoiceNumber,
        total:         Number(inv.total),
        balanceDue:    Number(inv.balanceDue),
        link,
        payLink,
      }),
      link,
      phone,
    })
  } catch (error) {
    console.error('POST /api/invoices/[id]/share error:', error)
    return NextResponse.json({ error: 'Failed to prepare the message' }, { status: 500 })
  }
}
