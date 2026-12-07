'use client'

// Branded fallback for unexpected errors anywhere in the portal. Never shows
// error details to the client; they're in the server logs.
export default function PortalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="login" style={{ gridTemplateColumns: '1fr' }}>
      <main className="lg-main">
        <div className="lg-card">
          <span className="ey">Client Portal</span>
          <h2 className="fd">Something went wrong</h2>
          <p>We couldn’t load this page. Please try again in a moment. If it keeps happening, call Joyful at (919) 322-9092.</p>
          <button type="button" className="btn btn-p" onClick={() => reset()}>Try again</button>
        </div>
      </main>
    </div>
  )
}
