import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { getPortalUserFromCookies, portalClientIds, primaryClientId } from '@/lib/portal/auth'
import { CLIENT_TURN_STATUSES } from '@/lib/portal/request-status'
import { getPortalBase } from '@/lib/portal/base'
import PortalShell from '@/components/portal/PortalShell'

export const dynamic = 'force-dynamic'

// Everything behind sign-in. Each page below still loads its own data through
// the session — this layout only gates and frames.
export default async function PortalAppLayout({ children }: { children: React.ReactNode }) {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  if (user.mustChangePassword) redirect(`${base}/change-password`)

  const primaryId = primaryClientId(user)
  const primary = primaryId
    ? await prisma.client.findUnique({ where: { id: primaryId }, select: { name: true } })
    : null
  const others = user.clients.length - 1
  const companyLabel = primary
    ? primary.name + (others > 0 ? ` +${others}` : '')
    : 'No properties yet'

  // Badge on Requests. Never allowed to take the whole portal down.
  const needsReply = await prisma.portalRequest
    .count({ where: { clientId: { in: portalClientIds(user) }, status: { in: CLIENT_TURN_STATUSES } } })
    .catch(() => 0)

  return (
    <PortalShell userName={user.name} companyLabel={companyLabel} needsReply={needsReply}>
      {children}
    </PortalShell>
  )
}
