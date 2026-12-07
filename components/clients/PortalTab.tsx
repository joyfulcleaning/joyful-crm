'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Plus, Pencil, Send, Ban, RotateCcw, X, Copy, Check, Star, Search, Building2 } from 'lucide-react'
import ErrorBanner from '@/components/ErrorBanner'
import ConfirmModal from '@/components/modals/ConfirmModal'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { useI18n } from '@/lib/i18n'

// Clients → Portal: invite / edit / disable Client Portal users, assign their
// properties, and turn completion-photo access on per property. Admin only
// (the /api/portal-users and /api/portal-access routes enforce it too).

type PortalUserRow = {
  id: string
  name: string
  role: string | null
  email: string
  phone: string | null
  status: 'invited' | 'active' | 'disabled'
  inviteExpiresAt: string | null
  lastLoginAt: string | null
  createdAt: string
  invitedBy: { name: string } | null
  clients: { clientId: string; isPrimary: boolean; client: { name: string; propertyCode: string | null } }[]
}

type PropertyRow = {
  id: string
  name: string
  type: 'residential' | 'commercial'
  propertyCode: string | null
  portalPhotoAccess: boolean
  management: { name: string } | null
}

type InviteResult = { email: string; inviteLink: string; emailSent: boolean }

const inputCls =
  'w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]'
const labelCls = 'block text-[11px] font-semibold text-[var(--muted2)] uppercase tracking-wide mb-1'

function displayStatus(u: PortalUserRow): 'active' | 'invited' | 'inviteExpired' | 'disabled' {
  if (u.status === 'invited' && u.inviteExpiresAt && new Date(u.inviteExpiresAt).getTime() <= Date.now()) return 'inviteExpired'
  return u.status
}

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  active: { bg: 'rgba(56,217,169,0.14)', fg: '#38d9a9' },
  invited: { bg: 'rgba(132,120,212,0.16)', fg: '#8478D4' },
  inviteExpired: { bg: 'rgba(245,158,11,0.15)', fg: '#f59e0b' },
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
  const [invite, setInvite] = useState<InviteResult | null>(null)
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

  async function resendInvite(u: PortalUserRow) {
    setBusyId(u.id); setActionError(null)
    try {
      const data = await fetchJsonOrThrow(`/api/portal-users/${u.id}/invite`, { method: 'POST' })
      setInvite({ email: u.email, inviteLink: data.inviteLink, emailSent: data.emailSent })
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
            <Plus size={15} /> {P.invite}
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
                  const label = { active: P.statusActive, invited: P.statusInvited, inviteExpired: P.statusInviteExpired, disabled: P.statusDisabled }[st]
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
                          {u.status === 'invited' && (
                            <IconBtn title={P.resendInvite} onClick={() => resendInvite(u)} disabled={busy}><Send size={14} /></IconBtn>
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
            if (result) setInvite(result)
            load()
          }}
        />
      )}

      {invite && <InviteLinkModal invite={invite} onClose={() => setInvite(null)} />}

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

