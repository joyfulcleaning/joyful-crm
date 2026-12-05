export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/mobile-auth'
import { tipFund } from '@/lib/payroll-tips'

const YMD = /^\d{4}-\d{2}-\d{2}$/

// The tip fund for a pay period: what came in that week, what is still
// pending from earlier ones, and how much there is to hand over.
export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const from = searchParams.get('from') ?? ''
    const to   = searchParams.get('to') ?? ''
    if (!YMD.test(from) || !YMD.test(to) || from > to) {
      return NextResponse.json({ error: 'from and to dates required' }, { status: 400 })
    }

    return NextResponse.json(await tipFund(from, to))
  } catch (error) {
    console.error('GET /api/payroll/tips:', error)
    return NextResponse.json({ error: 'Failed to load tips' }, { status: 500 })
  }
}
