import { sendPlainEmail } from '@/lib/email'
import { isPortalHost, PORTAL_PREFIX } from './host'

// ─── Client Portal emails (invitation, password reset) ─────────────────────────
// Sent through the same Gmail transport as the rest of the CRM (lib/email.ts).

// Where links in portal emails point. PORTAL_PUBLIC_URL (set in Production
// once the subdomain is live, e.g. https://portal.joyfulcleaningservicesnc.com)
// wins; otherwise the link goes back to whichever host the request came from —
// so an invite sent from a Preview deployment opens on that same Preview.
export function portalLinkBase(request: Request): string {
  const configured = process.env.PORTAL_PUBLIC_URL?.trim().replace(/\/+$/, '')
  if (configured) return configured
  const url = new URL(request.url)
  return url.origin + (isPortalHost(url.host) ? '' : PORTAL_PREFIX)
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function layout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"/></head>
<body style="margin:0;padding:0;background:#f6f4fd;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(63,49,134,0.10);">
    <div style="background:#3F3186;padding:26px 32px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#ddd7f6;">Client Portal</div>
      <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">${esc(title)}</div>
    </div>
    <div style="padding:30px 32px;font-size:14px;line-height:1.7;color:#241a45;">
      ${bodyHtml}
      <p style="margin:26px 0 0;color:#5d5676;">
        Joyful Cleaning Services Corp<br/>
        <span style="color:#6f6889">(919) 322-9092 · joyfulcleaningservicescorp@gmail.com</span>
      </p>
    </div>
    <div style="background:#f6f4fd;padding:14px 32px;text-align:center;font-size:11px;color:#6f6889;">
      If you didn't expect this email, you can ignore it.
    </div>
  </div>
</body>
</html>`
}

function button(href: string, label: string): string {
  return `<p style="margin:24px 0;"><a href="${esc(href)}" style="display:inline-block;background:#5A49C0;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:999px;">${esc(label)}</a></p>
      <p style="font-size:12px;color:#6f6889;margin:0;">Or paste this link into your browser:<br/><span style="word-break:break-all;">${esc(href)}</span></p>`
}

export async function sendPortalInviteEmail(args: { to: string; name: string; link: string; properties: string[] }) {
  const props = args.properties.length
    ? `<p style="margin:0 0 8px;">You'll have access to: <b>${args.properties.map(esc).join(', ')}</b>.</p>`
    : ''
  const html = layout('You’re invited to the Joyful Client Portal', `
      <p style="margin:0 0 14px;">Hi ${esc(args.name)},</p>
      <p style="margin:0 0 14px;">Joyful Cleaning Services set up a Client Portal account for you. In the portal you can follow your properties’ services and send unit turn requests.</p>
      ${props}
      ${button(args.link, 'Create your password')}
      <p style="margin:18px 0 0;">This link expires in 72 hours. If it expires, ask Joyful to send a new one.</p>`)
  await sendPlainEmail(args.to, 'Your Joyful Client Portal invitation', html)
}

export async function sendPortalResetEmail(args: { to: string; name: string; link: string }) {
  const html = layout('Reset your password', `
      <p style="margin:0 0 14px;">Hi ${esc(args.name)},</p>
      <p style="margin:0 0 14px;">We received a request to reset the password of your Joyful Client Portal account.</p>
      ${button(args.link, 'Choose a new password')}
      <p style="margin:18px 0 0;">This link expires in 1 hour. If you didn't ask for it, nothing changes — your current password still works.</p>`)
  await sendPlainEmail(args.to, 'Reset your Joyful Client Portal password', html)
}
