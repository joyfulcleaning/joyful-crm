export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { voucherData, generateVoucherPDF, voucherFileName, sendPayrollVoucher } from '@/lib/payroll-voucher'

// Download the pay voucher of one payment (admin only).
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { id } = await params
    const v = await voucherData(id)
    if (!v) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const pdf = await generateVoucherPDF(v)
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type':        'application/pdf',
        'Content-Disposition': `inline; filename="${voucherFileName(v)}"`,
        'Cache-Control':       'no-store',
      },
    })
  } catch (error) {
    console.error('GET /api/payroll/[id]/voucher:', error)
    return NextResponse.json({ error: 'Failed to generate voucher' }, { status: 500 })
  }
}

// Email it again. Sends even when the person has vouchers switched off: the
// admin asked for this one.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authUser = await getAuthUser(request)
  if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const result = await sendPayrollVoucher(id, { force: true })
  if (result.sent) return NextResponse.json(result)
  const status = result.reason === 'not_found' ? 404 : result.reason === 'failed' ? 502 : 422
  return NextResponse.json(result, { status })
}
