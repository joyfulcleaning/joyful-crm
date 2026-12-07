import type { Metadata } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import { getPortalBase } from '@/lib/portal/base'
import { PortalBaseProvider } from '@/components/portal/PortalBase'
import './portal.css'

// Client Portal root. The app's root layout (html/body, CRM fonts) still wraps
// this; everything portal-specific — palette, Plus Jakarta Sans, components —
// is scoped under the .jp class so it never touches CRM pages.

const jakarta = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
})

export const metadata: Metadata = {
  title: { default: 'Client Portal — Joyful Cleaning Services', template: '%s · Joyful Client Portal' },
  description: 'Client Portal for Joyful Cleaning Services property partners.',
  robots: { index: false, follow: false },
}

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const base = await getPortalBase()
  return (
    <div className={`jp ${jakarta.variable}`}>
      <PortalBaseProvider base={base}>{children}</PortalBaseProvider>
    </div>
  )
}
