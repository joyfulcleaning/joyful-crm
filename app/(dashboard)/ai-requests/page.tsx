'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { Eye, Pencil, Trash2 } from 'lucide-react'
import { useSyncPoll } from '@/lib/useSyncPoll'
import AiRequestModal from '@/components/modals/AiRequestModal'
import ErrorBanner from '@/components/ErrorBanner'
import SupplyRequestsPanel from '@/components/SupplyRequestsPanel'
import PortalRequestsPanel, { usePortalPendingCount } from '@/components/portal-admin/PortalRequestsPanel'
import { useI18n } from '@/lib/i18n'

const STATUS_COLORS: Record<string, string> = {
  pending: '#f59e0b',
  in_progress: '#4f8ef7',
  approved: '#26BD97',
  rejected: '#f87171',
}

export function formatDateTime(iso: string) {
  const d = new Date(iso)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${mm}-${dd}-${yyyy} ${time}`
}

export default function AiRequestsPage() {
  const [requests, setRequests] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<any>(null)
  const [filter, setFilter] = useState<'all' | 'pending' | 'in_progress' | 'approved' | 'rejected'>('all')
  // One inbox, two queues: leads coming in from outside, and staff asking for
  // products from stock. They share nothing but the fact that both wait on the
  // admin, so they get a tab each instead of one mixed list.
  const [tab, setTab] = useState<'customers' | 'supplies' | 'portal'>('customers')
  const [suppliesPending, setSuppliesPending] = useState(0)
  // Client Portal requests: their own tab, admin only (the API refuses staff).
  const portalPending = usePortalPendingCount()
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === 'admin'
  const { t } = useI18n()

  const TYPE_LABELS: Record<string, string> = {
    schedule_service: t.aiRequestsPage.typeScheduleService,
    reschedule_or_cancel_service: t.aiRequestsPage.typeRescheduleOrCancel,
    create_sqft_estimate: t.aiRequestsPage.typeSqftEstimate,
    schedule_estimate_visit: t.aiRequestsPage.typeEstimateVisit,
    needs_followup: t.aiRequestsPage.typeNeedsFollowup,
    quote_request: t.aiRequestsPage.typeQuoteRequest,
  }

  const STATUS_LABELS: Record<string, string> = {
    pending: t.aiRequestsPage.filterPending,
    in_progress: t.aiRequestsPage.filterInProgress,
    approved: t.aiRequestsPage.filterApproved,
    rejected: t.aiRequestsPage.filterRejected,
  }

  async function load() {
    try {
      const res = await fetch('/api/ai-requests')
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || t.aiRequestsPage.loadError)
      setRequests(Array.isArray(data) ? data : [])
      setLoadError(null)
    } catch (err: any) {
      setLoadError(err.message || t.aiRequestsPage.loadError)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])
  useSyncPoll(['aiRequests'], load)

  // Emails about portal requests link here with ?tab=portal (read after
  // mount: the server render has no URL to look at).
  useEffect(() => {
    const wantsPortal = new URLSearchParams(window.location.search).get('tab') === 'portal'
    if (wantsPortal) queueMicrotask(() => setTab('portal'))
  }, [])

  // Drives the count on the Supply requests tab, so a new one is visible
  // without having to switch tabs to find out.
  useEffect(() => {
    let cancelled = false
    const check = async () => {
      try {
        const res = await fetch('/api/sync-status')
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setSuppliesPending(data.supplyRequestsPending || 0)
      } catch {}
    }
    check()
    const id = setInterval(check, 8000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  async function handleResolve(id: string, body: any) {
    const res = await fetch(`/api/ai-requests/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const updated = await res.json()
    if (res.ok) {
      setRequests(prev => prev.map(r => r.id === id ? updated : r))
      setSelected(null)
    } else {
      alert(updated.error || t.aiRequestsPage.updateFailed)
    }
  }

  // Manual status change from the detail: only the status moves.
  async function handleSetStatus(id: string, status: string) {
    const res = await fetch(`/api/ai-requests/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set_status', status }),
    })
    const updated = await res.json()
    if (res.ok) {
      setRequests(prev => prev.map(r => r.id === id ? updated : r))
      setSelected(updated)
    } else {
      alert(updated.error || t.aiRequestsPage.updateFailed)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm(t.aiRequestsPage.deleteConfirm)) return
    const res = await fetch(`/api/ai-requests/${id}`, { method: 'DELETE' })
    if (res.ok) {
      setRequests(prev => prev.filter(r => r.id !== id))
      setSelected((sel: any) => sel?.id === id ? null : sel)
    } else {
      const data = await res.json().catch(() => ({}))
      alert(data.error || t.aiRequestsPage.deleteFailed)
    }
  }

  const pendingCount = requests.filter(r => r.status === 'pending').length
  const inProgressCount = requests.filter(r => r.status === 'in_progress').length
  const approvedCount = requests.filter(r => r.status === 'approved').length
  const rejectedCount = requests.filter(r => r.status === 'rejected').length
  const filtered = filter === 'all' ? requests : requests.filter(r => r.status === filter)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-[#e8eaf0]">{t.nav.aiRequests}</h1>
          {tab === 'customers' && <p className="text-xs text-[#6b7280] mt-0.5">{t.aiRequestsPage.subtitle}</p>}
        </div>
      </div>

      <div className="flex gap-2">
        {([
          { key: 'customers' as const, label: t.supplyRequestsPanel.tabCustomers, count: pendingCount },
          { key: 'supplies' as const, label: t.supplyRequestsPanel.tabSupplies, count: suppliesPending },
          ...(isAdmin || tab === 'portal' ? [{ key: 'portal' as const, label: t.portalRequestsPanel.tab, count: portalPending }] : []),
        ]).map(tabItem => (
          <button
            key={tabItem.key}
            onClick={() => setTab(tabItem.key)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-bold transition-all"
            style={{
              borderColor: tab === tabItem.key ? '#4A3FB0' : '#2a2f3d',
              background: tab === tabItem.key ? 'rgba(74,63,176,0.15)' : 'transparent',
              color: tab === tabItem.key ? '#7B72D8' : '#6b7280',
            }}
          >
            {tabItem.label}
            {tabItem.count > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#f59e0b] text-white leading-none">
                {tabItem.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'portal' ? <PortalRequestsPanel /> : tab === 'supplies' ? <SupplyRequestsPanel /> : <>
      {loadError && <ErrorBanner message={loadError} onRetry={load} />}

      <div className="grid grid-cols-5 gap-2">
        {[
          { key: 'all' as const, label: t.aiRequestsPage.filterAll, value: requests.length, color: '#6b7280' },
          { key: 'pending' as const, label: t.aiRequestsPage.filterPending, value: pendingCount, color: '#f59e0b' },
          { key: 'in_progress' as const, label: t.aiRequestsPage.filterInProgress, value: inProgressCount, color: '#4f8ef7' },
          { key: 'approved' as const, label: t.aiRequestsPage.filterApproved, value: approvedCount, color: '#26BD97' },
          { key: 'rejected' as const, label: t.aiRequestsPage.filterRejected, value: rejectedCount, color: '#f87171' },
        ].map(card => (
          <button
            key={card.key}
            onClick={() => setFilter(card.key)}
            className="bg-[#161922] border rounded-xl px-4 py-3 flex items-center gap-3 text-left transition-all"
            style={{ borderColor: filter === card.key ? card.color : '#2a2f3d' }}
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 text-sm font-bold"
              style={{ background: `${card.color}1a`, color: card.color }}>
              {card.value}
            </div>
            <div className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{card.label}</div>
          </button>
        ))}
      </div>

      <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#2a2f3d]">
              <th className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280] whitespace-nowrap">{t.dashboard.colDate}</th>
              <th className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280] whitespace-nowrap">{t.dashboard.colType}</th>
              <th className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280] whitespace-nowrap">{t.aiRequestsPage.colCustomer}</th>
              <th className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280]">{t.aiRequestsPage.colSummary}</th>
              <th className="text-left text-[10px] font-bold uppercase tracking-wider px-3 py-2.5 text-[#6b7280] whitespace-nowrap">{t.dashboard.colStatus}</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="text-center py-10 text-[#6b7280] text-xs">{t.aiRequestsPage.loading}</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={6} className="text-center py-10 text-[#6b7280] text-xs">{filter === 'all' ? t.aiRequestsPage.noRequestsYet : t.aiRequestsPage.noRequestsWithStatus(STATUS_LABELS[filter] || filter)}</td></tr>
            ) : filtered.map(r => {
              const color = STATUS_COLORS[r.status] || '#6b7280'
              // Still being worked: pending (untouched) or in_progress (contacted).
              const isPending = r.status === 'pending' || r.status === 'in_progress'
              return (
                <tr
                  key={r.id}
                  className="border-b border-[#2a2f3d]/50 hover:bg-white/[0.04] transition-colors cursor-pointer"
                  onClick={() => setSelected(r)}
                >
                  <td className="px-3 py-2.5 text-xs text-[#9ca3af] whitespace-nowrap">
                    {formatDateTime(r.createdAt)}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[#e8eaf0] whitespace-nowrap">{TYPE_LABELS[r.type] || r.type}</td>
                  <td className="px-3 py-2.5 text-xs text-[#9ca3af] whitespace-nowrap">
                    <div className="text-[#e8eaf0] font-medium">{r.callerName || '—'}</div>
                    <div>{r.callerPhone || ''}</div>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[#6b7280] max-w-xs truncate">{r.summary}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full capitalize" style={{ backgroundColor: `${color}20`, color }}>
                      {STATUS_LABELS[r.status] || r.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <button
                        title={t.aiRequestsPage.viewAction}
                        onClick={e => { e.stopPropagation(); setSelected(r) }}
                        className="text-[#6b7280] hover:text-[#4f8ef7] transition-colors"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        title={isPending ? t.aiRequestsPage.editAction : t.aiRequestsPage.editDisabledHint}
                        disabled={!isPending}
                        onClick={e => { e.stopPropagation(); if (isPending) setSelected(r) }}
                        className={isPending ? 'text-[#6b7280] hover:text-[#26BD97] transition-colors' : 'text-[#3a3f4d] cursor-not-allowed'}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        title={t.aiRequestsPage.deleteAction}
                        onClick={e => { e.stopPropagation(); handleDelete(r.id) }}
                        className="text-[#6b7280] hover:text-[#f87171] transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <AiRequestModal
        request={selected}
        onClose={() => setSelected(null)}
        onResolve={handleResolve}
        onSetStatus={handleSetStatus}
      />
      </>}
    </div>
  )
}
