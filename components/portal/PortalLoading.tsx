// Shown inside the portal frame while a page is still loading its data
// (app/portal/(app)/loading.tsx). Plain HTML + CSS, so it paints at once.
// Deliberately not used above the sign-in / root pages: a loading boundary
// there would turn their real redirects and 404s into 200 responses.
export default function PortalLoading({ inShell = false }: { inShell?: boolean }) {
  return (
    <div className={inShell ? 'pl pl-in' : 'pl'} role="status" aria-live="polite">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {!inShell && <img className="pl-logo" src="/Joyful_logo_transparent.png" alt="Joyful Cleaning Services Corp" />}
      <span className="pl-spin" aria-hidden="true" />
      <span className="pl-txt">{inShell ? 'Loading…' : 'Loading your portal…'}</span>
    </div>
  )
}
