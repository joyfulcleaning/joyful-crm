import type { Metadata } from 'next'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { hashToken, isStillValid, isTokenShaped } from '@/lib/portal/credentials'
import { getPortalBase } from '@/lib/portal/base'
import AuthLayout from '@/components/portal/AuthLayout'
import SetPasswordForm from '@/components/portal/SetPasswordForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Reset password' }

type Props = { params: Promise<{ token: string }> }

export default async function ResetPasswordPage({ params }: Props) {
  const { token } = await params
  const base = await getPortalBase()
  const user = isTokenShaped(token)
    ? await prisma.portalUser.findUnique({
        where: { resetTokenHash: hashToken(token) },
        select: { email: true, status: true, resetExpiresAt: true },
      })
    : null
  const valid = !!user && user.status === 'active' && isStillValid(user.resetExpiresAt)

  return (
    <AuthLayout>
      <span className="ey">Client Portal</span>
      {valid ? (
        <>
          <h2 className="fd">Choose a new password</h2>
          <p>For <b>{user!.email}</b>. Other devices signed in to this account will be signed out.</p>
          <SetPasswordForm token={token} mode="reset" />
        </>
      ) : (
        <>
          <h2 className="fd">Link expired</h2>
          <p>This reset link has expired or was already used. Reset links last 1 hour — request a new one from the sign-in page.</p>
          <Link className="btn btn-g" href={`${base}/login`} style={{ marginTop: 8 }}>Go to sign in</Link>
        </>
      )}
    </AuthLayout>
  )
}
