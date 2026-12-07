import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import AuthLayout from '@/components/portal/AuthLayout'
import LoginForm from '@/components/portal/LoginForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Sign in' }

export default async function PortalLoginPage() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (user) redirect(`${base}/home`)
  return (
    <AuthLayout>
      <LoginForm />
    </AuthLayout>
  )
}
