import { button, esc, layout } from './emails'
import { formatTime, formatYmd } from './dates'

// ─── Emails about portal requests ──────────────────────────────────────────────
// Client-facing ones go through sendLoggedEmail (lib/portal/events.ts) so each
// is recorded in the request history; Joyful's go through notifyJoyful.

type Mail = { subject: string; html: string }

export type RequestSummary = {
  reference: string
  serviceType: string
  unit: string
  propertyName: string
  requestedDate: string // YYYY-MM-DD
}

function line(r: RequestSummary): string {
  return `<b>${esc(r.reference)}</b> · ${esc(r.serviceType)} · Unit ${esc(r.unit)} · requested for ${esc(formatYmd(r.requestedDate))}`
}

function when(date: string, time?: string | null): string {
  const t = formatTime(time)
  // Times are a target, not an appointment.
  return formatYmd(date, { weekday: 'long', month: 'long', day: 'numeric' }) + (t ? ` at around ${t}` : '')
}

// Shown when a confirmed date goes out before that day's calendar is published.
function timeLater(time: string | null | undefined): string {
  return formatTime(time) ? '' : '<p style="margin:0 0 14px;color:#6f6889;">The service time is shared the day before.</p>'
}

function hi(name: string): string {
  return `<p style="margin:0 0 14px;">Hi ${esc(name.split(/\s+/)[0] || name)},</p>`
}

function quote(text: string): string {
  return `<div style="margin:14px 0;padding:12px 16px;border-left:3px solid #5A49C0;background:#f6f4fd;border-radius:8px;white-space:pre-wrap;">${esc(text)}</div>`
}

// ─── To the client ─────────────────────────────────────────────────────────────

export function receivedEmail(args: { name: string; propertyName: string; requests: RequestSummary[]; link: string }): Mail {
  const many = args.requests.length > 1
  return {
    subject: many
      ? `We received your ${args.requests.length} unit turn requests — ${args.propertyName}`
      : `We received your request ${args.requests[0].reference} — ${args.propertyName}`,
    html: layout('Request received', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">Thanks — Joyful received ${many ? 'these requests' : 'your request'} for <b>${esc(args.propertyName)}</b>:</p>
      <ul style="margin:0 0 14px;padding-left:18px;">${args.requests.map(r => `<li style="margin-bottom:6px;">${line(r)}</li>`).join('')}</ul>
      <p style="margin:0 0 14px;"><b>The requested date is not confirmed yet.</b> We'll review availability and email you as soon as it's confirmed or if we need to propose another date.</p>
      ${button(args.link, many ? 'View your requests' : 'View request')}`),
  }
}

export function needsInfoEmail(args: { name: string; request: RequestSummary; question: string; link: string }): Mail {
  return {
    subject: `Joyful needs a bit more information — ${args.request.reference}`,
    html: layout('We need a bit more information', `
      ${hi(args.name)}
      <p style="margin:0 0 6px;">About ${line(args.request)} at <b>${esc(args.request.propertyName)}</b>:</p>
      ${quote(args.question)}
      <p style="margin:0 0 14px;">Reply from the Client Portal and we'll pick it right back up.</p>
      ${button(args.link, 'Reply in the portal')}`),
  }
}

export function dateProposedEmail(args: { name: string; request: RequestSummary; date: string; time: string; note: string | null; link: string }): Mail {
  return {
    subject: `New date proposed for ${args.request.reference}: ${formatYmd(args.date)}`,
    html: layout('A new date is proposed', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">We can't do ${esc(formatYmd(args.request.requestedDate))} for ${line(args.request)} at <b>${esc(args.request.propertyName)}</b>.</p>
      <p style="margin:0 0 14px;font-size:16px;">We can come <b>${esc(when(args.date, args.time))}</b>.</p>
      ${args.note ? quote(args.note) : ''}
      <p style="margin:0 0 14px;">Accept or decline the new date in the Client Portal. Nothing is scheduled until you accept.</p>
      ${button(args.link, 'Review the new date')}`),
  }
}

