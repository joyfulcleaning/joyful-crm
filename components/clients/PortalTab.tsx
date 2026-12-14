'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Plus, Pencil, KeyRound, Ban, RotateCcw, Star, Building2 } from 'lucide-react'
import ErrorBanner from '@/components/ErrorBanner'
import ConfirmModal from '@/components/modals/ConfirmModal'
import TempPasswordModal, { TempPasswordResult } from './TempPasswordModal'
import PortalUserModal, { type PortalUserRow, type PropertyRow } from './PortalUserModal'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { useI18n } from '@/lib/i18n'

// Clients → Portal: everyone with Client Portal access across properties —
// add / edit / reset password / disable, assign properties, and turn
// completion-photo access on per property. Nothing here sends email. Admin only
// (the /api/portal-users and /api/portal-access routes enforce it too).

function displayStatus(u: PortalUserRow): 'active' | 'mustChange' | 'disabled' {
  if (u.status === 'disabled') return 'disabled'
  return u.mustChangePassword ? 'mustChange' : 'active'
}

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  active: { bg: 'rgba(56,217,169,0.14)', fg: '#38d9a9' },
  mustChange: { bg: 'rgba(245,158,11,0.15)', fg: '#f59e0b' },
  disabled: { bg: 'rgba(248,113,113,0.14)', fg: '#f87171' },
}

