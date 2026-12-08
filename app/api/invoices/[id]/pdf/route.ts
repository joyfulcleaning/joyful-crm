export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { generateInvoicePDF } from '@/lib/invoice-pdf'
import { loadInvoicePdfData } from '@/lib/invoice-pdf-data'
import { getAuthUser } from '@/lib/mobile-auth'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(_req)
    if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await params
    // Shared with the Client Portal's PDF route (lib/invoice-pdf-data.ts).
    const loaded = await loadInvoicePdfData(id)
    if (!loaded) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const { data, invoiceNumber } = loaded

    const pdf = await generateInvoicePDF(data)

    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `inline; filename="Invoice-${invoiceNumber}.pdf"`,
      },
    })
  } catch (error) {
    console.error('GET /api/invoices/[id]/pdf error:', error)
    return NextResponse.json({ error: 'Failed to generate PDF' }, { status: 500 })
  }
}
