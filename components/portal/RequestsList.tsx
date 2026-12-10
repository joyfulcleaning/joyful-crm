'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import Icon from './Icon'
import { usePortalBase } from './PortalBase'
import { formatYmd } from '@/lib/portal/dates'
import { inTab, REQUEST_TABS } from '@/lib/portal/request-status'
import {
  filtersToQuery, matchesFilters, NO_FILTERS, parseFilters, sortRows, tabCounts, WHEN_OPTIONS, whenLabel,
  type RequestFilters, type When,
} from '@/lib/portal/request-filters'
import type { PortalRequestSummary } from '@/lib/portal/requests'

// Portal requests plus services Joyful scheduled in the CRM (those carry href).
type Item = PortalRequestSummary & { href?: string }

export default function RequestsList({
  requests,
  properties,
  initial,
  today,
}: {
  requests: Item[]
  properties: { id: string; name: string }[]
  initial: RequestFilters
  today: string
}) {
  const base = usePortalBase()
  // Filters live in the address, so going into a request and back — or sharing
  // the link — keeps the same list. Back can reuse the page as first loaded,
  // without the filters added since, so the browser reads the address itself.
  // (On a full load the server read the same address, so both agree.)
  const [f, setF] = useState<RequestFilters>(() => {
    if (typeof window === 'undefined') return initial
    const fromUrl = parseFilters(Object.fromEntries(new URLSearchParams(window.location.search)))
    if (fromUrl.property && !properties.some(p => p.id === fromUrl.property)) fromUrl.property = null
    return fromUrl
  })
  const [panelOpen, setPanelOpen] = useState(false)

  // Only a user's change writes the address.
  const apply = (next: RequestFilters) => {
    setF(next)
    const url = window.location.pathname + filtersToQuery(next)
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, '', url)
  }
  const set = (changes: Partial<RequestFilters>) => apply({ ...f, ...changes })

  const types = useMemo(() => {
    const all = new Set(requests.map(r => r.serviceType).filter(Boolean))
    if (f.type) all.add(f.type)
    return [...all].sort((a, b) => a.localeCompare(b))
  }, [requests, f.type])

  const matching = requests.filter(r => matchesFilters(r, f, today))
  const counts = tabCounts(matching)
  const rows = sortRows(matching.filter(r => inTab(f.tab, r.status)), f.tab, today)
  const changeCount = requests.filter(r => r.changeRequested && (!f.property || r.propertyId === f.property)).length

  // What is narrowing the list, besides the status tab.
  const active: { key: string; label: string; clear: Partial<RequestFilters> }[] = []
  if (f.q.trim()) active.push({ key: 'q', label: `“${f.q.trim()}”`, clear: { q: '' } })
  if (f.property) active.push({ key: 'property', label: properties.find(p => p.id === f.property)?.name ?? 'Property', clear: { property: null } })
  if (f.when !== 'any') active.push({ key: 'when', label: whenLabel(f, today), clear: { when: 'any', from: null, to: null } })
  if (f.type) active.push({ key: 'type', label: f.type, clear: { type: null } })
  if (f.changes) active.push({ key: 'changes', label: 'Change requested', clear: { changes: false } })
  const panelCount = active.filter(a => a.key !== 'q').length
  const clearAll = () => apply({ ...NO_FILTERS, tab: f.tab })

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
      <div className="tabs rq-tabs" role="tablist" aria-label="Request status">
        {REQUEST_TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={f.tab === k} className={'pill' + (f.tab === k ? ' on' : '')} onClick={() => set({ tab: k })}>
            {l}<span className={'cnt' + (k === 'reply' && counts[k] > 0 ? ' hot' : '')}>{counts[k]}</span>
          </button>
        ))}
      </div>

      <div className="rq-bar">
        <div className="srch rq-srch">
          <Icon n="search" />
          <input className="inp" placeholder="Search unit, service or ID" value={f.q} onChange={e => set({ q: e.target.value })} aria-label="Search requests" />
        </div>
        <button className={'pill rq-ft' + (panelOpen ? ' on' : '')} onClick={() => setPanelOpen(o => !o)} aria-expanded={panelOpen} aria-controls="rq-filters">
          <Icon n="filter" />Filters{panelCount > 0 && <span className="cnt">{panelCount}</span>}
        </button>
        <div id="rq-filters" className={'rq-f' + (panelOpen ? ' open' : '')}>
          {properties.length > 1 && (
            <label className={'fsel' + (f.property ? ' on' : '')}>
              <span>Property</span>
              <select value={f.property ?? ''} onChange={e => set({ property: e.target.value || null })}>
                <option value="">All properties</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className={'fsel' + (f.when !== 'any' ? ' on' : '')}>
            <span>Date</span>
            <select value={f.when} onChange={e => set({ when: e.target.value as When, ...(e.target.value === 'custom' ? {} : { from: null, to: null }) })}>
              {WHEN_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {f.when === 'custom' && (
            <div className="rq-range">
              <input type="date" aria-label="From date" value={f.from ?? ''} onChange={e => set({ from: e.target.value || null })} />
              <span>to</span>
              <input type="date" aria-label="To date" value={f.to ?? ''} onChange={e => set({ to: e.target.value || null })} />
            </div>
          )}
          {types.length > 1 && (
            <label className={'fsel' + (f.type ? ' on' : '')}>
              <span>Service</span>
              <select value={f.type ?? ''} onChange={e => set({ type: e.target.value || null })}>
                <option value="">All services</option>
                {types.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <button className={'pill rq-chg' + (f.changes ? ' on' : '')} aria-pressed={f.changes} onClick={() => set({ changes: !f.changes })}>
            <Icon n="repeat" />Change requested<span className="cnt">{changeCount}</span>
          </button>
        </div>
      </div>

      {active.length > 0 && (
        <div className="rq-act">
          <span className="rq-n">{rows.length} {rows.length === 1 ? 'result' : 'results'}</span>
          {active.map(a => (
            <button key={a.key} className="rq-chip" onClick={() => set(a.clear)} aria-label={`Remove filter ${a.label}`}>
              {a.label}<Icon n="x" />
            </button>
          ))}
          {active.length > 1 && <button className="lnk" onClick={clearAll}>Clear all</button>}
        </div>
      )}

      <div className="list">
        <div className="lr h"><span>ID</span><span>Service</span><span className="c-prop">Property · unit</span><span className="c-date">Date</span><span>Status</span><span></span></div>
        {rows.length === 0 && (
          <div className="empty">
            <b>No requests here</b>
            {active.length > 0
              ? <>Nothing matches these filters. <button className="lnk" onClick={clearAll}>Clear filters</button></>
              : 'Try another tab.'}
          </div>
        )}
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