export default function PortalTab() {
  const { t, lang } = useI18n()
  const P = t.portalAdmin
  const { data: session, status: sessionStatus } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === 'admin'

  const [users, setUsers] = useState<PortalUserRow[]>([])
  const [properties, setProperties] = useState<PropertyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editing, setEditing] = useState<PortalUserRow | 'new' | null>(null)
  const [temp, setTemp] = useState<TempPasswordResult | null>(null)
  const [resetTarget, setResetTarget] = useState<PortalUserRow | null>(null)
  const [disableTarget, setDisableTarget] = useState<PortalUserRow | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [photoScope, setPhotoScope] = useState<'withUsers' | 'all'>('withUsers')

  function load() {
    fetchJsonOrThrow('/api/portal-users')
      .then(data => {
        setUsers(Array.isArray(data?.users) ? data.users : [])
        setProperties(Array.isArray(data?.properties) ? data.properties : [])
        setLoadError(null)
        setLoading(false)
      })
      .catch(err => { setLoadError(err.message || P.loadError); setLoading(false) })
  }

  // Non-admins never load anything — the render below shows them a notice.
  useEffect(() => {
    if (isAdmin) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
    [lang],
  )

  async function resetPassword(u: PortalUserRow) {
    setBusyId(u.id); setActionError(null)
    try {
      const data = await fetchJsonOrThrow(`/api/portal-users/${u.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      setTemp({ email: u.email, temporaryPassword: data.temporaryPassword })
      load()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
    setBusyId(null)
  }

  async function setStatus(u: PortalUserRow, status: 'active' | 'disabled') {
    setBusyId(u.id); setActionError(null)
    try {
      await fetchJsonOrThrow(`/api/portal-users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      load()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
    setBusyId(null)
  }

  async function togglePhotos(p: PropertyRow) {
    setBusyId(p.id); setActionError(null)
    try {
      await fetchJsonOrThrow(`/api/portal-access/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoAccess: !p.portalPhotoAccess }),
      })
      setProperties(ps => ps.map(x => (x.id === p.id ? { ...x, portalPhotoAccess: !p.portalPhotoAccess } : x)))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
    setBusyId(null)
  }

  if (sessionStatus === 'loading' || (isAdmin && loading)) {
    return <div className="text-sm text-[var(--muted)] py-10 text-center">{t.clientsPage.loading}</div>
  }
  if (!isAdmin) {
    return <div className="text-sm text-[var(--muted)] py-10 text-center">{P.adminOnly}</div>
  }

  const assignedIds = new Set(users.flatMap(u => u.clients.map(c => c.clientId)))
  const photoRows = photoScope === 'withUsers'
    ? properties.filter(p => assignedIds.has(p.id) || p.portalPhotoAccess)
    : properties

  return (
    <div className="space-y-5">
      {loadError && <ErrorBanner message={loadError} onRetry={load} />}
      {actionError && <ErrorBanner message={actionError} />}

      {/* Users */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">{P.title}</h2>
            <p className="text-xs text-[var(--muted)] mt-0.5 max-w-2xl">{P.subtitle}</p>
          </div>
          <button
            onClick={() => setEditing('new')}
            className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-sm font-semibold rounded-lg transition-all flex-shrink-0">
            <Plus size={15} /> {P.add}
          </button>
        </div>

        {users.length === 0 ? (
          <div className="text-center py-10">
            <div className="text-sm font-semibold text-[var(--text)]">{P.empty}</div>
            <div className="text-xs text-[var(--muted)] mt-1">{P.emptyHint}</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="py-2 pr-4 font-semibold">{P.colUser}</th>
                  <th className="py-2 pr-4 font-semibold">{P.colProperties}</th>
                  <th className="py-2 pr-4 font-semibold">{P.colStatus}</th>
                  <th className="py-2 pr-4 font-semibold">{P.colLastLogin}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {users.map(u => {
                  const st = displayStatus(u)
                  const label = { active: P.statusActive, mustChange: P.statusMustChange, disabled: P.statusDisabled }[st]
                  const busy = busyId === u.id
                  return (
                    <tr key={u.id} className="border-b border-[var(--border)] last:border-0 align-top">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[var(--text)]">{u.name}</div>
                        <div className="text-xs text-[var(--muted)]">{[u.role, u.email].filter(Boolean).join(' · ')}</div>
                        {u.phone && <div className="text-xs text-[var(--muted)]">{u.phone}</div>}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {u.clients.map(c => (
                            <span key={c.clientId} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)]">
                              {c.isPrimary && <Star size={10} className="text-[var(--warn)]" fill="currentColor" />}
                              {c.client.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: STATUS_STYLE[st].bg, color: STATUS_STYLE[st].fg }}>
                          {label}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[var(--muted2)] whitespace-nowrap">
                        {u.lastLoginAt ? dateFmt.format(new Date(u.lastLoginAt)) : P.never}
                      </td>
                      <td className="py-3">
                        <div className="flex items-center justify-end gap-1">
                          <IconBtn title={P.edit} onClick={() => setEditing(u)} disabled={busy}><Pencil size={14} /></IconBtn>
                          {u.status !== 'disabled' && (
                            <IconBtn title={P.resetPassword} onClick={() => setResetTarget(u)} disabled={busy}><KeyRound size={14} /></IconBtn>
                          )}
                          {u.status === 'disabled' ? (
                            <IconBtn title={P.enable} onClick={() => setStatus(u, 'active')} disabled={busy}><RotateCcw size={14} /></IconBtn>
                          ) : (
                            <IconBtn title={P.disable} onClick={() => setDisableTarget(u)} disabled={busy} danger><Ban size={14} /></IconBtn>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Photo access */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">{P.photosTitle}</h2>
            <p className="text-xs text-[var(--muted)] mt-0.5">{P.photosSubtitle}</p>
          </div>
          <div className="flex items-center bg-[var(--surface2)] border border-[var(--border)] rounded-xl p-1 gap-1 flex-shrink-0">
            {(['withUsers', 'all'] as const).map(k => (
              <button key={k} onClick={() => setPhotoScope(k)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${photoScope === k ? 'bg-[var(--accent)] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}>
                {k === 'withUsers' ? P.onlyWithUsers : P.allProperties}
              </button>
            ))}
          </div>
        </div>
        {photoRows.length === 0 ? (
          <div className="text-xs text-[var(--muted)] py-4 text-center">{P.emptyHint}</div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {photoRows.map(p => (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)]">
                <Building2 size={15} className="text-[var(--muted)] flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-[var(--text)] truncate">{p.name}</div>
                  <div className="text-[11px] text-[var(--muted)]">{p.portalPhotoAccess ? P.photosOn : P.photosOff}</div>
                </div>
                <button
                  role="switch"
                  aria-checked={p.portalPhotoAccess}
                  aria-label={p.name}
                  disabled={busyId === p.id}
                  onClick={() => togglePhotos(p)}
                  className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 ${p.portalPhotoAccess ? 'bg-[var(--accent)]' : 'bg-[var(--border2)]'}`}>
                  <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${p.portalPhotoAccess ? 'translate-x-4' : ''}`} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && (
        <PortalUserModal
          user={editing === 'new' ? null : editing}
          properties={properties}
          onClose={() => setEditing(null)}
          onSaved={(result) => {
            setEditing(null)
            if (result) setTemp(result)
            load()
          }}
        />
      )}

      {temp && <TempPasswordModal result={temp} onClose={() => setTemp(null)} />}

      <ConfirmModal
        open={!!resetTarget}
        title={P.resetTitle}
        message={P.resetMessage(resetTarget?.name ?? '')}
        confirmLabel={P.resetPassword}
        onConfirm={() => { const u = resetTarget!; setResetTarget(null); resetPassword(u) }}
        onCancel={() => setResetTarget(null)}
        danger={false}
      />

      <ConfirmModal
        open={!!disableTarget}
        title={P.disableTitle}
        message={P.disableMessage(disableTarget?.name ?? '')}
        confirmLabel={P.disable}
        onConfirm={() => { const u = disableTarget!; setDisableTarget(null); setStatus(u, 'disabled') }}
        onCancel={() => setDisableTarget(null)}
        danger
      />
    </div>
  )
}

function IconBtn({ children, title, onClick, disabled, danger }: {
  children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean; danger?: boolean
}) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className={`p-1.5 rounded-lg border border-transparent text-[var(--muted2)] transition-all disabled:opacity-40 ${danger ? 'hover:text-[var(--danger)] hover:border-[var(--danger)]' : 'hover:text-[var(--text)] hover:border-[var(--border2)]'}`}>
      {children}
    </button>
  )
}