function PortalUserModal({ user, properties, onClose, onSaved }: {
  user: PortalUserRow | null
  properties: PropertyRow[]
  onClose: () => void
  onSaved: (invite: InviteResult | null) => void
}) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const [name, setName] = useState(user?.name ?? '')
  const [role, setRole] = useState(user?.role ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [selected, setSelected] = useState<string[]>(user?.clients.map(c => c.clientId) ?? [])
  const [primary, setPrimary] = useState<string | null>(user?.clients.find(c => c.isPrimary)?.clientId ?? null)
  const [sendInvite, setSendInvite] = useState(true)
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Commercial properties first — portal users are property staff.
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return properties
      .filter(p => !needle || p.name.toLowerCase().includes(needle) || (p.propertyCode ?? '').includes(needle) || (p.management?.name ?? '').toLowerCase().includes(needle))
      .sort((a, b) => Number(b.type === 'commercial') - Number(a.type === 'commercial') || a.name.localeCompare(b.name))
  }, [properties, q])

  const effectivePrimary = primary && selected.includes(primary) ? primary : selected[0] ?? null

  function toggle(id: string) {
    setSelected(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]))
  }

  async function save() {
    setError(null)
    if (!name.trim() || !email.trim()) { setError(`${P.name} / ${P.email}`); return }
    if (selected.length === 0) { setError(P.propertiesHint); return }
    setSaving(true)
    try {
      const payload = {
        name, role: role || null, email, phone: phone || null,
        clientIds: selected, primaryClientId: effectivePrimary,
        ...(user ? {} : { sendInvite }),
      }
      const data = await fetchJsonOrThrow(user ? `/api/portal-users/${user.id}` : '/api/portal-users', {
        method: user ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      onSaved(!user && data?.inviteLink ? { email: data.user?.email ?? email, inviteLink: data.inviteLink, emailSent: !!data.emailSent } : null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} />
      <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-[0_32px_100px_rgba(0,0,0,0.6)]">
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <div className="text-sm font-bold text-[var(--text)]">{user ? P.modalEditTitle : P.modalNewTitle}</div>
          <button onClick={onClose} aria-label={P.close} className="text-[var(--muted)] hover:text-[var(--text)]"><X size={16} /></button>
        </div>
        <div className="px-6 pb-4 overflow-y-auto space-y-3">
          {error && <div className="text-xs text-[var(--danger)] bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.3)] rounded-lg px-3 py-2">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls}>{P.name} *</label>
              <input className={inputCls} value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls}>{P.role}</label>
              <input className={inputCls} value={role} placeholder={P.rolePlaceholder} onChange={e => setRole(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls}>{P.email} *</label>
              <input className={inputCls} type="email" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={labelCls}>{P.phone}</label>
              <input className={inputCls} type="tel" value={phone} onChange={e => setPhone(e.target.value)} />
            </div>
          </div>

          <div>
            <label className={labelCls}>{P.properties} *</label>
            <p className="text-[11px] text-[var(--muted)] mb-2">{P.propertiesHint}</p>
            <div className="relative mb-2">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input className={inputCls + ' pl-8'} value={q} placeholder={P.searchProperties} onChange={e => setQ(e.target.value)} />
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--border)] divide-y divide-[var(--border)]">
              {options.map(p => {
                const on = selected.includes(p.id)
                const isPrimary = on && effectivePrimary === p.id
                return (
                  <div key={p.id} className={`flex items-center gap-2 px-3 py-2 ${on ? 'bg-[var(--surface2)]' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(p.id)} className="accent-[var(--accent)]" id={`pp-${p.id}`} />
                    <label htmlFor={`pp-${p.id}`} className="flex-1 min-w-0 cursor-pointer">
                      <div className="text-sm text-[var(--text)] truncate">{p.name}</div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {[p.propertyCode && `#${p.propertyCode}`, p.management?.name, p.type === 'residential' ? 'Residential' : null].filter(Boolean).join(' · ')}
                      </div>
                    </label>
                    {on && (
                      <button type="button" onClick={() => setPrimary(p.id)}
                        className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${isPrimary ? 'border-[var(--warn)] text-[var(--warn)]' : 'border-[var(--border2)] text-[var(--muted2)] hover:text-[var(--text)]'}`}>
                        <Star size={10} fill={isPrimary ? 'currentColor' : 'none'} />{isPrimary ? P.primary : P.makePrimary}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {!user && (
            <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
              <input type="checkbox" checked={sendInvite} onChange={e => setSendInvite(e.target.checked)} className="accent-[var(--accent)]" />
              {P.sendInviteNow}
            </label>
          )}
        </div>
        <div className="flex gap-3 px-6 py-4 border-t border-[var(--border)]">
          <button onClick={onClose}
            className="flex-1 py-2 rounded-lg text-xs font-semibold border border-[var(--border)] text-[var(--muted2)] hover:text-[var(--text)] transition-all">
            {P.cancel}
          </button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2 rounded-lg text-xs font-bold text-white bg-[var(--accent)] hover:opacity-90 disabled:opacity-60 transition-all">
            {saving ? P.saving : user ? P.save : P.invite}
          </button>
        </div>
      </div>
    </div>
  )
}

function InviteLinkModal({ invite, onClose }: { invite: InviteResult; onClose: () => void }) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(invite.inviteLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard blocked — the link is selectable */ }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} />
      <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-6 shadow-[0_32px_100px_rgba(0,0,0,0.6)]">
        <div className="text-sm font-bold text-[var(--text)] mb-2">{P.inviteLinkTitle}</div>
        <p className={`text-xs mb-3 ${invite.emailSent ? 'text-[var(--muted2)]' : 'text-[var(--warn)]'}`}>
          {invite.emailSent ? P.inviteSent(invite.email) : P.inviteNotSent}
        </p>
        <div className="flex gap-2">
          <input readOnly value={invite.inviteLink} onFocus={e => e.currentTarget.select()} className={inputCls + ' text-xs font-mono'} />
          <button onClick={copy} className="flex items-center gap-1 px-3 rounded-lg text-xs font-semibold border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)]">
            {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? P.copied : P.copy}
          </button>
        </div>
        <button onClick={onClose} className="mt-5 w-full py-2 rounded-lg text-xs font-bold text-white bg-[var(--accent)] hover:opacity-90">{P.close}</button>
      </div>
    </div>
  )
}
