import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getPortalUserFromCookies } from '@/lib/portal/auth'
import { getPortalBase } from '@/lib/portal/base'
import { loadPortalProperties, propertyAddressLine } from '@/lib/portal/properties'
import { listPortalRequests, type PortalRequestSummary } from '@/lib/portal/requests'
import { loadOverdueInvoices, money, type OverdueInvoice } from '@/lib/portal/invoices'
import { listPortalServices, type PortalServiceView } from '@/lib/portal/services'
import { addDaysYmd, approxTime, formatYmd, todayYmd } from '@/lib/portal/dates'
import { firstName, greeting, longToday } from '@/lib/portal/format'
import Icon from '@/components/portal/Icon'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Home' }

export default async function PortalHome() {
  const [user, base] = await Promise.all([getPortalUserFromCookies(), getPortalBase()])
  if (!user) redirect(`${base}/login`)

  // Each card loads on its own so one failing never blanks the page.
  const today = todayYmd()
  const weekEnd = addDaysYmd(today, 7)
  const [properties, requests, overdue, week] = await Promise.all([
    loadPortalProperties(user),
    listPortalRequests(user).catch((err): PortalRequestSummary[] => { console.error('[portal home] requests', err); return [] }),
    loadOverdueInvoices(user).catch((err): OverdueInvoice[] => { console.error('[portal home] invoices', err); return [] }),
    // Every service of the properties — portal-requested or scheduled in the CRM.
    listPortalServices(user, { from: today, to: weekEnd }).catch((err): PortalServiceView[] => { console.error('[portal home] services', err); return [] }),
  ])

  const needs = requests.filter(r => r.status === 'info' || r.status === 'proposed')
  const upcoming = week.filter(s => s.status === 'scheduled' || s.status === 'progress')
  const pending = requests.filter(r => r.status === 'submitted' || r.status === 'review')
  const overdueTotal = overdue.reduce((t, v) => t + v.amount, 0)

  return (
    <div>
      <section className="hello">
        <small>{longToday()}</small>
        <h2 className="fd">{greeting()}, {firstName(user.name)}.</h2>
        <p>
          {upcoming.length} service{upcoming.length === 1 ? '' : 's'} in the next 7 days · {needs.length} waiting on you
        </p>
        <div className="stats">
          <div><b>{upcoming.length}</b><span>Next 7 days</span></div>
          <div><b>{needs.length}</b><span>Need your reply</span></div>
          <div><b>{pending.length}</b><span>Awaiting Joyful</span></div>
        </div>
      </section>
      <div className="g2">
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Waiting on you</h3>{needs.length > 0 && <span className="chip st-info"><i></i>{needs.length}</span>}</div>
            {needs.length === 0 && <div className="empty"><b>All caught up</b>Nothing needs your reply right now.</div>}
            {needs.map(r => (
              <div className="act" key={r.id}>
                <span className="ai"><Icon n={r.status === 'proposed' ? 'cal' : 'msg'} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{r.status === 'proposed' ? `New date proposed · ${formatYmd(r.date)}` : 'Joyful needs more info'}</b>
                  <p>{r.reference} · {r.serviceType} · {r.propertyName} · {r.unit}</p>
                  <div className="bt">
                    <Link className="btn btn-p btn-sm" href={`${base}/requests/${r.id}`}>{r.status === 'proposed' ? 'Review date' : 'Reply'}</Link>
                  </div>
                </div>
              </div>
            ))}
          </section>
          <section className="card">
            <div className="ch"><h3>Next 7 days</h3><Link className="lnk" href={`${base}/calendar`} style={{ textDecoration: 'none' }}>Open calendar</Link></div>
            {upcoming.length === 0 && <div className="empty"><b>Nothing scheduled</b>Confirmed services for the coming week show up here.</div>}
            {upcoming.map(r => (
              <Link className="row" key={r.id} href={r.request ? `${base}/requests/${r.request.id}` : `${base}/services/${r.id}`}>
                <span className="dt"><b>{Number(r.date.slice(8, 10))}</b><span>{formatYmd(r.date, { weekday: 'short' })}</span></span>
                <span className="tx"><b>{r.serviceType}</b><span>{[r.propertyName, r.unit, approxTime(r.time) || (r.timePending ? 'Time pending' : '')].filter(Boolean).join(' · ')}</span>
                  {r.changeRequested && <span className="chg-n">↻ {r.changeRequested.kind === 'cancel' ? 'Cancellation requested' : 'Change requested'}</span>}</span>
                <span className={'chip ' + r.statusCls}><i></i>{r.statusLabel}</span>
              </Link>
            ))}
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <div className="ch"><h3>Overdue invoices</h3>{overdue.length > 0 && <span className="chip st-can"><i></i>{overdue.length}</span>}</div>
            {overdue.length === 0 ? (
              <div className="empty"><b>All paid up</b>No invoices are past due.</div>
            ) : (
              <>
                <div className="od-total"><span>Total past due</span><b>{money(overdueTotal)}</b></div>
                {overdue.map(v => (
                  <Link className="row" key={v.id} href={`${base}/invoices`}>
                    <span className="tx"><b>{v.invoiceNumber} · {money(v.amount)}</b><span>{v.propertyName} · due {formatYmd(v.dueDate, { month: 'short', day: 'numeric' })}</span></span>
                    <span className="chip st-can"><i></i>{v.daysLate} day{v.daysLate === 1 ? '' : 's'} late</span>
                  </Link>
                ))}
                <Link className="lnk" href={`${base}/invoices`} style={{ display: 'inline-block', marginTop: 10, textDecoration: 'none' }}>View all invoices</Link>
              </>
            )}
          </section>
          <section className="card">
            <div className="ch">
              <h3>Your properties</h3>
              <Link className="lnk" href={`${base}/properties`} style={{ textDecoration: 'none' }}>See all</Link>
            </div>
            {properties.length === 0 && (
              <div className="empty"><b>No properties yet</b>Joyful hasn’t assigned a property to your account.</div>
            )}
            {properties.map(p => (
              <Link key={p.id} className="prop-link" href={`${base}/properties/${p.id}`}>
                <span className="pi"><Icon n="bldg" /></span>
                <span className="tx">
                  <b>{p.name}{p.isPrimary && <span className="tag" style={{ marginLeft: 8 }}>Primary</span>}</b>
                  <span>{propertyAddressLine(p) || 'Address on file with Joyful'}</span>
                </span>
                <Icon n="chev" />
              </Link>
            ))}
          </section>
        </div>
      </div>
    </div>
  )
}
