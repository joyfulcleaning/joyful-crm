'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle, Building2, ChevronLeft, ChevronRight, ExternalLink, Home, Layers, Mail, MapPin, Pencil, Phone, Save, Search, Star,
} from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import ErrorBanner from '@/components/ErrorBanner'
import ClientPortalAccess from '@/components/clients/ClientPortalAccess'
import PaymentReminders from '@/components/clients/PaymentReminders'
import ServiceDetailModal from '@/components/modals/ServiceDetailModal'
import InvoiceDetailModal from '@/components/modals/InvoiceDetailModal'
import EstimateVisitModal from '@/components/modals/EstimateVisitModal'
import { PRICE_FIELDS, PRIVATE_CUSTOMER_FIELDS, PRIVATE_CUSTOMER_NAME, type PriceConditions } from '@/components/modals/ManagementModal'

// A client's profile, laid out like the staff profile: header with previous /
// next, a hero with the key numbers, and tabs. It opens over the clients list
// (/clients?client=<id>) like the staff profile does, so it shows at once with
// the record the list already has, and the list is still there, as it was,
// on the way back. Activity (services, invoices, estimates, Client Portal)
// fills in from /api/clients/<id>/overview. Each card edits and saves on its
// own through PATCH /api/clients/<id>, which expects the whole record.

const CARD = 'bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden'
const CARD_HEAD = 'px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3'
const CARD_TITLE = 'text-sm font-bold text-[var(--text)]'
const INPUT = 'w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] transition-colors'
const LABEL = 'text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5'
const TH = 'text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[var(--muted)] whitespace-nowrap'
const TD = 'px-3 py-2.5 text-xs whitespace-nowrap'

const PAYMENT_TERMS = [0, 7, 15, 30]
const PAYMENT_METHODS = ['cash', 'zelle', 'venmo', 'paypal', 'cashapp', 'check', 'ach', 'card', 'credit_card', 'eft']
const FREQUENCIES = ['one_time', 'weekly', 'biweekly', 'monthly']
const NOT_VISITS = ['Cancellation Fee', 'Inspection Fee']

const SERVICE_COLORS: Record<string, string> = {
  pending: '#f59e0b', in_progress: '#4f8ef7', reschedule: '#a78bfa', completed: '#38d9a9', cancelled: '#f87171',
}
const INVOICE_COLORS: Record<string, string> = { draft: '#6b7280', sent: '#4f8ef7', paid: '#38d9a9', overdue: '#f87171' }
const PORTAL_COLORS: Record<string, string> = {
  received: '#f59e0b', in_review: '#f59e0b', needs_info: '#4f8ef7', date_proposed: '#4f8ef7', approved: '#38d9a9', rejected: '#f87171',
}

type Management = { id: string; name: string; priceConditions?: PriceConditions | null }
type PriceRef = Record<string, string | number>
// The client record as /api/clients/:id returns it (management included).
type ClientRecord = {
  id: string; name: string; type: string; status: string
  phone: string | null; email: string | null; contactName: string | null; contactPhone: string | null
  address: string | null; city: string | null; state: string | null; zip: string | null
  propertyCode: string | null; frequency: string | null; managementId: string | null
  management: Management | null; priceRef: PriceRef | null; notes: string | null
  paymentTermsDays: number | null; defaultTaxRate: string | number | null; defaultPaymentMethod: string | null
  [key: string]: unknown
}
type ServiceForModal = React.ComponentProps<typeof ServiceDetailModal>['service']
type InvoiceForModal = React.ComponentProps<typeof InvoiceDetailModal>['invoice']

type TabKey = 'summary' | 'details' | 'pricing' | 'services' | 'invoices' | 'estimates' | 'portal'

type ServiceRow = { id: string; number: number; date: string; time: string; type: string; unit: string | null; roomSize: string | null; status: string; total: number; invoiced: boolean; staff: string[] }
type InvoiceRow = { id: string; number: string; issued: string; periodFrom: string; periodTo: string; dueDate: string | null; status: string; overdue: boolean; total: number; paid: number; balance: number }
type Overview = {
  client: ClientRecord
  isAdmin: boolean
  today: string
  stats: {
    servicesThisYear: number; servicesTotal: number
    lastService: { id: string; date: string; type: string } | null
    nextService: { id: string; date: string; time: string; type: string } | null
    openBalance: number; overdueBalance: number; overdueCount: number
  }
  services: ServiceRow[]
  invoices: InvoiceRow[]
  estimates: { id: string; number: string; issueDate: string; validUntil: string; status: string; response: string | null; total: number; invoiced: boolean }[]
  visits: { id: string; date: string; time: string; status: string; estimateId: string | null }[]
  portal: null | {
    users: number; photoAccess: boolean; reminders: boolean; pendingRequests: number; pendingChanges: number
    ratingAvg: number | null; ratingCount: number
    requests: { id: string; reference: string; unit: string; serviceType: string; requestedDate: string; status: string; createdAt: string }[]
    ratings: { id: string; stars: number; comment: string | null; createdAt: string; serviceNumber: number; serviceDate: string; unit: string | null; raterName: string }[]
  }
}

