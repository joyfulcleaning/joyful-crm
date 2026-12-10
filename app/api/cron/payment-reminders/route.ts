export const dynamic = 'force-dynamic'
// One PDF per invoice reminded; leave room for a busy morning.
export const maxDuration = 300
import { NextResponse } from 'next/server'
import { rejectUnauthorizedCron } from '@/lib/cron-auth'
import { runPaymentReminders } from '@/lib/payment-reminders'

// Daily payment reminder emails to clients who have them turned on in their
// profile (lib/payment-reminders.ts). Runs after mark-overdue-invoices.
// ?dryRun=1 reports what would be sent without sending or recording anything.
// Vercel Cron calls GET — protected by CRON_SECRET in production.
export async function GET(request: Request) {
  const rejected = rejectUnauthorizedCron(request, 'payment-reminders')
  if (rejected) return rejected
  try {
    const dryRun = new URL(request.url).searchParams.get('dryRun') === '1'
    const result = await runPaymentReminders({ dryRun })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    console.error('Cron payment-reminders:', error)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
