export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { generateInvoicePDF } from '@/lib/invoice-pdf'
import { loadInvoicePdfData } from '@/lib/invoice-pdf-data'
import { verifyInvoiceShareToken } from '@/lib/invoice-share'

// Public: the invoice PDF a client opens from a text or a shared link. The
// signed token is the only key (lib/invoice-share.ts) — no login.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params
    const id = verifyInvoiceShareToken(decodeURIComponent(token))
    if (!id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const loaded = await loadInvoicePdfData(id)
    if (!loaded) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const pdf = await generateInvoicePDF(loaded.data)
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `inline; filename="Invoice-${loaded.invoiceNumber}.pdf"`,
        'Cache-Control':       'private, no-store',
        'X-Robots-Tag':        'noindex',
      },
    })
  } catch (error) {
    console.error('GET /i/[token] error:', error)
    return NextResponse.json({ error: 'Failed to load invoice' }, { status: 500 })
  }
}
