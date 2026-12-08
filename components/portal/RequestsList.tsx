'use client'

import Link from 'next/link'
import { useState } from 'react'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'
import { formatYmd } from '@/lib/portal/dates'
import { inTab, REQUEST_TABS, type RequestTab } from '@/lib/portal/request-status'
import type { PortalRequestSummary } from '@/lib/portal/requests'

// Portal requests plus services Joyful scheduled in the CRM (those carry href).
type Item = PortalRequestSummary & { href?: string }

export default function RequestsList({
  requests,
  properties,
  initialProperty,
  initialTab,
}: {
  requests: Item[]
  properties: { id: string; name: string }[]
  initialProperty: string | null
  initialTab: string | null
}) {
  const base = usePortalBase()
  const [tab, setTab] = useState<RequestTab>(REQUEST_TABS.some(([k]) => k === initialTab) ? (initialTab as RequestTab) : 'all')
  const [q, setQ] = useState('')
  const [property, setProperty] = useState<string | null>(initialProperty)

  const query = q.trim().toLowerCase()
  const rows = requests
    .filter(r => inTab(tab, r.status))
    .filter(r => !property || r.propertyId === property)
    .filter(r => !query || `${r.reference} ${r.serviceType} ${r.unit} ${r.propertyName}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date) || b.reference.localeCompare(a.reference))

  if (requests.length === 0) {
    return (
      <div className="card">
        <div className="empty">
          <b>No requests yet</b>
          Your unit turn requests and the services Joyful schedules for your properties show up here.
        </div>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <Link className="btn btn-p" href={`${base}/new`}><Icon n="plus" />Request a Unit Turn</Link>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="cal-bar">
        <div className="tabs" style={{ marginBottom: 0 }}>
          {REQUEST_TABS.map(([k, l]) => (
            <button key={k} className={'pill' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        <div className="srch">
          <Icon n="search" />
          <input className="inp" placeholder="Search unit, service or ID" value={q} onChange={e => setQ(e.target.value)} aria-label="Search requests" />
        </div>
      </div>
      {properties.length > 1 && (
        <p style={{ marginBottom: 12, fontSize: 14 }}>
          {property ? (
            <>Showing <b style={{ color: 'var(--ink)' }}>{properties.find(p => p.id === property)?.name}</b> · <button className="lnk" onClick={() => setProperty(null)}>Show all properties</button></>
          ) : (
            <>
              <label htmlFor="rq-prop">Property: </label>
              <select id="rq-prop" value="" onChange={e => setProperty(e.target.value || null)} style={{ border: 0, background: 'none', fontWeight: 700, color: 'var(--indigo)' }}>
                <option value="">All properties</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </>
          )}
        </p>
      )}
      <div className="list">
        <div className="lr h"><span>ID</span><span>Service</span><span className="c-prop">Property · unit</span><span className="c-date">Date</span><span>Status</span><span></span></div>
        {rows.length === 0 && <div className="empty"><b>No requests here</b>Try another filter.</div>}
        {rows.map(r => (
          <Link key={r.id} className="lr" href={r.href ? base + r.href : `${base}/requests/${r.id}`}>
            <span className="id">{r.reference}</span>
            <span><b>{r.serviceType}</b><small className="m-only">{r.propertyName} · {r.unit} · {formatYmd(r.date, { month: 'short', day: 'numeric' })}</small></span>
            <span className="c-prop"><b style={{ fontWeight: 600 }}>{r.propertyName}</b><small>Unit {r.unit}</small></span>
            <span className="c-date"><b style={{ fontWeight: 600 }}>{formatYmd(r.date)}</b><small>{r.time ? `${r.dateLabel} · ${r.time}` : r.dateLabel}</small></span>
            <span>
              <span className={'chip ' + r.statusCls}><i></i>{r.statusLabel}</span>
              {r.changeRequested && <small style={{ display: 'block', marginTop: 4, color: 'var(--gold-d)', fontWeight: 700 }}>Change requested</small>}
            </span>
            <Icon n="chev" />
          </Link>
        ))}
      </div>
    </div>
  )
}
