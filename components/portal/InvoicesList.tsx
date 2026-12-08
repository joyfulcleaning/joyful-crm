'use client'

import { useState } from 'react'
import { formatYmd } from '@/lib/portal/dates'
import type { PortalInvoice } from '@/lib/portal/invoices'

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const LABEL = { open: 'Open', overdue: 'Overdue', paid: 'Paid' } as const
const CHIP = { open: 'st-info', overdue: 'st-can', paid: 'st-sch' } as const
const TABS = [['all', 'All'], ['overdue', 'Overdue'], ['open', 'Open'], ['paid', 'Paid']] as const

function period(v: PortalInvoice): string {
  const sameYear = v.periodFrom.slice(0, 4) === v.periodTo.slice(0, 4)
  return `${formatYmd(v.periodFrom, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${formatYmd(v.periodTo, { month: 'short', day: 'numeric', year: 'numeric' })}`
}

export default function InvoicesList({ invoices }: { invoices: PortalInvoice[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(invoices.some(v => v.status === 'overdue') ? 'overdue' : 'all')
  const rows = invoices.filter(v => tab === 'all' || v.status === tab)
  const overdueTotal = invoices.filter(v => v.status === 'overdue').reduce((t, v) => t + v.balanceDue, 0)

  if (invoices.length === 0) {
    return <div className="card"><div className="empty"><b>No invoices yet</b>Invoices Joyful sends for your properties show up here.</div></div>
  }

  return (
    <div>
      {overdueTotal > 0 && (
        <div className="od-total" style={{ marginBottom: 16 }}><span>Total past due</span><b>{money(overdueTotal)}</b></div>
      )}
      <div className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={'pill' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
            {l}{k !== 'all' ? ` (${invoices.filter(v => v.status === k).length})` : ''}
          </button>
        ))}
      </div>
      <div className="list">
        <div className="lr h inv"><span>Invoice</span><span>Property</span><span className="c-date">Period</span><span>Status</span><span></span></div>
        {rows.length === 0 && <div className="empty"><b>Nothing here</b>Try another filter.</div>}
        {rows.map(v => (
          <div className="lr inv" key={v.id}>
            <span className="id">{v.invoiceNumber}</span>
            <span>
              <b>{v.propertyName}</b>
              <small>
                {v.services} item{v.services === 1 ? '' : 's'} · {money(v.total)}
                {v.status !== 'paid' && v.balanceDue !== v.total ? ` · ${money(v.balanceDue)} due` : ''} · issued {formatYmd(v.issued, { month: 'short', day: 'numeric' })}
              </small>
            </span>
            <span className="c-date">
              <b style={{ fontWeight: 600 }}>{period(v)}</b>
              <small>{v.dueDate ? `Due ${formatYmd(v.dueDate, { month: 'short', day: 'numeric' })}` : 'No due date'}{v.status === 'overdue' ? ` · ${v.daysLate} day${v.daysLate === 1 ? '' : 's'} late` : ''}</small>
            </span>
            <span><span className={'chip ' + CHIP[v.status]}><i></i>{LABEL[v.status]}</span></span>
            <a className="btn btn-g btn-sm" href={`/api/portal/invoices/${v.id}/pdf`} target="_blank" rel="noopener">Download PDF</a>
          </div>
        ))}
      </div>
      <p style={{ fontSize: 13, marginTop: 14 }}>Questions about an invoice? Call Joyful at (919) 322-9092.</p>
    </div>
  )
}
