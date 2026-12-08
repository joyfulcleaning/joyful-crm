export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { requirePortalUser } from '@/lib/portal/auth'
import { loadPortalInvoices } from '@/lib/portal/invoices'

// Invoices of the user's properties (never drafts).
export async function GET(request: Request) {
  try {
    const guard = await requirePortalUser(request)
    if (guard.response) return guard.response
    return NextResponse.json(await loadPortalInvoices(guard.user))
  } catch (error) {
    console.error('[GET /api/portal/invoices]', error)
    return NextResponse.json({ error: 'Could not load your invoices.' }, { status: 500 })
  }
}
