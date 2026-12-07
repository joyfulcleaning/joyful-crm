import { notFound } from 'next/navigation'

// Any unknown /portal/* path — including staff paths rewritten here on the
// portal subdomain, like /dashboard → /portal/dashboard — gets the portal 404.
export default function PortalMissing() {
  notFound()
}
