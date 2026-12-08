export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { canSeeInvoice } from '@/lib/portal/invoices'
import { loadInvoicePdfData } from '@/lib/invoice-pdf-data'
import { generateInvoicePDF } from '@/lib/invoice-pdf'

// The same PDF the CRM produces — only for invoices of the user's properties,
// never drafts. Anything else, existing or not, gets the same 403.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    const { id } = await context.params
    const loaded = await loadInvoicePdfData(id)
    if (!loaded || !canSeeInvoice(guard.user, loaded)) {
      return NextResponse.json({ error: 'You do not have access to this invoice.' }, { status: 403 })
    }
    const pdf = await generateInvoicePDF(loaded.data)
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Invoice-${loaded.invoiceNumber}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    console.error('[GET /api/portal/invoices/:id/pdf]', error)
    return NextResponse.json({ error: 'Could not create the PDF.' }, { status: 500 })
  }
}
