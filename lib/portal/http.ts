import { NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/rate-limit'
import { clientIp } from './session'
import { PortalActionError } from './errors'

// Small helpers shared by the /api/portal/* route handlers.

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function badRequest(error: string): NextResponse {
  return NextResponse.json({ error }, { status: 400 })
}

export function tooManyAttempts(): NextResponse {
  return NextResponse.json({ error: 'Too many attempts. Please wait 15 minutes and try again.' }, { status: 429 })
}

// Rate limit by both the account being targeted and the caller's IP. Returns
// false once either limit is exceeded.
export function withinPortalLimits(request: Request, action: string, email: string | null, perEmail: number, perIp: number): boolean {
  const ip = clientIp(request) ?? 'unknown'
  const ipOk = checkRateLimit(`portal-${action}-ip:${ip}`, perIp)
  const emailOk = email ? checkRateLimit(`portal-${action}:${email}`, perEmail) : true
  return ipOk && emailOk
}

// Turns a PortalActionError (./errors) into its JSON response;
// anything else is logged and becomes a 500 with `fallback` as the message.
export function actionError(err: unknown, where: string, fallback: string): NextResponse {
  if (err instanceof PortalActionError) {
    return NextResponse.json({ error: err.message }, { status: err.status })
  }
  console.error(`[${where}]`, err)
  return NextResponse.json({ error: fallback }, { status: 500 })
}