export function confirmedEmail(args: { name: string; request: RequestSummary; date: string; time: string; link: string }): Mail {
  return {
    subject: `Confirmed: ${args.request.serviceType}, unit ${args.request.unit} — ${formatYmd(args.date)}`,
    html: layout('Your service is confirmed', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">${esc(args.request.reference)} is confirmed:</p>
      <p style="margin:0 0 14px;font-size:16px;"><b>${esc(args.request.serviceType)}</b> · Unit ${esc(args.request.unit)} · ${esc(args.request.propertyName)}<br/>
      <b>${esc(when(args.date, args.time))}</b></p>
      ${timeLater(args.time)}
      <p style="margin:0 0 14px;">Need to change it? Open the request in the Client Portal and choose "Request reschedule" or "Request cancellation".</p>
      ${button(args.link, 'View in the portal')}`),
  }
}

export function declinedEmail(args: { name: string; request: RequestSummary; reason: string | null; link: string }): Mail {
  return {
    subject: `We can't take request ${args.request.reference}`,
    html: layout("We can't take this request", `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">We're sorry — we can't schedule ${line(args.request)} at <b>${esc(args.request.propertyName)}</b>.</p>
      ${args.reason ? quote(args.reason) : ''}
      <p style="margin:0 0 14px;">Questions? Call us at (919) 322-9092 or reply to this email.</p>
      ${button(args.link, 'View in the portal')}`),
  }
}

export function changeResolvedEmail(args: {
  name: string; reference: string; serviceType: string; unit: string; propertyName: string
  kind: 'reschedule' | 'cancel'; approved: boolean; date: string; time: string; note: string | null; link: string
}): Mail {
  const what = args.kind === 'cancel' ? 'cancellation' : 'reschedule'
  const subject = args.approved
    ? args.kind === 'cancel'
      ? `Cancelled: ${args.serviceType}, unit ${args.unit} (${args.reference})`
      : `Rescheduled: ${args.serviceType}, unit ${args.unit} — ${formatYmd(args.date)}`
    : `Your ${what} request for ${args.reference} wasn't approved`
  const body = args.approved
    ? args.kind === 'cancel'
      ? `<p style="margin:0 0 14px;">Your service is cancelled: <b>${esc(args.serviceType)}</b> · Unit ${esc(args.unit)} · ${esc(args.propertyName)}.</p>`
      : `<p style="margin:0 0 14px;">Your service has a new date: <b>${esc(args.serviceType)}</b> · Unit ${esc(args.unit)} · ${esc(args.propertyName)}<br/><b>${esc(when(args.date, args.time))}</b></p>${timeLater(args.time)}`
    : `<p style="margin:0 0 14px;">We couldn't approve the ${what} of <b>${esc(args.serviceType)}</b> · Unit ${esc(args.unit)}. It stays as scheduled: <b>${esc(when(args.date, args.time))}</b>.</p>`
  return {
    subject,
    html: layout(args.approved ? (args.kind === 'cancel' ? 'Service cancelled' : 'Service rescheduled') : 'Change not approved', `
      ${hi(args.name)}
      ${body}
      ${args.note ? quote(args.note) : ''}
      ${button(args.link, 'View in the portal')}`),
  }
}

// Joyful's answer to a note the client left on a confirmed service.
export function noteReplyEmail(args: {
  name: string; reference: string; serviceType: string; unit: string | null; propertyName: string; date: string; message: string; link: string
}): Mail {
  return {
    subject: `Joyful replied to your note — ${args.reference}${args.unit ? `, unit ${args.unit}` : ''}`,
    html: layout('Joyful replied to your note', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">About your service <b>${esc(args.serviceType)}</b>${args.unit ? ` · Unit ${esc(args.unit)}` : ''} · ${esc(args.propertyName)}, ${esc(when(args.date))}:</p>
      ${quote(args.message)}
      ${button(args.link, 'View in the portal')}`),
  }
}

// ─── To Joyful ─────────────────────────────────────────────────────────────────

function joyfulLayout(intro: string, rows: [string, string][], link: string, extra = ''): string {
  return `
    <p>${intro}</p>
    <ul>${rows.map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join('')}</ul>
    ${extra}
    <p><a href="${esc(link)}">Review in the CRM</a></p>`
}

export function joyfulNewRequestsEmail(args: {
  propertyName: string; requester: string; requests: (RequestSummary & { roomSize: string; priceMode: string })[]; link: string
}): Mail {
  const n = args.requests.length
  return {
    subject: `Client Portal: ${n === 1 ? 'new request ' + args.requests[0].reference : n + ' new unit turn requests'} — ${args.propertyName}`,
    html: joyfulLayout(
      `${esc(args.requester)} sent ${n === 1 ? 'a request' : n + ' linked requests'} from the Client Portal. Nothing is on the calendar until you approve.`,
      [['Property', args.propertyName], ['Requested by', args.requester]],
      args.link,
      `<ul>${args.requests.map(r => `<li>${line(r)} · ${esc(r.roomSize)}${r.priceMode === 'manual' ? ' · <b>needs a manual price</b>' : ''}</li>`).join('')}</ul>`,
    ),
  }
}

export function joyfulClientActionEmail(args: { title: string; request: RequestSummary; requester: string; detail?: string | null; link: string }): Mail {
  return {
    subject: `Client Portal: ${args.title} — ${args.request.reference}`,
    html: joyfulLayout(
      `${esc(args.requester)} — ${esc(args.title)}.`,
      [['Request', `${args.request.reference} · ${args.request.serviceType} · Unit ${args.request.unit}`], ['Property', args.request.propertyName]],
      args.link,
      args.detail ? quote(args.detail) : '',
    ),
  }
}

export function reminderEmail(args: { name: string; serviceType: string; unit: string | null; propertyName: string; when: string; timePending?: boolean; link: string }): Mail {
  return {
    subject: `Reminder: ${args.serviceType}${args.unit ? `, unit ${args.unit}` : ''} — tomorrow`,
    html: layout('See you tomorrow', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">A reminder that Joyful is scheduled for:</p>
      <p style="margin:0 0 14px;font-size:16px;"><b>${esc(args.serviceType)}</b>${args.unit ? ` · Unit ${esc(args.unit)}` : ''} · ${esc(args.propertyName)}<br/>
      <b>${esc(args.when)}</b></p>
      ${args.timePending ? '<p style="margin:0 0 14px;color:#6f6889;">You’ll see the service time in the Client Portal as soon as Joyful publishes tomorrow’s schedule.</p>' : ''}
      <p style="margin:0 0 14px;">Please make sure we can get into the unit. Need to change it? Call us at (919) 322-9092.</p>
      ${button(args.link, 'View in the portal')}`),
  }
}

// When a service of the property is marked completed (only where Joyful
// turned "Completed emails" on). Carries Joyful's note for the client, if any.
export function completedEmail(args: {
  name: string; serviceType: string; unit: string | null; propertyName: string; date: string
  note: string | null; photos: boolean; link: string
}): Mail {
  return {
    subject: `Completed: ${args.serviceType}${args.unit ? `, unit ${args.unit}` : ''} — ${args.propertyName}`,
    html: layout('Service completed', `
      ${hi(args.name)}
      <p style="margin:0 0 14px;">Joyful finished this service:</p>
      <p style="margin:0 0 14px;font-size:16px;"><b>${esc(args.serviceType)}</b>${args.unit ? ` · Unit ${esc(args.unit)}` : ''} · ${esc(args.propertyName)}<br/>
      <b>${esc(formatYmd(args.date, { weekday: 'long', month: 'long', day: 'numeric' }))}</b></p>
      ${args.note ? `<p style="margin:0 0 6px;font-weight:bold;">Note from Joyful</p>${quote(args.note)}` : ''}
      <p style="margin:0 0 14px;">${args.photos ? 'The before and after photos are in the Client Portal. ' : ''}Let us know how it went — you can rate the service there.</p>
      ${button(args.link, args.photos ? 'See photos and rate' : 'View and rate')}`),
  }
}
