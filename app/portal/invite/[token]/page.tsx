import type { Metadata } from 'next'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { hashToken, isStillValid, isTokenShaped } from '@/lib/portal/credentials'
import { getPortalBase } from '@/lib/portal/base'
import AuthLayout from '@/components/portal/AuthLayout'
import SetPasswordForm from '@/components/portal/SetPasswordForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Accept invitation' }

type Props = { params: Promise<{ token: string }> }

// Landing page of the invitation email. Shows who the account is for and
// lets them create a password. The token itself is the credential.
export default async function AcceptInvitePage({ params }: Props) {
  const { token } = await params
  const base = await getPortalBase()
  const user = isTokenShaped(token)
    ? await prisma.portalUser.findUnique({
        where: { inviteTokenHash: hashToken(token) },
        select: { name: true, email: true, status: true, inviteExpiresAt: true },
      })
    : null
  const valid = !!user && user.status !== 'disabled' && isStillValid(user.inviteExpiresAt)

  return (
    <AuthLayout>
      <span className="ey">Client Portal</span>
      {valid ? (
        <>
          <h2 className="fd">Welcome, {user!.name.split(' ')[0]}</h2>
          <p>Create a password for <b>{user!.email}</b>. You’ll use this email and password to sign in.</p>
          <SetPasswordForm token={token} mode="invite" />
        </>
      ) : (
        <>
          <h2 className="fd">Link expired</h2>
          <p>This invitation link has expired or was already used. Invitations last 72 hours — ask Joyful to send you a new one.</p>
          <Link className="btn btn-g" href={`${base}/login`} style={{ marginTop: 8 }}>Go to sign in</Link>
        </>
      )}
    </AuthLayout>
  )
}
