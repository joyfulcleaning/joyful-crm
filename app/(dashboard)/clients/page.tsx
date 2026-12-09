'use client'

import { useState, useEffect, useRef } from 'react'
import { Plus, Home, Layers, Pencil, Trash2, Users, LayoutGrid, Table2, KeyRound } from 'lucide-react'
import { useSession } from 'next-auth/react'
import ClientsTab from '@/components/clients/ClientsTab'
import PortalTab from '@/components/clients/PortalTab'
import ClientProfile from '@/components/clients/ClientProfile'
import ManagementModal, { PRICE_FIELDS } from '@/components/modals/ManagementModal'
import ConfirmModal from '@/components/modals/ConfirmModal'
import ErrorBanner from '@/components/ErrorBanner'
import ViewSwitcher, { usePersistentChoice } from '@/components/ui/ViewSwitcher'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { useI18n } from '@/lib/i18n'

const MGMT_VIEWS = ['cards', 'table'] as const

// ─── Management Tab ───────────────────────────────────────────────────────────
function ManagementTab() {
  const { t } = useI18n()
  const [mView, setMView] = usePersistentChoice<typeof MGMT_VIEWS[number]>('management-view', MGMT_VIEWS, 'cards')
  const [managements, setManagements] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<any>(null)
  const [deleteTarget, setDeleteTarget] = useState<any>(null)
  const [deleting, setDeleting] = useState(false)

  function loadManagements() {
    fetchJsonOrThrow('/api/management')
      .then(data => { setManagements(Array.isArray(data) ? data : []); setLoadError(null); setLoading(false) })
      .catch((err) => { setLoadError(err.message || t.clientsPage.loadManagementError); setLoading(false) })
  }

  useEffect(() => { loadManagements() }, [])

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    await fetch(`/api/management/${deleteTarget.id}`, { method: 'DELETE' })
    setDeleteTarget(null)
    setDeleting(false)
    loadManagements()
  }

  return (
    <div className="space-y-4">
      {loadError && <ErrorBanner message={loadError} onRetry={loadManagements} />}
      <div className="flex items-center justify-between">
        <ViewSwitcher
          value={mView}
          onChange={setMView}
          options={[
            { key: 'cards', label: t.views.cards, icon: <LayoutGrid size={13} /> },
            { key: 'table', label: t.views.table, icon: <Table2 size={13} /> },
          ]}
        />
        <button
          onClick={() => { setEditing(null); setModalOpen(true) }}
          className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-sm font-semibold rounded-lg transition-all">
          <Plus size={15} />
          {t.clientsPage.newManagement}
        </button>
      </div>

      {loading ? (
        <div className="text-center py-10 text-[var(--muted)] text-xs">{t.clientsPage.loading}</div>
      ) : managements.length === 0 ? (
        <div className="text-center py-16 text-[var(--muted)]">
          <Layers size={32} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-semibold">{t.clientsPage.noManagementsTitle}</p>
          <p className="text-xs mt-1">{t.clientsPage.noManagementsHint}</p>
        </div>
      ) : mView === 'table' ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="bg-[var(--surface2)] border-b border-[var(--border)]">
                {[t.views.mgmtCols.name, t.views.mgmtCols.clients, t.views.mgmtCols.conditions, t.views.mgmtCols.notes, ''].map((h, i) => (
                  <th key={i} className="px-4 py-2.5 text-left text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {managements.map(mgmt => {
                const active = PRICE_FIELDS.filter(f =>
                  mgmt.priceConditions?.[f.key]?.active && mgmt.priceConditions?.[f.key]?.value
                )
                return (
                  <tr key={mgmt.id} className="border-b border-[var(--border)]/50 last:border-0 hover:bg-[rgba(74,63,176,0.04)] align-top">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Layers size={13} className="text-[var(--accent)]" />
                        <span className="text-xs font-bold text-[var(--text)]">{mgmt.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--text)] font-mono">{mgmt._count?.clients ?? 0}</td>
                    <td className="px-4 py-3">
                      {active.length === 0 ? <span className="text-xs text-[var(--muted)]">—</span> : (
                        <div className="flex flex-wrap gap-1">
                          {active.map(field => {
                            const cond = mgmt.priceConditions[field.key]
                            return (
                              <span key={field.key} className="px-1.5 py-0.5 rounded bg-[rgba(74,63,176,0.08)] text-[10px] whitespace-nowrap">
                                <span className="text-[var(--muted)]">{field.label} </span>
                                <span className="font-bold text-[#38d9a9]">{field.hasFreq && cond.frequency ? `${cond.frequency} ` : ''}${cond.value}</span>
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-[var(--muted)] max-w-[260px]">{mgmt.notes || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => { setEditing(mgmt); setModalOpen(true) }}
                          title={t.clientsPage.edit}
                          className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(mgmt)}
                          title={t.clientsPage.delete}
                          className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[#f87171] transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {managements.map(mgmt => {
            const active = PRICE_FIELDS.filter(f =>
              mgmt.priceConditions?.[f.key]?.active && mgmt.priceConditions?.[f.key]?.value
            )
            return (
              <div key={mgmt.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden hover:border-[var(--accent)] transition-all">
                {/* Header row */}
                <div className="flex items-center justify-between px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[rgba(74,63,176,0.12)] flex items-center justify-center">
                      <Layers size={16} className="text-[var(--accent)]" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[var(--text)]">{mgmt.name}</div>
                      <div className="flex items-center gap-3 mt-0.5">
                        <span className="text-[10px] text-[var(--muted)]">
                          {t.clientsPage.activeConditionsCount(active.length)}
                        </span>
                        {mgmt._count?.clients > 0 && (
                          <>
                            <span className="text-[var(--border)]">·</span>
                            <span className="flex items-center gap-1 text-[10px] text-[var(--muted)]">
                              <Users size={9} />
                              {t.clientsPage.clientsCount(mgmt._count.clients)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setEditing(mgmt); setModalOpen(true) }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all"
                    >
                      <Pencil size={12} /> {t.clientsPage.edit}
                    </button>
                    <button
                      onClick={() => setDeleteTarget(mgmt)}
                      className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-[#f87171] hover:border-[rgba(248,113,113,0.4)] transition-all"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Price conditions grid */}
                {active.length > 0 && (
                  <div className="border-t border-[var(--border)] px-5 py-3">
                    <div className="flex flex-wrap gap-2">
                      {active.map(field => {
                        const cond = mgmt.priceConditions[field.key]
                        const display = field.hasFreq && cond.frequency
                          ? `${cond.frequency} $${cond.value}`
                          : `$${cond.value}`
                        return (
                          <div key={field.key}
                            className="px-2.5 py-1 bg-[rgba(74,63,176,0.08)] border border-[rgba(74,63,176,0.2)] rounded-lg flex items-center gap-1.5">
                            <span className="text-[10px] text-[var(--muted)]">{field.label}</span>
                            <span className="text-xs font-bold text-[#38d9a9]">{display}</span>
                          </div>
                        )
                      })}
                    </div>
                    {mgmt.notes && (
                      <p className="text-[10px] text-[var(--muted)] mt-2">{mgmt.notes}</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ManagementModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null) }}
        onSuccess={() => { setModalOpen(false); setEditing(null); loadManagements() }}
        management={editing}
      />
      <ConfirmModal
        open={!!deleteTarget}
        title={t.clientsPage.deleteManagementTitle}
        message={t.clientsPage.deleteManagementMessage(deleteTarget?.name)}
        confirmLabel={deleting ? t.clientsPage.deleting : t.clientsPage.delete}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        danger
      />
    </div>
  )
}

// ─── Which client's profile is open, kept in the URL ──────────────────────────
// /clients?client=<id>. Native pushState / replaceState (synced with the Next
// router) change the address without leaving the page, so the list stays
// mounted underneath; the browser's back button closes the profile and a
// refresh or a shared link opens it again.
function useClientInUrl() {
  const [clientId, setClientId] = useState<string | null>(null)
  // True when this page added the profile's history entry, so "back" can
  // simply step back to the list.
  const pushed = useRef(false)
  useEffect(() => {
    const read = () => setClientId(new URLSearchParams(window.location.search).get('client'))
    queueMicrotask(read)
    window.addEventListener('popstate', read)
    return () => window.removeEventListener('popstate', read)
  }, [])
  const url = (id: string | null) => (id ? `/clients?client=${encodeURIComponent(id)}` : '/clients')
  return {
    clientId,
    open(id: string) { window.history.pushState(null, '', url(id)); pushed.current = true; setClientId(id) },
    swap(id: string) { window.history.replaceState(null, '', url(id)); setClientId(id) },
    close() {
      if (pushed.current) { pushed.current = false; window.history.back(); return }
      window.history.replaceState(null, '', url(null))
      setClientId(null)
    },
  }
}

// A client as /api/clients lists it: the record plus its service dates.
type ClientRow = NonNullable<React.ComponentProps<typeof ClientProfile>['initial']>

// The dashboard's scrolling area (see app/(dashboard)/layout.tsx).
const scroller = () => document.querySelector('main')

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function ClientsPage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'clients' | 'management' | 'portal'>('clients')
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === 'admin'

  const profile = useClientInUrl()
  const [clients, setClients] = useState<ClientRow[]>([])
  const [navIds, setNavIds] = useState<string[]>([])
  const [reloadSignal, setReloadSignal] = useState(0)
  const listScroll = useRef(0)
  const open = profile.clientId

  // A profile always sits on the Clients tab, whose list stays mounted below it.
  useEffect(() => { if (open && tab !== 'clients') queueMicrotask(() => setTab('clients')) }, [open, tab])

  // Opening: remember where the list was scrolled and start the profile at the
  // top. Closing: put the list back where it was.
  const wasOpen = useRef(false)
  useEffect(() => {
    const el = scroller()
    if (open && !wasOpen.current) { if (el) el.scrollTop = 0 }
    if (!open && wasOpen.current) requestAnimationFrame(() => { const m = scroller(); if (m) m.scrollTop = listScroll.current })
    wasOpen.current = !!open
  }, [open])

  function openFromList(client: { id: string }, orderIds: string[]) {
    listScroll.current = scroller()?.scrollTop ?? 0
    setNavIds(orderIds)
    profile.open(client.id)
  }

  const initial = open ? clients.find(c => c.id === open) ?? null : null
  // Opened from a link or a refresh: previous / next walk every client by name.
  const order = navIds.length && open && navIds.includes(open) ? navIds : clients.map(c => c.id)

  return (
    <>
    {open && (
      <ClientProfile
        key={open}
        id={open}
        initial={initial}
        navIds={order}
        onBack={profile.close}
        onSelect={id => { profile.swap(id); scroller()?.scrollTo({ top: 0 }) }}
        onChanged={() => setReloadSignal(n => n + 1)}
      />
    )}
    <div className={open ? 'hidden' : 'space-y-4'}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-[var(--text)]">{t.nav.clients}</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">{t.clientsPage.subtitle}</p>
        </div>
        {/* Tab switcher */}
        <div className="flex items-center bg-[var(--surface2)] border border-[var(--border)] rounded-xl p-1 gap-1">
          <button
            onClick={() => setTab('clients')}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              tab === 'clients'
                ? 'bg-[var(--accent)] text-white shadow'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Home size={12} /> {t.nav.clients}
          </button>
          <button
            onClick={() => setTab('management')}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              tab === 'management'
                ? 'bg-[var(--accent)] text-white shadow'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Layers size={12} /> {t.clientsPage.managementTab}
          </button>
          {isAdmin && (
            <button
              onClick={() => setTab('portal')}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                tab === 'portal'
                  ? 'bg-[var(--accent)] text-white shadow'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <KeyRound size={12} /> {t.portalAdmin.tab}
            </button>
          )}
        </div>
      </div>

      {tab === 'clients'
        ? <ClientsTab onOpen={openFromList} onLoaded={setClients} reloadSignal={reloadSignal} />
        : tab === 'management' ? <ManagementTab /> : <PortalTab />}
    </div>
    </>
  )
}
