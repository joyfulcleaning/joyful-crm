import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendPlainEmail } from '@/lib/email'
import { pendingRequestCount, sendPushToRoles, REQUEST_SOUND, REQUEST_THREAD } from '@/lib/push'

// ─── Portal request history, emails and Joyful alerts ─────────────────────────

type Db = Prisma.TransactionClient | typeof prisma

export type EventActor =
  | { actor: 'client'; actorName: string; portalUserId: string | null }
  | { actor: 'joyful'; actorName: string; staffUserId: string }
  | { actor: 'system'; actorName: string }

export function clientActor(user: { id: string; name: string }): EventActor {
  return { actor: 'client', actorName: user.name, portalUserId: user.id }
}

export function staffActor(user: { id: string; name: string }): EventActor {
  return { actor: 'joyful', actorName: user.name, staffUserId: user.id }
}

export async function recordEvent(
  db: Db,
  args: {
    requestId?: string | null
    changeRequestId?: string | null
    who: EventActor
    kind: string
    message?: string | null
    data?: Prisma.InputJsonValue
    internal?: boolean
  },
) {
  const { who } = args
  return db.portalEvent.create({
    data: {
      requestId: args.requestId ?? null,
      changeRequestId: args.changeRequestId ?? null,
      actor: who.actor,
      actorName: who.actorName,
      portalUserId: who.actor === 'client' ? who.portalUserId : null,
      staffUserId: who.actor === 'joyful' ? who.staffUserId : null,
      kind: args.kind,
      message: args.message ?? null,
      internal: args.internal ?? false,
      data: args.data,
    },
  })
}

// PORTAL_EMAIL_MODE=log records every client email in the history without
// sending it, and keeps Joyful's own alerts quiet (for test environments).
// Anything else sends.
function emailsDisabled(): boolean {
  return (process.env.PORTAL_EMAIL_MODE || '').trim().toLowerCase() === 'log'
}

export type EmailOutcome = 'sent' | 'failed' | 'skipped'

// Sends one client email and records it in the request's history whatever
// happens. A failed send keeps subject + body so it can be retried from the
// CRM. Never throws.
export async function sendLoggedEmail(args: {
  requestId?: string | null
  changeRequestId?: string | null
  to: string | null | undefined
  // The portal user's "email me" preference; false → recorded as skipped.
  wantsEmail?: boolean
  subject: string
  html: string
  template: string
}): Promise<EmailOutcome> {
  const to = args.to?.trim()
  let status: EmailOutcome
  let error: string | null = null
  if (!to || args.wantsEmail === false || emailsDisabled()) {
    status = 'skipped'
  } else {
    try {
      await sendPlainEmail(to, args.subject, args.html)
      status = 'sent'
    } catch (err) {
      status = 'failed'
      error = err instanceof Error ? err.message.slice(0, 300) : 'Unknown error'
      console.error(`[portal] email "${args.template}" to ${to} failed:`, err)
    }
  }
  try {
    await prisma.portalEvent.create({
      data: {
        requestId: args.requestId ?? null,
        changeRequestId: args.changeRequestId ?? null,
        actor: 'system',
        actorName: 'Joyful',
        kind: 'email',
        internal: true,
        emailTo: to || null,
        emailStatus: status,
        data: {
          template: args.template,
          subject: args.subject,
          ...(status === 'failed' ? { html: args.html, error } : {}),
          ...(status === 'skipped' ? { reason: !to ? 'no address' : args.wantsEmail === false ? 'notifications off' : 'PORTAL_EMAIL_MODE=log' } : {}),
        },
      },
    })
  } catch (err) {
    console.error('[portal] could not record email event:', err)
  }
  return status
}

// Re-sends every failed email recorded for these requests / change requests.
// Returns how many went out this time.
export async function retryFailedEmails(where: { requestIds?: string[]; changeRequestIds?: string[] }): Promise<{ retried: number; sent: number }> {
  const or: Prisma.PortalEventWhereInput[] = []
  if (where.requestIds?.length) or.push({ requestId: { in: where.requestIds } })
  if (where.changeRequestIds?.length) or.push({ changeRequestId: { in: where.changeRequestIds } })
  if (or.length === 0) return { retried: 0, sent: 0 }
  const failed = await prisma.portalEvent.findMany({ where: { kind: 'email', emailStatus: 'failed', OR: or } })
  let sent = 0
  for (const ev of failed) {
    const data = (ev.data ?? {}) as Record<string, unknown>
    if (!ev.emailTo || typeof data.subject !== 'string' || typeof data.html !== 'string') continue
    try {
      await sendPlainEmail(ev.emailTo, data.subject, data.html)
      sent++
      // The retry succeeded: drop the stored body and mark the entry sent.
      await prisma.portalEvent.update({
        where: { id: ev.id },
        data: { emailStatus: 'sent', data: { template: data.template as string, subject: data.subject, retriedAt: new Date().toISOString() } },
      })
    } catch (err) {
      console.error(`[portal] retry of email ${ev.id} failed:`, err)
      await prisma.portalEvent.update({
        where: { id: ev.id },
        data: { data: { ...data, error: err instanceof Error ? err.message.slice(0, 300) : 'Unknown error', lastRetryAt: new Date().toISOString() } as Prisma.InputJsonValue },
      }).catch(() => {})
    }
  }
  return { retried: failed.length, sent }
}

// Where Joyful's own alerts link to.
export function crmBase(): string {
  return (process.env.NEXTAUTH_URL?.trim() || 'https://joyful-crm.vercel.app').replace(/\/+$/, '')
}

// Tells Joyful (admins) something happened on the portal: email to the
// company's Primary Email (Settings → Business) and a push to admins, under
// the same "Requests" toggles the phone assistant's queue uses. Never throws.
// `view` tells the mobile app which part of its Portal tab to open on tap:
// a request (with requestId), a change to a CRM-scheduled service, or ratings.
export async function notifyJoyful(opts: {
  subject: string; html: string; pushTitle: string; pushBody: string
  requestId?: string; view?: 'requests' | 'changes' | 'ratings'
  // Replaces where the push opens, e.g. a service instead of the Portal tab.
  pushData?: Record<string, unknown>
}) {
  if (emailsDisabled()) {
    console.info(`[portal] Joyful alert not sent (PORTAL_EMAIL_MODE=log): ${opts.subject}`)
    return
  }
  try {
    const [emailSetting, toggle] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'biz.email' } }),
      prisma.setting.findUnique({ where: { key: 'notif.aiRequest' } }),
    ])
    const to = emailSetting?.value
    if (to && toggle?.value !== 'false') await sendPlainEmail(to, opts.subject, opts.html)
  } catch (err) {
    console.error('[portal] admin email failed:', err)
  }
  try {
    // The app-icon badge: a count that fails must not cost the push itself.
    const badge = await pendingRequestCount().catch(() => undefined)
    await sendPushToRoles(
      'aiRequest', opts.pushTitle, opts.pushBody,
      opts.pushData ?? { type: 'portalRequest', requestId: opts.requestId ?? null, view: opts.view ?? 'requests' },
      { sound: REQUEST_SOUND, threadId: REQUEST_THREAD, badge },
    )
  } catch (err) {
    console.error('[portal] admin push failed:', err)
  }
}
