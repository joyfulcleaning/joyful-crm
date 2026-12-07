export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashToken, newToken, normalizeEmail, RESET_TTL_MS } from '@/lib/portal/credentials'
import { portalLinkBase, sendPortalResetEmail } from '@/lib/portal/emails'
import { badRequest, readJson, tooManyAttempts, withinPortalLimits } from '@/lib/portal/http'

// Always answers the same way, whether or not the email has an account.
export async function POST(request: Request) {
  try {
    const body = await readJson(request)
    const email = normalizeEmail(body?.email)
    if (!email || email.length > 200 || !email.includes('@')) return badRequest('Enter the email you sign in with.')
    if (!withinPortalLimits(request, 'forgot', email, 5, 20)) return tooManyAttempts()

    const user = await prisma.portalUser.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, status: true },
    })
    if (user && user.status === 'active') {
      const token = newToken()
      await prisma.portalUser.update({
        where: { id: user.id },
        data: { resetTokenHash: hashToken(token), resetExpiresAt: new Date(Date.now() + RESET_TTL_MS) },
      })
      try {
        await sendPortalResetEmail({ to: user.email, name: user.name, link: `${portalLinkBase(request)}/reset/${token}` })
      } catch (err) {
        console.error('[portal] reset email failed for', user.id, err)
      }
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[POST /api/portal/auth/forgot]', error)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
