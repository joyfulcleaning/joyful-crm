import { headers } from 'next/headers'
import { portalBase } from './host'

// Base path for portal links in Server Components: '' on the portal
// subdomain, '/portal' on the CRM domain and Vercel Preview URLs.
export async function getPortalBase(): Promise<string> {
  return portalBase((await headers()).get('host'))
}