// MM-DD-YYYY, like the rest of the CRM.
function fmtYmd(ymd: string | null | undefined) {
  if (!ymd) return '—'
  const [y, m, d] = ymd.slice(0, 10).split('-')
  return `${m}-${d}-${y}`
}
function fmtTime(hhmm: string | null | undefined) {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return hhmm || ''
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const initialsOf = (name: string) => (name || '').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()

// The whole record as PATCH /api/clients/:id expects it (fields left out are cleared).
function bodyOf(c: ClientRecord) {
  return {
    name: c.name, type: c.type, phone: c.phone, email: c.email, contactName: c.contactName, contactPhone: c.contactPhone,
    address: c.address, city: c.city, state: c.state, zip: c.zip, propertyCode: c.propertyCode, frequency: c.frequency,
    status: c.status, managementId: c.managementId, priceRef: c.priceRef ?? undefined, notes: c.notes,
    paymentTermsDays: c.paymentTermsDays, defaultTaxRate: c.defaultTaxRate, defaultPaymentMethod: c.defaultPaymentMethod,
  }
}

// Prices a management's conditions put on a client — what the old client
// card did when the management was changed.
function pricesFromManagement(mgmt: Management | undefined): PriceRef {
  if (!mgmt) return {}
  if (mgmt.name === PRIVATE_CUSTOMER_NAME) return {}
  const conds = mgmt.priceConditions
  if (!conds) return {}
  const out: PriceRef = {}
  for (const f of PRICE_FIELDS) {
    const cond = conds[f.key]
    if (cond?.active && cond.value) {
      const v = f.hasFreq && cond.frequency ? `${cond.frequency} $${cond.value}` : cond.value
      out[f.key] = isNaN(Number(v)) ? v : parseFloat(String(v))
    }
  }
  return out
}

function Pill({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap" style={{ backgroundColor: `${color}1f`, color }}>{children}</span>
}

function Skel({ h = 14, w = '100%' }: { h?: number; w?: number | string }) {
  return <div className="animate-pulse bg-[var(--surface2)] rounded-md" style={{ height: h, width: w }} />
}
// Placeholder rows while the activity loads.
function SkelRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="p-4 space-y-3">
      {Array.from({ length: rows }, (_, i) => <Skel key={i} h={14} w={`${92 - i * 9}%`} />)}
    </div>
  )
}

// ─── One editable card ──────────────────────────────────────────────────────
type Field = {
  key: string
  label: string
  type?: 'text' | 'email' | 'tel' | 'number' | 'select' | 'textarea'
  options?: { value: string; label: string }[]
  wide?: boolean
  display?: (c: ClientRecord) => React.ReactNode
}

