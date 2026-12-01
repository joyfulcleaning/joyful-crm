export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthUser } from '@/lib/mobile-auth'
import { logAudit } from '@/lib/audit'
import { parseDay, summarizeLoan } from '@/lib/loans'

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const loans = await prisma.loan.findMany({
      include: { payments: true },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    })
    return NextResponse.json(loans.map(summarizeLoan))
  } catch (error) {
    console.error('GET /api/loans:', error)
    return NextResponse.json({ error: 'Failed to load loans' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const authUser = await getAuthUser(request)
    if (!authUser || authUser.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()
    const name = String(body.name ?? '').trim()
    const openingBalance = parseFloat(body.openingBalance)
    const openingDate = parseDay(body.openingDate)
    if (!name || !Number.isFinite(openingBalance) || openingBalance < 0 || !openingDate) {
      return NextResponse.json({ error: 'Name, opening balance and date are required' }, { status: 400 })
    }
    const rate = parseFloat(body.interestRate)
    const monthly = parseFloat(body.monthlyPayment)

    const loan = await prisma.loan.create({
      data: {
        name,
        lender: String(body.lender ?? '').trim() || null,
        openingBalance,
        openingDate,
        interestRate: Number.isFinite(rate) && rate >= 0 ? rate : null,
        monthlyPayment: Number.isFinite(monthly) && monthly > 0 ? monthly : null,
        notes: String(body.notes ?? '').trim() || null,
      },
      include: { payments: true },
    })

    logAudit(authUser, 'create', 'loan', loan.id, { name: loan.name, openingBalance })
    return NextResponse.json(summarizeLoan(loan))
  } catch (error) {
    console.error('POST /api/loans:', error)
    return NextResponse.json({ error: 'Failed to create loan' }, { status: 500 })
  }
}
