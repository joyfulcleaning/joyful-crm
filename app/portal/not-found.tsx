import Link from 'next/link'
import { getPortalBase } from '@/lib/portal/base'

export default async function PortalNotFound() {
  const base = await getPortalBase()
  return (
    <div className="login" style={{ gridTemplateColumns: '1fr' }}>
      <main className="lg-main">
        <div className="lg-card">
          <span className="ey">Client Portal</span>
          <h2 className="fd">Page not found</h2>
          <p>We couldn’t find that page.</p>
          <Link className="btn btn-p" href={`${base}/`}>Go to the portal</Link>
        </div>
      </main>
    </div>
  )
}
