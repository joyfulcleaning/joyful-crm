import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'

export const dynamic = 'force-dynamic'

// Portal root (the website's "Client Portal" link): signed in → Home,
// otherwise → sign in.
export default async function PortalRoot() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  redirect(`${base}${user ? '/home' : '/login'}`)
}
