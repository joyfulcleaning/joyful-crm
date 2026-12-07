import Icon from './Icon'
import { JOYFUL_PHONE_DISPLAY, JOYFUL_PHONE_TEL } from '@/lib/portal/constants'

// Two-column frame shared by sign in, accept invitation and reset password.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="login">
      <aside className="lg-side">
        <span className="lg-sp" style={{ left: '62%', top: '18%', fontSize: 22 }}>+</span>
        <span className="lg-sp" style={{ left: '84%', top: '42%', fontSize: 15, opacity: 0.7 }}>+</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="lg-logo" src="/Joyful_logo_transparent.png" alt="Joyful Cleaning Services Corp" />
        <h1 className="fd">Your properties, <em>always ready.</em></h1>
        <p>See every scheduled clean, send new requests and follow each service from request to sparkle.</p>
        <div className="lg-feats">
          <div><span className="fi"><Icon n="cal" /></span><b>Live calendar of confirmed services</b></div>
          <div><span className="fi"><Icon n="list" /></span><b>Requests and changes in one place</b></div>
          <div><span className="fi"><Icon n="cam" /></span><b>Photos from every completed service</b></div>
        </div>
      </aside>
      <main className="lg-main">
        <div className="lg-card">
          {children}
          <p className="lg-foot">Need access? Call <a href={`tel:${JOYFUL_PHONE_TEL}`}>{JOYFUL_PHONE_DISPLAY}</a></p>
        </div>
      </main>
    </div>
  )
}
