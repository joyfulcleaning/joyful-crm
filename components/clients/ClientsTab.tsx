'use client'

import { useState, useEffect, useMemo } from 'react'
import {
  Plus, Search, Building2, Home, Layers, X, LayoutGrid, Table2, List, Rows3,
  ChevronDown, ChevronRight, ChevronUp, Download,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import ClientModal from '@/components/modals/ClientModal'
import { PRICE_FIELDS, PRIVATE_CUSTOMER_FIELDS } from '@/components/modals/ManagementModal'
import ErrorBanner from '@/components/ErrorBanner'
import ViewSwitcher, { InlineSelect, relativeDay, usePersistentChoice } from '@/components/ui/ViewSwitcher'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { localDateStr } from '@/lib/local-date'
import { useI18n } from '@/lib/i18n'

const VIEWS  = ['cards', 'table', 'list', 'grouped'] as const
const GROUPS = ['management', 'city', 'frequency', 'type', 'status'] as const
type View    = typeof VIEWS[number]
type GroupBy = typeof GROUPS[number]
type SortKey =
  | 'name' | 'recent' | 'services' | 'lastService' | 'nextService'
  | 'type' | 'management' | 'contact' | 'phone' | 'email' | 'address' | 'city' | 'frequency' | 'status'

// Sorts whose natural direction is "biggest / newest first".
const DESC_FIRST: SortKey[] = ['recent', 'services', 'lastService']

const COMMERCIAL_COLOR = '#38d9a9'

const initials = (name: string) =>
  name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()

function priceSummary(c: any, max = 3) {
  if (!c.priceRef || Object.keys(c.priceRef).length === 0) return ''
  return Object.entries(c.priceRef)
    .filter(([, v]) => v)
    .slice(0, max)
    .map(([k, v]) => {
      const label = PRICE_FIELDS.find(f => f.key === k)?.label ?? PRIVATE_CUSTOMER_FIELDS.find(f => f.key === k)?.label ?? k
      return `${label}: ${isNaN(Number(v)) ? v : `$${v}`}`
    })
    .join(' · ')
}

function Avatar({ c, size = 'md' }: { c: any; size?: 'sm' | 'md' }) {
  const isCommercial = c.type === 'commercial'
  return (
    <div
      className={`${size === 'sm' ? 'w-7 h-7 rounded-lg text-[10px]' : 'w-10 h-10 rounded-xl text-sm'} flex items-center justify-center font-bold flex-shrink-0`}
      style={{
        background: isCommercial ? 'rgba(56,217,169,0.15)' : 'rgba(74,63,176,0.15)',
        color: isCommercial ? COMMERCIAL_COLOR : 'var(--accent)',
      }}
    >
      {initials(c.name)}
    </div>
  )
}

function TypeTag({ c, label }: { c: any; label: string }) {
  const isCommercial = c.type === 'commercial'
  const color = isCommercial ? COMMERCIAL_COLOR : 'var(--accent)'
  return (
    <span className="inline-flex items-center gap-1">
      {isCommercial ? <Building2 size={10} style={{ color }} /> : <Home size={10} style={{ color }} />}
      <span className="text-[10px] font-semibold" style={{ color }}>{label}</span>
    </span>
  )
}

function StatusDot({ active }: { active: boolean }) {
  return <div className={`w-2 h-2 rounded-full flex-shrink-0 ${active ? 'bg-[#38d9a9]' : 'bg-[var(--muted)]'}`} />
}

// `onOpen` shows a client's profile over this list (the page keeps the list
// mounted, so search, filter, sort and scroll are still there on the way
// back). `onLoaded` hands the page the records; `reloadSignal` refreshes them
// after a profile saves.
export default function ClientsTab({ onOpen, onLoaded, reloadSignal = 0 }: {
  onOpen?: (client: any, orderIds: string[]) => void
  onLoaded?: (clients: any[]) => void
  reloadSignal?: number
} = {}) {
  const { t } = useI18n()
  const v = t.views
  const today = localDateStr()

  const [clients, setClients] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('active')
  const [modalOpen, setModalOpen] = useState(false)

  const [view, setView]       = usePersistentChoice<View>('clients-view', VIEWS, 'cards')
  const [groupBy, setGroupBy] = usePersistentChoice<GroupBy>('clients-group-by', GROUPS, 'management')
  const [sort, setSort]       = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false })
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  function loadClients() {
    fetchJsonOrThrow('/api/clients')
      .then(data => {
        setClients(data)
        setLoadError(null)
        setLoading(false)
      })
      .catch((err) => { setLoadError(err.message || t.clientsPage.loadClientsError); setLoading(false) })
  }

  useEffect(() => { loadClients() }, [reloadSignal])
  useEffect(() => { onLoaded?.(clients) }, [clients]) // eslint-disable-line react-hooks/exhaustive-deps

  // The profile's previous / next arrows walk the list in the order it's on
  // screen, so that order goes along.
  const open = (c: any) => {
    const order = view === 'grouped' ? groups.flatMap(g => g.items) : filtered
    onOpen?.(c, order.map((x: any) => x.id))
  }

  const typeLabel = (c: any) => c.type === 'commercial' ? t.clientsPage.filterCommercial : t.clientsPage.filterResidential
  const statusLabel = (c: any) => c.status === 'active' ? t.clientsPage.filterActive : t.clientsPage.filterInactive
  const freqLabel = (c: any) => c.frequency ? (v.frequencies[c.frequency] ?? c.frequency.replace('_', '-')) : ''
  const day = (d: string | null | undefined) => relativeDay(d, today, v)

  const sortValue = (c: any, key: SortKey): string | number => {
    switch (key) {
      case 'name':        return (c.name || '').toLowerCase()
      case 'recent':      return c.createdAt || ''
      case 'services':    return c.serviceCount ?? 0
      case 'lastService': return c.lastServiceDate?.slice(0, 10) || ''
      // Clients with nothing scheduled sink to the bottom.
      case 'nextService': return c.nextServiceDate?.slice(0, 10) || '9999-12-31'
      case 'type':        return c.type || ''
      case 'management':  return (c.management?.name || '').toLowerCase()
      case 'contact':     return (c.contactName || '').toLowerCase()
      case 'phone':       return c.phone || ''
      case 'email':       return (c.email || '').toLowerCase()
      case 'address':     return (c.address || '').toLowerCase()
      case 'city':        return (c.city || '').toLowerCase()
      case 'frequency':   return c.frequency || ''
      case 'status':      return c.status || ''
    }
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    const list = clients.filter(c => {
      const matchSearch = !q ||
        c.name?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.address?.toLowerCase().includes(q) ||
        c.contactName?.toLowerCase().includes(q) ||
        c.phone?.includes(search) ||
        c.management?.name?.toLowerCase().includes(q)
      const matchFilter =
        filter === 'all' ||
        (filter === 'residential' && c.type === 'residential') ||
        (filter === 'commercial' && c.type === 'commercial') ||
        (filter === 'active' && c.status === 'active') ||
        (filter === 'inactive' && c.status === 'inactive')
      return matchSearch && matchFilter
    })
    return list.sort((a, b) => {
      const av = sortValue(a, sort.key), bv = sortValue(b, sort.key)
      const cmp = typeof av === 'number' ? av - (bv as number) : av.localeCompare(bv as string)
      return (sort.desc ? -cmp : cmp) || (a.name || '').localeCompare(b.name || '')
    })
  }, [clients, search, filter, sort])

  const groups = useMemo(() => {
    if (view !== 'grouped') return []
    const keyOf = (c: any): string => {
      switch (groupBy) {
        case 'management': return c.management?.name || ''
        case 'city':       return (c.city || '').trim()
        case 'frequency':  return freqLabel(c)
        case 'type':       return typeLabel(c)
        case 'status':     return statusLabel(c)
      }
    }
    const empty = { management: v.noManagement, city: v.noCity, frequency: v.noFrequency, type: '—', status: '—' }[groupBy]
    const map = new Map<string, any[]>()
    filtered.forEach(c => {
      const k = keyOf(c) || empty
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(c)
    })
    // Largest groups first; the "none" bucket always last.
    return Array.from(map, ([label, items]) => ({ label, items }))
      .sort((a, b) => (a.label === empty ? 1 : 0) - (b.label === empty ? 1 : 0) || b.items.length - a.items.length || a.label.localeCompare(b.label))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, groupBy, view, t])

  function pickSort(key: SortKey) {
    setSort({ key, desc: DESC_FIRST.includes(key) })
  }

  function toggleHeaderSort(key: SortKey) {
    setSort(s => s.key === key ? { key, desc: !s.desc } : { key, desc: DESC_FIRST.includes(key) })
  }

  function toggleGroup(label: string) {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label); else next.add(label)
      return next
    })
  }

  function exportToExcel() {
    const c = v.clientCols
    const rows = filtered.map(cl => ({
      [c.name]:        cl.name || '',
      [c.type]:        typeLabel(cl),
      [c.management]:  cl.management?.name || '',
      [c.contact]:     cl.contactName || '',
      [c.phone]:       cl.phone || cl.contactPhone || '',
      [c.email]:       cl.email || '',
      [c.address]:     cl.address || '',
      [c.city]:        cl.city || '',
      ZIP:             cl.zip || '',
      [c.frequency]:   freqLabel(cl),
      [c.status]:      statusLabel(cl),
      [c.services]:    cl.serviceCount ?? 0,
      [c.lastService]: cl.lastServiceDate ? cl.lastServiceDate.slice(0, 10) : '',
      [c.nextService]: cl.nextServiceDate ? cl.nextServiceDate.slice(0, 10) : '',
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Clients')
    XLSX.writeFile(wb, `clients_${filter}_${today}.xlsx`)
  }

  // ── Pieces shared by the views ────────────────────────────────────────────
  const serviceLine = (c: any) => (c.serviceCount > 0 || c.nextServiceDate) && (
    <div className="text-[10px] text-[var(--muted)]">
      🧹 {v.servicesCount(c.serviceCount ?? 0)}
      {c.lastServiceDate && <> · {v.clientCols.lastService.toLowerCase()} {day(c.lastServiceDate)}</>}
      {c.nextServiceDate && <> · <span className="text-[var(--accent)] font-semibold">{v.clientCols.nextService.toLowerCase()} {day(c.nextServiceDate)}</span></>}
    </div>
  )

  const card = (c: any) => (
    <div
      key={c.id}
      onClick={() => open(c)}
      className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 hover:border-[var(--accent)] hover:translate-y-[-1px] transition-all cursor-pointer"
    >
      <div className="flex items-start gap-3">
        <Avatar c={c} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[var(--text)] truncate">{c.name}</div>
          <div className="mt-0.5"><TypeTag c={c} label={typeLabel(c)} /></div>
          {c.management && (
            <div className="flex items-center gap-1 mt-0.5">
              <Layers size={9} className="text-[var(--accent)]" />
              <span className="text-[10px] text-[var(--accent)]">{c.management.name}</span>
            </div>
          )}
        </div>
        <div className="mt-1"><StatusDot active={c.status === 'active'} /></div>
      </div>

      <div className="mt-3 space-y-1">
        {c.address && <div className="text-[10px] text-[var(--muted)] truncate">📍 {c.address}</div>}
        {c.phone && <div className="text-[10px] text-[var(--muted)]">📞 {c.phone}</div>}
        {c.contactName && (
          <div className="text-[10px] text-[var(--muted)] truncate">
            👤 {c.contactName}{c.contactPhone ? ` · ${c.contactPhone}` : ''}
          </div>
        )}
        {c.frequency && <div className="text-[10px] text-[var(--muted)]">🗓 {freqLabel(c)}</div>}
        {priceSummary(c) && <div className="text-[10px] text-[var(--muted)]">💰 {priceSummary(c)}</div>}
        {serviceLine(c)}
      </div>
    </div>
  )

  const listRow = (c: any) => (
    <button
      key={c.id}
      type="button"
      onClick={() => open(c)}
      className="w-full text-left flex items-center gap-3 px-4 py-2.5 hover:bg-[rgba(74,63,176,0.06)] transition-colors"
    >
      <StatusDot active={c.status === 'active'} />
      <Avatar c={c} size="sm" />
      <div className="min-w-0 w-56 flex-shrink-0">
        <div className="text-xs font-semibold text-[var(--text)] truncate">{c.name}</div>
        <div className="flex items-center gap-2">
          <TypeTag c={c} label={typeLabel(c)} />
          {c.management && <span className="text-[10px] text-[var(--accent)] truncate">· {c.management.name}</span>}
        </div>
      </div>
      <div className="flex-1 min-w-0 text-[11px] text-[var(--muted)] truncate">
        {[c.address, c.city].filter(Boolean).join(', ') || '—'}
      </div>
      <div className="w-32 flex-shrink-0 text-[11px] text-[var(--muted)] truncate">{c.phone || c.contactPhone || '—'}</div>
      <div className="w-24 flex-shrink-0 text-[11px] text-[var(--muted)] truncate">{freqLabel(c) || '—'}</div>
      <div className="w-28 flex-shrink-0 text-right text-[11px]">
        {c.nextServiceDate
          ? <span className="text-[var(--accent)] font-semibold">{day(c.nextServiceDate)}</span>
          : <span className="text-[var(--muted)]">{c.lastServiceDate ? day(c.lastServiceDate) : '—'}</span>}
      </div>
      <ChevronRight size={13} className="text-[var(--muted)] flex-shrink-0" />
    </button>
  )

  const TH = 'px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider whitespace-nowrap select-none'
  const TD = 'px-3 py-2 text-xs whitespace-nowrap'
  const tableCols: { key: SortKey; label: string; align?: 'right' }[] = [
    { key: 'name',        label: v.clientCols.name },
    { key: 'type',        label: v.clientCols.type },
    { key: 'management',  label: v.clientCols.management },
    { key: 'contact',     label: v.clientCols.contact },
    { key: 'phone',       label: v.clientCols.phone },
    { key: 'email',       label: v.clientCols.email },
    { key: 'address',     label: v.clientCols.address },
    { key: 'city',        label: v.clientCols.city },
    { key: 'frequency',   label: v.clientCols.frequency },
    { key: 'services',    label: v.clientCols.services, align: 'right' },
    { key: 'lastService', label: v.clientCols.lastService },
    { key: 'nextService', label: v.clientCols.nextService },
    { key: 'status',      label: v.clientCols.status },
  ]

  const table = (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-auto max-h-[calc(100vh-280px)]">
      <table className="w-full min-w-max">
        <thead className="sticky top-0 z-10">
          <tr className="bg-[var(--surface2)] border-b border-[var(--border)]">
            {tableCols.map(col => (
              <th key={col.key} className={`${TH} ${col.align === 'right' ? 'text-right' : ''}`}>
                <button
                  type="button"
                  onClick={() => toggleHeaderSort(col.key)}
                  className={`inline-flex items-center gap-1 uppercase transition-colors ${sort.key === col.key ? 'text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}
                >
                  {col.label}
                  {sort.key === col.key && (sort.desc ? <ChevronDown size={11} /> : <ChevronUp size={11} />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.map(c => (
            <tr
              key={c.id}
              onClick={() => open(c)}
              className="border-b border-[var(--border)]/50 last:border-0 hover:bg-[rgba(74,63,176,0.06)] cursor-pointer transition-colors"
            >
              <td className={TD}>
                <div className="flex items-center gap-2">
                  <Avatar c={c} size="sm" />
                  <span className="font-semibold text-[var(--text)]">{c.name}</span>
                </div>
              </td>
              <td className={TD}><TypeTag c={c} label={typeLabel(c)} /></td>
              <td className={`${TD} text-[var(--accent)]`}>{c.management?.name || <span className="text-[var(--muted)]">—</span>}</td>
              <td className={`${TD} text-[var(--muted2)]`}>{c.contactName || '—'}</td>
              <td className={`${TD} text-[var(--muted2)]`}>{c.phone || c.contactPhone || '—'}</td>
              <td className={`${TD} text-[var(--muted2)] max-w-[200px] truncate`}>{c.email || '—'}</td>
              <td className={`${TD} text-[var(--muted2)] max-w-[240px] truncate`} title={c.address || ''}>{c.address || '—'}</td>
              <td className={`${TD} text-[var(--muted2)]`}>{c.city || '—'}</td>
              <td className={`${TD} text-[var(--muted2)]`}>{freqLabel(c) || '—'}</td>
              <td className={`${TD} text-right font-mono text-[var(--text)]`}>{c.serviceCount ?? 0}</td>
              <td className={`${TD} text-[var(--muted2)]`}>{day(c.lastServiceDate)}</td>
              <td className={`${TD} ${c.nextServiceDate ? 'text-[var(--accent)] font-semibold' : 'text-[var(--muted)]'}`}>{day(c.nextServiceDate)}</td>
              <td className={TD}>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'active' ? 'bg-[rgba(56,217,169,0.12)] text-[#38d9a9]' : 'bg-[var(--surface2)] text-[var(--muted)]'}`}>
                  {statusLabel(c)}
                </span>
              </td>
            </tr>
          ))}
          {filtered.length === 0 && (
            <tr><td colSpan={tableCols.length} className="px-3 py-10 text-center text-xs text-[var(--muted)]">{v.empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  )

  const grouped = (
    <div className="space-y-3">
      {groups.map(g => {
        const isCollapsed = collapsed.has(g.label)
        const active = g.items.filter(c => c.status === 'active').length
        return (
          <div key={g.label} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup(g.label)}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-[rgba(74,63,176,0.04)] transition-colors"
            >
              <div className="flex items-center gap-2">
                {isCollapsed ? <ChevronRight size={14} className="text-[var(--muted)]" /> : <ChevronDown size={14} className="text-[var(--muted)]" />}
                {groupBy === 'management' && <Layers size={13} className="text-[var(--accent)]" />}
                <span className="text-sm font-bold text-[var(--text)]">{g.label}</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(74,63,176,0.12)] text-[var(--accent)]">{g.items.length}</span>
              </div>
              <span className="text-[10px] text-[var(--muted)]">
                {active} {t.clientsPage.filterActive.toLowerCase()} · {v.servicesCount(g.items.reduce((s, c) => s + (c.serviceCount ?? 0), 0))}
              </span>
            </button>
            {!isCollapsed && (
              <div className="border-t border-[var(--border)] divide-y divide-[var(--border)]/50">
                {g.items.map(listRow)}
              </div>
            )}
          </div>
        )
      })}
      {groups.length === 0 && <div className="text-center py-10 text-[var(--muted)] text-xs">{v.empty}</div>}
    </div>
  )

  return (
    <div className="space-y-4">
      {loadError && <ErrorBanner message={loadError} onRetry={loadClients} />}
      {/* Actions bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="text"
              placeholder={t.clientsPage.searchPlaceholder}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-7 py-1.5 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] w-48"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] transition-colors">
                <X size={12} />
              </button>
            )}
          </div>
          <ViewSwitcher
            value={view}
            onChange={setView}
            options={[
              { key: 'cards',   label: v.cards,   icon: <LayoutGrid size={13} /> },
              { key: 'table',   label: v.table,   icon: <Table2 size={13} /> },
              { key: 'list',    label: v.list,    icon: <List size={13} /> },
              { key: 'grouped', label: v.grouped, icon: <Rows3 size={13} /> },
            ]}
          />
          {view === 'grouped' && (
            <InlineSelect<GroupBy>
              label={v.groupBy}
              value={groupBy}
              onChange={setGroupBy}
              options={[
                { key: 'management', label: v.groupManagement },
                { key: 'city',       label: v.groupCity },
                { key: 'frequency',  label: v.groupFrequency },
                { key: 'type',       label: v.groupType },
                { key: 'status',     label: v.groupStatus },
              ]}
            />
          )}
          {view !== 'table' && (
            <InlineSelect<SortKey>
              label={v.sortBy}
              value={sort.key}
              onChange={pickSort}
              options={[
                { key: 'name',        label: v.sortName },
                { key: 'recent',      label: v.sortRecent },
                { key: 'services',    label: v.sortServices },
                { key: 'lastService', label: v.sortLastService },
                { key: 'nextService', label: v.sortNextService },
                // Keep a column sort picked in the table visible here too.
                ...(['name', 'recent', 'services', 'lastService', 'nextService'].includes(sort.key)
                  ? [] : [{ key: sort.key, label: (v.clientCols as Record<string, string>)[sort.key] ?? sort.key }]),
              ]}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={exportToExcel}
            disabled={filtered.length === 0}
            title={v.exportTitle}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 transition-all text-xs font-semibold"
          >
            <Download size={13} />{v.excel}
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-sm font-semibold rounded-lg transition-all">
            <Plus size={15} />
            {t.clientsPage.newClient}
          </button>
        </div>
      </div>

      {/* Filter chips */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { key: 'all', label: t.clientsPage.filterAll },
          { key: 'residential', label: t.clientsPage.filterResidential },
          { key: 'commercial', label: t.clientsPage.filterCommercial },
          { key: 'active', label: t.clientsPage.filterActive },
          { key: 'inactive', label: t.clientsPage.filterInactive },
        ].map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
              filter === f.key
                ? 'bg-[rgba(74,63,176,0.12)] border-[var(--accent)] text-[var(--accent)]'
                : 'bg-transparent border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-10 text-[var(--muted)] text-xs">{t.clientsPage.loading}</div>
      ) : view === 'table' ? table
        : view === 'list' ? (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden divide-y divide-[var(--border)]/50">
            {filtered.map(listRow)}
            {filtered.length === 0 && <div className="text-center py-10 text-[var(--muted)] text-xs">{v.empty}</div>}
          </div>
        )
        : view === 'grouped' ? grouped
        : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filtered.map(card)}
            <div
              onClick={() => setModalOpen(true)}
              className="bg-[var(--surface)] border border-dashed border-[var(--border)] rounded-xl p-4 flex flex-col items-center justify-center gap-2 hover:border-[var(--accent)] transition-all cursor-pointer min-h-32"
            >
              <div className="w-8 h-8 rounded-full bg-[rgba(74,63,176,0.1)] flex items-center justify-center">
                <Plus size={16} className="text-[var(--accent)]" />
              </div>
              <span className="text-xs font-semibold text-[var(--muted)]">{t.clientsPage.newClient}</span>
            </div>
          </div>
        )}

      {!loading && (
        <div className="text-xs text-[var(--muted)]">{t.clientsPage.showingCount(filtered.length, clients.length)}</div>
      )}

      <ClientModal open={modalOpen} onClose={() => setModalOpen(false)} onSuccess={loadClients} />
    </div>
  )
}
