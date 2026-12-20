import { createHmac, timingSafeEqual } from 'node:crypto'
import { baseUrl } from './oauth'
import { firstName } from './estimate-flow'

// A link the client can open without logging in to see an invoice's PDF, for
// texting or sharing it. Signed instead of stored: the token is the invoice id
// plus an HMAC of it, so no column is needed and nobody can forge one for
// another invoice. Deleting the invoice kills the link (the PDF route 404s).

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET
  if (!s) throw new Error('NEXTAUTH_SECRET is required to sign invoice links')
  return s
}

function sign(id: string): string {
  return createHmac('sha256', secret()).update(`invoice-share:${id}`).digest('base64url').slice(0, 32)
}

export function invoiceShareToken(id: string): string {
  return `${id}.${sign(id)}`
}

/** The invoice id the token was issued for, or null if it was not signed by us. */
export function verifyInvoiceShareToken(token: string): string | null {
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null
  const id = token.slice(0, dot)
  const given = Buffer.from(token.slice(dot + 1))
  const expected = Buffer.from(sign(id))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return id
}

export function invoiceShareLink(id: string, request?: Request): string {
  return `${baseUrl(request)}/i/${invoiceShareToken(id)}`
}

const money = (n: number) => `$${Number(n).toFixed(2)}`

/** The message that goes out by text or the share sheet. */
export function invoiceShareMessage(v: {
  clientName: string
  invoiceNumber: string
  total: number
  balanceDue: number
  link: string
  payLink?: string | null
}): string {
  const owed = v.balanceDue > 0 && v.balanceDue < v.total ? ` (balance due ${money(v.balanceDue)})` : ''
  return [
    `Hi ${firstName(v.clientName)}, here is your invoice ${v.invoiceNumber} from Joyful Cleaning Services for ${money(v.total)}${owed}.`,
    `View it here: ${v.link}`,
    ...(v.payLink ? [`Pay online: ${v.payLink}`] : []),
    'Thank you!',
  ].join('\n')
}
