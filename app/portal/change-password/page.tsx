import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import AuthLayout from '@/components/portal/AuthLayout'
import ForcedPasswordForm from '@/components/portal/ForcedPasswordForm'
import { firstName } from '@/lib/portal/format'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Choose your password' }

// Where users land while they still have the temporary password Joyful set.
export default async function ChangePasswordPage() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  if (!user.mustChangePassword) redirect(`${base}/home`)

  return (
    <AuthLayout>
      <span className="ey">Client Portal</span>
      <h2 className="fd">Welcome, {firstName(user.name)}</h2>
      <p>Before you continue, replace the temporary password Joyful gave you with one only you know.</p>
      <ForcedPasswordForm />
    </AuthLayout>
  )
}
