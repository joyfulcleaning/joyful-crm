import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalInvoices } from '@/lib/portal/invoices'
import InvoicesList from '@/components/portal/InvoicesList'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Invoices' }

export default async function PortalInvoices() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)
  return <InvoicesList invoices={await loadPortalInvoices(user)} />
}