function Section({ title, fields, client, onSave, columns = 2, hint }: {
  title: string
  fields: Field[]
  client: ClientRecord
  onSave: (values: Record<string, string>) => Promise<void>
  columns?: 1 | 2 | 4
  hint?: (values: Record<string, string>) => React.ReactNode
}) {
  const { t } = useI18n()
  const p = t.clientProfile
  const [values, setValues] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = () => setValues(Object.fromEntries(fields.map(f => [f.key, client[f.key] == null ? '' : String(client[f.key])])))
  async function save() {
    if (!values) return
    setSaving(true); setError(null)
    try {
      await onSave(values)
      setValues(null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : p.saveError)
    } finally {
      setSaving(false)
    }
  }
  const grid = columns === 4 ? 'grid-cols-2 md:grid-cols-4' : columns === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'

  return (
    <div className={CARD}>
      <div className={CARD_HEAD}>
        <span className={CARD_TITLE}>{title}</span>
        {!values && (
          <button onClick={start} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all">
            <Pencil size={12} />{p.edit}
          </button>
        )}
      </div>
      <div className="p-4">
        {error && <div className="mb-3 bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-3">{error}</div>}
        <div className={`grid ${grid} gap-x-6 gap-y-4`}>
          {fields.map(f => (
            <div key={f.key} className={f.wide ? 'col-span-full' : ''}>
              {values ? (
                <>
                  <label className={LABEL}>{f.label}</label>
                  {f.type === 'select' ? (
                    <select value={values[f.key]} onChange={e => setValues(v => ({ ...v!, [f.key]: e.target.value }))} className={INPUT}>
                      {f.options!.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : f.type === 'textarea' ? (
                    <textarea rows={4} value={values[f.key]} onChange={e => setValues(v => ({ ...v!, [f.key]: e.target.value }))} className={`${INPUT} resize-y`} />
                  ) : (
                    <input type={f.type || 'text'} step={f.type === 'number' ? 'any' : undefined} min={f.type === 'number' ? 0 : undefined}
                      value={values[f.key]} onChange={e => setValues(v => ({ ...v!, [f.key]: e.target.value }))} className={INPUT} />
                  )}
                </>
              ) : (
                <>
                  <div className="text-[10px] text-[var(--muted)] mb-0.5">{f.label}</div>
                  <div className="text-xs text-[var(--text)] whitespace-pre-wrap break-words">
                    {f.display ? f.display(client) : (client[f.key] == null || client[f.key] === '' ? p.none : String(client[f.key]))}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
        {values && hint && <div className="mt-3 text-[11px] text-[var(--accent)]">{hint(values)}</div>}
      </div>
      {values && (
        <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-end gap-3">
          <button onClick={() => { setValues(null); setError(null) }} className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-all">{p.cancel}</button>
          <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50">
            <Save size={13} />{saving ? p.saving : p.save}
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Price reference card ───────────────────────────────────────────────────
function PriceSection({ client, onSave }: { client: ClientRecord; onSave: (priceRef: PriceRef) => Promise<void> }) {
  const { t } = useI18n()
  const p = t.clientProfile
  const isPrivate = client.management?.name === PRIVATE_CUSTOMER_NAME
  const fields: readonly { key: string; label: string; hasFreq?: boolean }[] = isPrivate ? PRIVATE_CUSTOMER_FIELDS : PRICE_FIELDS
  const [values, setValues] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entries = Object.entries(client.priceRef ?? {}).filter(([, v]) => v !== '' && v != null)

  async function save() {
    if (!values) return
    setSaving(true); setError(null)
    try {
      const priceRef: PriceRef = {}
      // Keys of the other price set (e.g. after a management change) are kept as they were.
      for (const [k, v] of Object.entries(client.priceRef ?? {})) if (!fields.some(f => f.key === k)) priceRef[k] = v
      for (const [k, v] of Object.entries(values)) if (v !== '') priceRef[k] = isNaN(Number(v)) ? v : parseFloat(v)
      await onSave(priceRef)
      setValues(null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : p.saveError)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={CARD}>
      <div className={CARD_HEAD}>
        <span className={CARD_TITLE}>{p.sections.prices}</span>
        {!values && (
          <button onClick={() => setValues(Object.fromEntries(fields.map(f => [f.key, client.priceRef?.[f.key] != null ? String(client.priceRef[f.key]) : ''])))}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all">
            <Pencil size={12} />{p.edit}
          </button>
        )}
      </div>
      <div className="p-4 space-y-3">
        {error && <div className="bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-3">{error}</div>}
        <p className="text-[11px] text-[var(--muted)]">
          {isPrivate ? p.pricesPrivate : client.management ? p.pricesFrom(client.management.name) : ''}
        </p>
        {values ? (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {fields.map(f => (
              <div key={f.key}>
                <label className="text-[10px] text-[var(--muted)] block mb-1">{f.label}</label>
                <input type={f.hasFreq ? 'text' : 'number'} value={values[f.key]} placeholder={f.hasFreq ? 'Weekly $0' : '0'}
                  onChange={e => setValues(v => ({ ...v!, [f.key]: e.target.value }))} className={INPUT} />
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="text-xs text-[var(--muted)]">{p.noPrices}</div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {entries.map(([k, v]) => {
              const label = PRICE_FIELDS.find(f => f.key === k)?.label ?? PRIVATE_CUSTOMER_FIELDS.find(f => f.key === k)?.label ?? k
              return (
                <div key={k} className="px-3 py-1.5 bg-[var(--surface2)] border border-[var(--border)] rounded-lg">
                  <span className="text-[10px] text-[var(--muted)]">{label}</span>
                  <span className="text-xs font-bold text-[#38d9a9] ml-2">{isNaN(Number(v)) ? String(v) : `$${v}`}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {values && (
        <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-end gap-3">
          <button onClick={() => { setValues(null); setError(null) }} className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-all">{p.cancel}</button>
          <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50">
            <Save size={13} />{saving ? p.saving : p.save}
          </button>
        </div>
      )}
    </div>
  )
}

// ─── The page ───────────────────────────────────────────────────────────────
// The parent mounts this with key={id}, so every client starts fresh.
export default function ClientProfile({ id, initial, navIds, onBack, onSelect, onChanged }: {
  id: string
  // The record from the clients list, shown at once while the rest loads.
  initial: (ClientRecord & { serviceCount?: number; lastServiceDate?: string | null; nextServiceDate?: string | null }) | null
  // Client ids in the order the list showed them (previous / next).
  navIds: string[]
  onBack: () => void
  onSelect: (id: string) => void
  // A card was saved: the list refreshes in the background.
  onChanged: () => void
}) {
  const { t } = useI18n()
  const p = t.clientProfile

  const [data, setData] = useState<Overview | null>(null)
  const [client, setClient] = useState<ClientRecord | null>(initial)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [tab, setTab] = useState<TabKey>('summary')
  const [managements, setManagements] = useState<Management[]>([])
  const [svcFilter, setSvcFilter] = useState<'upcoming' | 'completed' | 'cancelled' | 'all'>('all')
  const [svcSearch, setSvcSearch] = useState('')
  const [svcLimit, setSvcLimit] = useState(50)
  const [openService, setOpenService] = useState<ServiceForModal>(null)
  const [openInvoice, setOpenInvoice] = useState<InvoiceForModal>(null)
  const [openVisitId, setOpenVisitId] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  // Bumped when an invoice was opened and closed, so the reminders card reloads.
  const [remindersRev, setRemindersRev] = useState(0)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/clients/${id}/overview`)
      const body = await res.json().catch(() => ({}))
      if (res.status === 404) { setNotFound(true); return }
      if (!res.ok) throw new Error(body?.error || p.loadError)
      setData(body)
      setClient(body.client)
      setError(null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : p.loadError)
    }
  }, [id, p.loadError])

  useEffect(() => { queueMicrotask(load) }, [load])

  useEffect(() => {
    fetch('/api/management').then(r => r.ok ? r.json() : []).then(list => setManagements(Array.isArray(list) ? list : [])).catch(() => {})
  }, [])

  async function patch(changes: Record<string, unknown>) {
    if (!client) return
    const res = await fetch(`/api/clients/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyOf(client), ...changes }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error || p.saveError)
    setClient(body)
    onChanged()
  }

  async function openServiceById(sid: string) {
    setOpening(true)
    try {
      const res = await fetch(`/api/services/${sid}`)
      if (!res.ok) throw new Error()
      setOpenService(await res.json())
    } catch { setError(p.openError) } finally { setOpening(false) }
  }
  async function openInvoiceById(iid: string) {
    setOpening(true)
    try {
      const res = await fetch(`/api/invoices/${iid}`)
      if (!res.ok) throw new Error()
      setOpenInvoice(await res.json())
    } catch { setError(p.openError) } finally { setOpening(false) }
  }

  const index = navIds.indexOf(id)
  const go = (to: string | undefined) => { if (to) onSelect(to) }

  const services = useMemo(() => data?.services ?? [], [data])
  const filteredServices = useMemo(() => {
    if (!data) return []
    const q = svcSearch.trim().toLowerCase()
    const list = services.filter(s => {
      const f = svcFilter === 'all' ? true
        : svcFilter === 'upcoming' ? s.date >= data.today && s.status !== 'completed' && s.status !== 'cancelled'
        : s.status === svcFilter
      const m = !q || String(s.number).includes(q) || (s.unit || '').toLowerCase().includes(q) || s.type.toLowerCase().includes(q)
      return f && m
    })
    // Upcoming read best soonest first; history newest first.
    return svcFilter === 'upcoming' ? list.slice().sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)) : list
  }, [services, svcFilter, svcSearch, data])

  if (notFound) {
    return (
      <div className="space-y-4">
        <button onClick={onBack} className="flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]"><ChevronLeft size={14} />{p.back}</button>
        <div className={`${CARD} p-10 text-center text-sm text-[var(--muted)]`}>{p.notFound}</div>
      </div>
    )
  }
  // Opened from a link or after a refresh, before the list has it.
  if (!client) {
    return (
      <div className="space-y-4 profile-in">
        {error && <ErrorBanner message={error} onRetry={load} />}
        <div className={`${CARD} p-5 flex gap-5`}>
          <div className="w-[74px] h-[74px] rounded-2xl animate-pulse bg-[var(--surface2)] shrink-0" />
          <div className="flex-1 space-y-3 pt-1"><Skel h={20} w="40%" /><Skel h={12} w="70%" /><Skel h={28} /></div>
        </div>
        <div className={CARD}><SkelRows rows={6} /></div>
      </div>
    )
  }

  const c = client
  const ready = !!data
  const s = data?.stats ?? {
    servicesThisYear: 0, servicesTotal: 0, lastService: null, nextService: null, openBalance: 0, overdueBalance: 0, overdueCount: 0,
  }
  const act = data ?? { today: '', invoices: [] as InvoiceRow[], estimates: [] as Overview['estimates'], visits: [] as Overview['visits'], portal: null }
  const isCommercial = c.type === 'commercial'
  const typeColor = isCommercial ? '#38d9a9' : 'var(--accent)'
  const statusColor = c.status === 'active' ? '#38d9a9' : '#6b7280'
  const portal = act.portal
  const portalPending = portal ? portal.pendingRequests + portal.pendingChanges : 0
  const fullAddress = [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ')
  const upcoming = services
    .filter(x => x.date >= act.today && x.status !== 'completed' && x.status !== 'cancelled' && !NOT_VISITS.includes(x.type))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  const freqLabel = (f: string | null) => f ? (p.frequencies[f] ?? f) : p.none
  const termsLabel = (d: number | null) => d == null ? p.none : d === 0 ? 'Due on Receipt' : `Net ${d}`

  // Until the activity arrives, the hero uses what the list knows (last and
  // next service) and shows a placeholder for the rest.
  const heroMeta: { label: string; value: string | null; color?: string }[] = [
    { label: p.hero.servicesYear, value: ready ? String(s.servicesThisYear) : null },
    { label: p.hero.lastService, value: ready ? (s.lastService ? fmtYmd(s.lastService.date) : p.none) : (initial?.lastServiceDate ? fmtYmd(initial.lastServiceDate) : null) },
    { label: p.hero.nextService, value: ready ? (s.nextService ? `${fmtYmd(s.nextService.date)} ${fmtTime(s.nextService.time)}` : p.none) : (initial?.nextServiceDate ? fmtYmd(initial.nextServiceDate) : null) },
    { label: p.hero.openBalance, value: ready ? money(s.openBalance) : null },
    { label: p.hero.overdue, value: ready ? money(s.overdueBalance) : null, color: s.overdueBalance > 0 ? '#f87171' : undefined },
    ...(portal ? [{
      label: p.hero.portal,
      value: portal.users > 0
        ? `${p.hero.portalUsers(portal.users)}${portal.ratingAvg != null ? ` · ${p.hero.rating(portal.ratingAvg.toFixed(1))}` : ''}`
        : p.hero.noPortal,
    }] : []),
  ]

  const attention: { text: string; color: string; onClick?: () => void }[] = []
  if (s.overdueCount > 0) attention.push({ text: p.attention.overdue(s.overdueCount, money(s.overdueBalance)), color: '#f87171', onClick: () => setTab('invoices') })
  if (portalPending > 0) attention.push({ text: p.attention.portalPending(portalPending), color: '#f59e0b', onClick: () => setTab('portal') })
  if (c.status !== 'active') attention.push({ text: p.attention.inactive, color: '#6b7280' })
  if (!c.email) attention.push({ text: p.attention.noEmail, color: '#6b7280' })
  if (!c.phone && !c.contactPhone) attention.push({ text: p.attention.noPhone, color: '#6b7280' })
  if (!c.address) attention.push({ text: p.attention.noAddress, color: '#6b7280' })

  const tabs: TabKey[] = ['summary', 'details', 'pricing', 'services', 'invoices', 'estimates', ...(portal ? ['portal' as const] : [])]
  const f = p.fields

  const serviceTable = (rows: ServiceRow[], compact = false) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className={TH}>{p.services.cols.number}</th>
            <th className={TH}>{p.services.cols.date}</th>
            <th className={TH}>{p.services.cols.type}</th>
            <th className={TH}>{p.services.cols.unit}</th>
            {!compact && <th className={TH}>{p.services.cols.size}</th>}
            {!compact && <th className={TH}>{p.services.cols.crew}</th>}
            {!compact && <th className={`${TH} text-right`}>{p.services.cols.total}</th>}
            <th className={TH}>{p.services.cols.status}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(x => (
            <tr key={x.id} onClick={() => openServiceById(x.id)} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface2)] cursor-pointer transition-colors">
              <td className={`${TD} text-[var(--accent)] font-semibold`}>#{x.number}</td>
              <td className={`${TD} text-[var(--text)]`}>{fmtYmd(x.date)} <span className="text-[var(--muted)]">{fmtTime(x.time)}</span></td>
              <td className={`${TD} text-[var(--text)]`}>{x.type}</td>
              <td className={`${TD} text-[var(--text)]`}>{x.unit || '—'}</td>
              {!compact && <td className={`${TD} text-[var(--muted)]`}>{x.roomSize || '—'}</td>}
              {!compact && <td className={`${TD} text-[var(--muted)] max-w-[180px] truncate`} title={x.staff.join(', ')}>{x.staff.join(', ') || '—'}</td>}
              {!compact && <td className={`${TD} text-right text-[var(--text)]`}>{money(x.total)}</td>}
              <td className={TD}>
                <div className="flex items-center gap-1.5">
                  <Pill color={SERVICE_COLORS[x.status] ?? '#6b7280'}>{p.services.status[x.status] ?? x.status}</Pill>
                  {x.invoiced && <Pill color="#a78bfa">{p.services.invoiced}</Pill>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  const invoiceTable = (rows: InvoiceRow[], compact = false) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className={TH}>{p.invoices.cols.number}</th>
            <th className={TH}>{p.invoices.cols.issued}</th>
            {!compact && <th className={TH}>{p.invoices.cols.period}</th>}
            <th className={TH}>{p.invoices.cols.due}</th>
            <th className={`${TH} text-right`}>{p.invoices.cols.total}</th>
            {!compact && <th className={`${TH} text-right`}>{p.invoices.cols.paid}</th>}
            <th className={`${TH} text-right`}>{p.invoices.cols.balance}</th>
            <th className={TH}>{p.invoices.cols.status}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(i => {
            const status = i.overdue ? 'overdue' : i.status
            return (
              <tr key={i.id} onClick={() => openInvoiceById(i.id)} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface2)] cursor-pointer transition-colors">
                <td className={`${TD} text-[var(--accent)] font-semibold`}>{i.number}</td>
                <td className={`${TD} text-[var(--text)]`}>{fmtYmd(i.issued)}</td>
                {!compact && <td className={`${TD} text-[var(--muted)]`}>{fmtYmd(i.periodFrom)} – {fmtYmd(i.periodTo)}</td>}
                <td className={`${TD} ${i.overdue ? 'text-[#f87171] font-semibold' : 'text-[var(--text)]'}`}>{fmtYmd(i.dueDate)}</td>
                <td className={`${TD} text-right text-[var(--text)]`}>{money(i.total)}</td>
                {!compact && <td className={`${TD} text-right text-[var(--muted)]`}>{money(i.paid)}</td>}
                <td className={`${TD} text-right font-semibold ${i.balance > 0 ? 'text-[var(--text)]' : 'text-[var(--muted)]'}`}>{money(i.balance)}</td>
                <td className={TD}><Pill color={INVOICE_COLORS[status] ?? '#6b7280'}>{p.invoices.status[status] ?? status}</Pill></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  return (
    <div className="space-y-4 profile-in">
      {error && <ErrorBanner message={error} onRetry={() => { setError(null); load() }} />}

      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack} aria-label={p.back} title={p.back}
            className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] transition-all">
            <ChevronLeft size={15} />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[var(--text)]">{p.title}</h1>
            <p className="text-xs text-[var(--muted)] mt-0.5 truncate">{p.breadcrumb(c.name)}{c.propertyCode ? ` · ${c.propertyCode}` : ''}</p>
          </div>
        </div>
        {index >= 0 && (
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] shrink-0">
            <button onClick={() => go(navIds[index - 1])} disabled={index <= 0} aria-label={p.prev} title={p.prev}
              className="p-1.5 rounded-lg border border-[var(--border)] hover:text-[var(--text)] disabled:opacity-40 transition-all">
              <ChevronLeft size={15} />
            </button>
            <span>{index + 1} / {navIds.length}</span>
            <button onClick={() => go(navIds[index + 1])} disabled={index >= navIds.length - 1} aria-label={p.next} title={p.next}
              className="p-1.5 rounded-lg border border-[var(--border)] hover:text-[var(--text)] disabled:opacity-40 transition-all">
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Hero */}
      <div className={`${CARD} p-5 flex flex-col md:flex-row gap-5`}>
        <div className="w-[74px] h-[74px] rounded-2xl flex items-center justify-center text-2xl font-bold shrink-0" style={{ background: isCommercial ? 'rgba(56,217,169,0.15)' : 'rgba(74,63,176,0.15)', color: typeColor }}>
          {initialsOf(c.name)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center flex-wrap gap-2">
            <span className="text-xl font-bold text-[var(--text)]">{c.name}</span>
            <Pill color={statusColor}>{p.status[c.status] ?? c.status}</Pill>
          </div>
          <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1 text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1" style={{ color: typeColor }}>
              {isCommercial ? <Building2 size={12} /> : <Home size={12} />}{p.type[c.type] ?? c.type}
            </span>
            {c.management && <span className="flex items-center gap-1 text-[var(--accent)]"><Layers size={12} />{c.management.name}</span>}
            {fullAddress && <span className="flex items-center gap-1"><MapPin size={12} />{fullAddress}</span>}
            {(c.phone || c.contactPhone) && <span className="flex items-center gap-1"><Phone size={12} />{c.phone || c.contactPhone}</span>}
            {c.email && <span className="flex items-center gap-1"><Mail size={12} />{c.email}</span>}
          </div>
          <div className="mt-3 pt-3 border-t border-[var(--border)] grid grid-cols-2 lg:grid-cols-6 gap-3">
            {heroMeta.map(item => (
              <div key={item.label} className="min-w-0">
                <div className="text-[9px] font-bold text-[var(--muted)] uppercase tracking-wider">{item.label}</div>
                {item.value == null
                  ? <div className="mt-1"><Skel h={12} w="70%" /></div>
                  : <div className="text-xs font-semibold truncate" style={{ color: item.color ?? 'var(--text)' }} title={item.value}>{item.value}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[var(--border)] overflow-x-auto">
        {tabs.map(key => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-3 text-xs font-semibold border-b-2 whitespace-nowrap transition-all ${
              tab === key ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}>
            {p.tabs[key]}
            {key === 'invoices' && s.overdueCount > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(248,113,113,0.15)] text-[#f87171]">{s.overdueCount}</span>
            )}
            {key === 'portal' && portalPending > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(245,158,11,0.15)] text-[#f59e0b]">{portalPending}</span>
            )}
          </button>
        ))}
        {opening && <span className="ml-auto self-center text-[11px] text-[var(--muted)] pr-2">{p.loadingDetail}</span>}
      </div>

      {/* Keyed by client so a half-finished edit never carries over to the next one. */}
      <div key={c.id}>
        {tab === 'summary' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="lg:col-span-2 space-y-4">
              <div className={CARD}>
                <div className={CARD_HEAD}><span className={CARD_TITLE}>{p.sections.keyData}</span></div>
                <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4">
                  {[
                    { label: f.contactName, value: c.contactName },
                    { label: f.phone, value: c.phone },
                    { label: f.contactPhone, value: c.contactPhone },
                    { label: f.email, value: c.email },
                    { label: f.fullAddress, value: fullAddress },
                    { label: f.management, value: c.management?.name },
                    { label: f.propertyCode, value: c.propertyCode },
                    { label: f.frequency, value: c.frequency ? freqLabel(c.frequency) : null },
                    { label: f.paymentTerms, value: c.paymentTermsDays != null ? termsLabel(c.paymentTermsDays) : null },
                  ].map(item => (
                    <div key={item.label}>
                      <div className="text-[10px] text-[var(--muted)] mb-0.5">{item.label}</div>
                      <div className="text-xs text-[var(--text)] break-words">{item.value || p.none}</div>
                    </div>
                  ))}
                </div>
              </div>
              {/* Invoices come first: money owed is what admins look for on a client. */}
              <div className={CARD}>
                <div className={CARD_HEAD}>
                  <span className={CARD_TITLE}>{p.sections.recentInv}</span>
                  {act.invoices.length > 5 && <button onClick={() => setTab('invoices')} className="text-xs font-semibold text-[var(--accent)]">{p.services.filters.all} ({act.invoices.length})</button>}
                </div>
                {!ready ? <SkelRows rows={3} /> : act.invoices.length === 0
                  ? <div className="p-4 text-xs text-[var(--muted)]">{p.invoices.empty}</div>
                  : invoiceTable(act.invoices.slice(0, 5), true)}
              </div>
              <div className={CARD}>
                <div className={CARD_HEAD}>
                  <span className={CARD_TITLE}>{p.sections.upcoming}</span>
                  {upcoming.length > 5 && <button onClick={() => { setSvcFilter('upcoming'); setTab('services') }} className="text-xs font-semibold text-[var(--accent)]">{p.services.filters.all} ({upcoming.length})</button>}
                </div>
                {!ready ? <SkelRows rows={3} /> : upcoming.length === 0
                  ? <div className="p-4 text-xs text-[var(--muted)]">{p.services.empty}</div>
                  : serviceTable(upcoming.slice(0, 5), true)}
              </div>
            </div>
            <div className="space-y-4">
              <div className={CARD}>
                <div className={CARD_HEAD}><span className={CARD_TITLE}>{p.sections.attention}</span></div>
                {!ready ? <SkelRows rows={2} /> : <div className="p-4 space-y-2">
                  {attention.length === 0 && <div className="text-xs text-[#38d9a9]">{p.attention.allGood}</div>}
                  {attention.map(a => (
                    a.onClick
                      ? <button key={a.text} onClick={a.onClick} className="flex items-start gap-2 text-xs text-left hover:underline" style={{ color: a.color }}><AlertTriangle size={13} className="shrink-0 mt-px" />{a.text}</button>
                      : <div key={a.text} className="flex items-start gap-2 text-xs" style={{ color: a.color }}><AlertTriangle size={13} className="shrink-0 mt-px" />{a.text}</div>
                  ))}
                </div>}
              </div>
              <div className={CARD}>
                <div className={CARD_HEAD}>
                  <span className={CARD_TITLE}>{p.sections.notes}</span>
                  <button onClick={() => setTab('details')} className="text-[var(--muted)] hover:text-[var(--accent)]" title={p.edit}><Pencil size={12} /></button>
                </div>
                <div className="p-4 text-xs text-[var(--text)] whitespace-pre-wrap break-words">{c.notes || <span className="text-[var(--muted)]">{p.none}</span>}</div>
              </div>
            </div>
          </div>
        )}

        {tab === 'details' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Section title={p.sections.contact} client={c} onSave={v => patch(v)} fields={[
              { key: 'name', label: f.name },
              { key: 'type', label: f.type, type: 'select', options: ['residential', 'commercial'].map(x => ({ value: x, label: p.type[x] })), display: x => p.type[x.type] ?? x.type },
              { key: 'phone', label: f.phone, type: 'tel' },
              { key: 'email', label: f.email, type: 'email' },
              { key: 'contactName', label: f.contactName },
              { key: 'contactPhone', label: f.contactPhone, type: 'tel' },
            ]} />
            <div className="space-y-4">
              <Section title={p.sections.address} client={c} onSave={v => patch(v)} fields={[
                { key: 'address', label: f.address, wide: true },
                { key: 'city', label: f.city },
                { key: 'state', label: f.state },
                { key: 'zip', label: f.zip },
              ]} />
              <Section title={p.sections.account} client={c}
                onSave={async v => {
                  const changed = (v.managementId || null) !== (c.managementId || null)
                  const mgmt = managements.find(m => m.id === v.managementId)
                  // Picking another management loads its prices, as the old card did.
                  const priceRef = changed ? pricesFromManagement(mgmt) : undefined
                  await patch({ ...v, ...(changed ? { priceRef } : {}) })
                }}
                hint={v => {
                  const mgmt = managements.find(m => m.id === v.managementId)
                  return (v.managementId || null) !== (c.managementId || null) && mgmt ? p.mgmtChanged(mgmt.name) : null
                }}
                fields={[
                  { key: 'managementId', label: f.management, type: 'select', options: [{ value: '', label: p.noneOption }, ...managements.map(m => ({ value: m.id, label: m.name }))], display: x => x.management?.name || p.none },
                  { key: 'propertyCode', label: f.propertyCode },
                  { key: 'frequency', label: f.frequency, type: 'select', options: FREQUENCIES.map(x => ({ value: x, label: p.frequencies[x] })), display: x => freqLabel(x.frequency) },
                  { key: 'status', label: f.status, type: 'select', options: ['active', 'inactive'].map(x => ({ value: x, label: p.status[x] })), display: x => p.status[x.status] ?? x.status },
                ]} />
            </div>
            <div className="lg:col-span-2">
              <Section title={p.sections.notes} client={c} onSave={v => patch(v)} columns={1} fields={[{ key: 'notes', label: f.notes, type: 'textarea', wide: true }]} />
            </div>
          </div>
        )}

        {tab === 'pricing' && (
          <div className="space-y-4">
            <PriceSection client={c} onSave={priceRef => patch({ priceRef })} />
            <Section title={p.sections.billing} client={c} onSave={v => patch(v)} columns={4} fields={[
              { key: 'paymentTermsDays', label: f.paymentTerms, type: 'select', options: [{ value: '', label: p.noneOption }, ...PAYMENT_TERMS.map(d => ({ value: String(d), label: termsLabel(d) }))], display: x => termsLabel(x.paymentTermsDays) },
              { key: 'defaultTaxRate', label: f.taxRate, type: 'number', display: x => x.defaultTaxRate != null ? `${x.defaultTaxRate}%` : p.none },
              { key: 'defaultPaymentMethod', label: f.paymentMethod, type: 'select', options: [{ value: '', label: p.noneOption }, ...PAYMENT_METHODS.map(m => ({ value: m, label: m.replace('_', ' ') }))], display: x => x.defaultPaymentMethod ? x.defaultPaymentMethod.replace('_', ' ') : p.none },
            ]} />
          </div>
        )}

        {tab === 'services' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              {(['all', 'upcoming', 'completed', 'cancelled'] as const).map(k => {
                const n = k === 'all' ? services.length
                  : k === 'upcoming' ? services.filter(x => x.date >= act.today && x.status !== 'completed' && x.status !== 'cancelled').length
                  : services.filter(x => x.status === k).length
                return (
                  <button key={k} onClick={() => { setSvcFilter(k); setSvcLimit(50) }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${svcFilter === k ? 'border-[var(--accent)] text-[var(--accent)] bg-[rgba(74,63,176,0.12)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'}`}>
                    {p.services.filters[k]} ({n})
                  </button>
                )
              })}
              <div className="relative ml-auto w-full sm:w-64">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                <input value={svcSearch} onChange={e => { setSvcSearch(e.target.value); setSvcLimit(50) }} placeholder={p.services.search} className={`${INPUT} pl-8`} />
              </div>
            </div>
            <div className={CARD}>
              {!ready ? <SkelRows rows={8} /> : filteredServices.length === 0
                ? <div className="p-6 text-center text-xs text-[var(--muted)]">{p.services.empty}</div>
                : serviceTable(filteredServices.slice(0, svcLimit))}
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>{p.services.count(Math.min(svcLimit, filteredServices.length), filteredServices.length)}</span>
              {filteredServices.length > svcLimit && (
                <button onClick={() => setSvcLimit(l => l + 50)} className="font-semibold text-[var(--accent)]">
                  {p.services.showMore(Math.min(50, filteredServices.length - svcLimit))}
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'invoices' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: p.hero.openBalance, value: money(s.openBalance) },
                { label: p.hero.overdue, value: money(s.overdueBalance), color: s.overdueBalance > 0 ? '#f87171' : undefined },
                { label: p.tabs.invoices, value: String(act.invoices.length) },
                { label: p.invoices.status.paid, value: String(act.invoices.filter(i => i.status === 'paid').length) },
              ].map(k => (
                <div key={k.label} className={`${CARD} p-3`}>
                  <div className="text-[10px] text-[var(--muted)]">{k.label}</div>
                  <div className="text-base font-bold mt-0.5" style={{ color: k.color ?? 'var(--text)' }}>{k.value}</div>
                </div>
              ))}
            </div>
            <div className={CARD}>
              {!ready ? <SkelRows rows={6} /> : act.invoices.length === 0 ? <div className="p-6 text-center text-xs text-[var(--muted)]">{p.invoices.empty}</div> : invoiceTable(act.invoices)}
            </div>
            {data?.isAdmin && <PaymentReminders key={remindersRev} clientId={c.id} onOpenInvoice={openInvoiceById} />}
          </div>
        )}

        {tab === 'estimates' && (
          <div className="space-y-4">
            <div className={CARD}>
              <div className={CARD_HEAD}><span className={CARD_TITLE}>{p.sections.estimates}</span></div>
              {!ready ? <SkelRows rows={3} /> : act.estimates.length === 0 ? <div className="p-4 text-xs text-[var(--muted)]">{p.estimates.empty}</div> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)]">
                        <th className={TH}>{p.estimates.cols.number}</th>
                        <th className={TH}>{p.estimates.cols.issued}</th>
                        <th className={TH}>{p.estimates.cols.validUntil}</th>
                        <th className={TH}>{p.estimates.cols.status}</th>
                        <th className={`${TH} text-right`}>{p.estimates.cols.total}</th>
                        <th className={TH} />
                      </tr>
                    </thead>
                    <tbody>
                      {act.estimates.map(e => (
                        <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                          <td className={`${TD} text-[var(--accent)] font-semibold`}>{e.number}</td>
                          <td className={`${TD} text-[var(--text)]`}>{fmtYmd(e.issueDate)}</td>
                          <td className={`${TD} text-[var(--muted)]`}>{fmtYmd(e.validUntil)}</td>
                          <td className={TD}>
                            <div className="flex items-center gap-1.5">
                              <Pill color="#6b7280">{e.status}</Pill>
                              {e.response && <Pill color={e.response === 'accepted' ? '#38d9a9' : e.response === 'declined' ? '#f87171' : '#f59e0b'}>{p.estimates.response[e.response] ?? e.response}</Pill>}
                              {e.invoiced && <Pill color="#a78bfa">{p.estimates.invoiced}</Pill>}
                            </div>
                          </td>
                          <td className={`${TD} text-right text-[var(--text)]`}>{money(e.total)}</td>
                          <td className={TD}>
                            <a href={`/api/estimates/${e.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline">
                              <ExternalLink size={11} />{p.estimates.openPdf}
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className={CARD}>
              <div className={CARD_HEAD}><span className={CARD_TITLE}>{p.sections.visits}</span></div>
              {!ready ? <SkelRows rows={2} /> : act.visits.length === 0 ? <div className="p-4 text-xs text-[var(--muted)]">{p.estimates.visitsEmpty}</div> : (
                <div className="divide-y divide-[var(--border)]">
                  {act.visits.map(v => (
                    <button key={v.id} onClick={() => setOpenVisitId(v.id)} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[var(--surface2)] transition-colors">
                      <span className="text-xs text-[var(--text)]">{fmtYmd(v.date)} <span className="text-[var(--muted)]">{fmtTime(v.time)}</span></span>
                      <Pill color={v.status === 'completed' ? '#38d9a9' : v.status === 'cancelled' ? '#f87171' : '#4f8ef7'}>{p.estimates.visitStatus[v.status] ?? v.status}</Pill>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'portal' && portal && (
          <div className="space-y-4">
            <div className={`${CARD} p-4`}><ClientPortalAccess clientId={c.id} onOpenClient={onSelect} /></div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <div className={CARD}>
                <div className={CARD_HEAD}>
                  <span className={CARD_TITLE}>{p.sections.requests}</span>
                  <Link href="/ai-requests?tab=portal" className="text-xs font-semibold text-[var(--accent)] hover:underline">{p.portal.openPanel}</Link>
                </div>
                {portal.requests.length === 0 ? <div className="p-4 text-xs text-[var(--muted)]">{p.portal.requestsEmpty}</div> : (
                  <div className="divide-y divide-[var(--border)]">
                    {portal.requests.map(r => (
                      <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs text-[var(--text)] truncate"><span className="font-semibold text-[var(--accent)]">{r.reference}</span> · {r.unit} · {r.serviceType}</div>
                          <div className="text-[10px] text-[var(--muted)]">{fmtYmd(r.requestedDate)}</div>
                        </div>
                        <Pill color={PORTAL_COLORS[r.status] ?? '#6b7280'}>{p.portal.status[r.status] ?? r.status}</Pill>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className={CARD}>
                <div className={CARD_HEAD}>
                  <span className={CARD_TITLE}>{p.sections.ratings}</span>
                  {portal.ratingAvg != null && <span className="text-xs font-semibold text-[#f59e0b]">★ {portal.ratingAvg.toFixed(1)} · {portal.ratingCount}</span>}
                </div>
                {portal.ratings.length === 0 ? <div className="p-4 text-xs text-[var(--muted)]">{p.portal.ratingsEmpty}</div> : (
                  <div className="divide-y divide-[var(--border)]">
                    {portal.ratings.map(r => (
                      <div key={r.id} className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="flex gap-0.5">{[1, 2, 3, 4, 5].map(n => <Star key={n} size={11} className={n <= r.stars ? 'text-[#f59e0b] fill-[#f59e0b]' : 'text-[var(--border)]'} />)}</div>
                          <span className="text-[10px] text-[var(--muted)]">#{r.serviceNumber}{r.unit ? ` · ${r.unit}` : ''} · {fmtYmd(r.serviceDate)} · {r.raterName}</span>
                        </div>
                        {r.comment && <div className="text-xs text-[var(--muted)] mt-1 whitespace-pre-wrap">“{r.comment}”</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {openService && (
        <ServiceDetailModal service={openService} open onClose={() => setOpenService(null)} onSuccess={() => { setOpenService(null); load() }} />
      )}
      {openInvoice && (
        <InvoiceDetailModal invoice={openInvoice} open
          onClose={() => { setOpenInvoice(null); setRemindersRev(r => r + 1) }}
          onSuccess={() => { setOpenInvoice(null); setRemindersRev(r => r + 1); load() }} />
      )}
      {openVisitId && <EstimateVisitModal visitId={openVisitId} onClose={() => setOpenVisitId(null)} onChanged={load} />}
    </div>
  )
}
