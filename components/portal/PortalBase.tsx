'use client'

import { createContext, useContext } from 'react'

// Client-side access to the portal base path ('' or '/portal'), provided once
// by app/portal/layout.tsx from the request host.
const PortalBaseContext = createContext<string>('/portal')

export function PortalBaseProvider({ base, children }: { base: string; children: React.ReactNode }) {
  return <PortalBaseContext.Provider value={base}>{children}</PortalBaseContext.Provider>
}

export function usePortalBase(): string {
  return useContext(PortalBaseContext)
}

// Path inside the portal → the URL to link to on this host.
export function usePortalHref(): (path: string) => string {
  const base = usePortalBase()
  return (path: string) => base + (path.startsWith('/') ? path : '/' + path)
}
