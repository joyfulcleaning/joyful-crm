'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react'
import ConfirmModal from '@/components/modals/ConfirmModal'
import TempPasswordModal, { TempPasswordResult } from './TempPasswordModal'
import PortalUserModal, { type PortalUserRow, type PropertyRow } from './PortalUserModal'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { useI18n } from '@/lib/i18n'

// "Client Portal access" section of a client's profile (admins only): who from
// this property can sign in — name, work email (their login), work phone —
// plus a temporary password Joyful hands over. Saves on its own, independent
// of the profile's Edit / Save. One account can cover several properties:
// typing a name or email that already has access suggests adding that account
// here, the row names the person's other properties, and Edit opens the full
// editor (every property, which one is primary).

type Access = {
  id: string
  name: string
  role: string | null
  email: string
  phone: string | null
  status: 'active' | 'disabled'
  mustChangePassword: boolean
  lastLoginAt: string | null
  clients: { clientId: string; isPrimary: boolean; client: { name: string } }[]
}

const inputCls =
  'w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] transition-colors'
const labelCls = 'text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5'

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err))

export default function ClientPortalAccess({ clientId, onOpenClient }: { clientId: string; onOpenClient?: (id: string) => void }) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === 'admin'

  const [people, setPeople] = useState<Access[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState<{ id: string | null; name: string; role: string; email: string; phone: string; temp: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [temp, setTemp] = useState<TempPasswordResult | null>(null)
  const [resetTarget, setResetTarget] = useState<Access | null>(null)
  const [removeTarget, setRemoveTarget] = useState<Access | null>(null)
  // Every portal account and property, for the suggestions and the editor.
  const [directory, setDirectory] = useState<{ users: PortalUserRow[]; properties: PropertyRow[] } | null>(null)
  const [editing, setEditing] = useState<PortalUserRow | null>(null)

  function load() {
    fetchJsonOrThrow(`/api/portal-users?clientId=${encodeURIComponent(clientId)}`)
      .then(data => { setPeople(Array.isArray(data?.users) ? data.users : []); setError(null) })
      .catch(err => setError(errMsg(err) || P.loadError))
    fetchJsonOrThrow('/api/portal-users')
      .then(data => setDirectory({ users: Array.isArray(data?.users) ? data.users : [], properties: Array.isArray(data?.properties) ? data.properties : [] }))
      .catch(() => setDirectory(null))
  }

  // Accounts that already exist elsewhere and match what's being typed.
  const matches = useMemo(() => {
    if (!form || form.id || !directory) return []
    const email = form.email.trim().toLowerCase()
    const name = form.name.trim().toLowerCase()
    if (email.length < 3 && name.length < 3) return []
    return directory.users
      .filter(u => u.status !== 'disabled' && !u.clients.some(c => c.clientId === clientId))
      .filter(u => (email.length >= 3 && u.email.toLowerCase().includes(email)) || (name.length >= 3 && u.name.toLowerCase().includes(name)))
      .slice(0, 5)
  }, [form, directory, clientId])

  useEffect(() => {
    if (isAdmin) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, clientId])

  if (!isAdmin) return null

  // Same POST as a new person: an email that already has an account gets this
  // property added, keeping the password.
  async function addExisting(u: PortalUserRow) {
    setSaving(true); setError(null); setNotice(null)
    try {
      const data = await fetchJsonOrThrow('/api/portal-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: u.name, role: u.role, email: u.email, phone: u.phone, clientIds: [clientId], primaryClientId: clientId }),
      })
      setNotice(P.linkedExisting(data?.user?.email ?? u.email))
      setForm(null)
      load()
    } catch (err) {
      setError(errMsg(err))
    }
    setSaving(false)
  }

  async function save() {
    if (!form) return
    setSaving(true); setError(null); setNotice(null)
    try {
      const data = await fetchJsonOrThrow('/api/portal-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name, role: form.role || null, email: form.email, phone: form.phone || null,
          clientIds: [clientId], primaryClientId: clientId, temporaryPassword: form.temp || null,
        }),
      })
      if (data?.temporaryPassword) setTemp({ email: data.user?.email ?? form.email, temporaryPassword: data.temporaryPassword })
      else if (data?.linkedExisting) setNotice(P.linkedExisting(data.user?.email ?? form.email))
      setForm(null)
      load()
    } catch (err) {
      setError(errMsg(err))
    }
    setSaving(false)
  }

  async function resetPassword(p: Access) {
    setBusyId(p.id); setError(null); setNotice(null)
    try {
      const data = await fetchJsonOrThrow(`/api/portal-users/${p.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      setTemp({ email: p.email, temporaryPassword: data.temporaryPassword })
      load()
    } catch (err) {
      setError(errMsg(err))
    }
    setBusyId(null)
  }

  async function removeAccess(p: Access) {
    setBusyId(p.id); setError(null); setNotice(null)
    try {
      await fetchJsonOrThrow(`/api/portal-users/${p.id}/clients/${clientId}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(errMsg(err))
    }
    setBusyId(null)
  }

  return (
    <div className="border-t border-[var(--border)] pt-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider flex items-center gap-1.5">
            <KeyRound size={11} /> {P.sectionTitle}
          </div>
          <p className="text-[11px] text-[var(--muted)] mt-1">{P.sectionHint}</p>
        </div>
        {!form && (
          <button
            onClick={() => { setForm({ id: null, name: '', role: '', email: '', phone: '', temp: '' }); setNotice(null) }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--accent)] transition-all flex-shrink-0">
            <Plus size={12} /> {P.giveAccess}
          </button>
        )}
      </div>

      {error && <div className="text-xs text-[var(--danger)] bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.3)] rounded-lg px-3 py-2 mb-3">{error}</div>}
      {notice && <div className="text-xs text-[var(--accent2)] bg-[rgba(56,217,169,0.08)] border border-[rgba(56,217,169,0.3)] rounded-lg px-3 py-2 mb-3">{notice}</div>}

      {form && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4 mb-3 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>{P.name} *</label>
              <input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>{P.role}</label>
              <input className={inputCls} value={form.role} placeholder={P.rolePlaceholder} onChange={e => setForm({ ...form, role: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>{P.email} *</label>
              <input className={inputCls} type="email" autoComplete="off" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>{P.phone}</label>
              <input className={inputCls} type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
            </div>
            {!form.id && (
              <div className="col-span-2">
                <label className={labelCls}>{P.tempPassword}</label>
                <input className={inputCls + ' font-mono'} autoComplete="new-password" value={form.temp} onChange={e => setForm({ ...form, temp: e.target.value })} />
                <p className="text-[10px] text-[var(--muted)] mt-1">{P.tempPasswordHint}</p>
              </div>
            )}
          </div>
          {matches.length > 0 && (
            <div className="rounded-lg border border-[var(--accent)] bg-[var(--surface)] p-3 space-y-2">
              <p className="text-[11px] text-[var(--text)]">{P.existingMatches}</p>
              {matches.map(u => (
                <div key={u.id} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-[var(--text)] truncate">{u.name}{u.role && <span className="font-normal text-[var(--muted)]"> · {u.role}</span>}</div>
                    <div className="text-[11px] text-[var(--muted2)] truncate">{u.email} · {u.clients.map(c => c.client.name).join(', ')}</div>
                  </div>
                  <button type="button" onClick={() => addExisting(u)} disabled={saving}
                    className="flex-shrink-0 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-50">
                    {P.addToProperty}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setForm(null); setError(null) }}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--text)]">
              {P.cancel}
            </button>
            <button onClick={save} disabled={saving || !form.name.trim() || !form.email.trim()}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-50">
              {saving ? P.saving : P.save}
            </button>
          </div>
        </div>
      )}

      {people === null && !error && <div className="text-xs text-[var(--muted)]">{t.clientsPage.loading}</div>}
      {people !== null && people.length === 0 && !form && <div className="text-xs text-[var(--muted)]">{P.sectionEmpty}</div>}
      {people !== null && people.length > 0 && (
        <div className="space-y-2">
          {people.map(p => {
            const others = p.clients.filter(c => c.clientId !== clientId)
            const status = p.status === 'disabled' ? 'disabled' : p.mustChangePassword ? 'mustChange' : 'active'
            const statusLabel = { active: P.statusActive, mustChange: P.statusMustChange, disabled: P.statusDisabled }[status]
            const statusColor = { active: '#38d9a9', mustChange: '#f59e0b', disabled: '#f87171' }[status]
            return (
              <div key={p.id} className="flex items-start gap-3 rounded-xl border border-[var(--border)] px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {p.name}{p.role && <span className="font-normal text-[var(--muted)]"> · {p.role}</span>}
                  </div>
                  <div className="text-[11px] text-[var(--muted2)] break-all">{p.email}{p.phone ? ` · ${p.phone}` : ''}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-semibold" style={{ color: statusColor }}>● {statusLabel}</span>
                  </div>
                  {others.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1 text-[10px] text-[var(--muted)]">
                      <span>{P.alsoAt}</span>
                      {others.map(o => onOpenClient
                        ? <button key={o.clientId} type="button" onClick={() => onOpenClient(o.clientId)}
                            className="px-1.5 py-0.5 rounded-md border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors">
                            {o.isPrimary && '★ '}{o.client.name}
                          </button>
                        : <span key={o.clientId} className="px-1.5 py-0.5 rounded-md border border-[var(--border)] text-[var(--text)]">{o.isPrimary && '★ '}{o.client.name}</span>)}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <SmallBtn title={P.edit} disabled={busyId === p.id || !directory}
                    onClick={() => { setEditing(directory?.users.find(u => u.id === p.id) ?? null); setNotice(null); setForm(null) }}>
                    <Pencil size={12} />
                  </SmallBtn>
                  {p.status !== 'disabled' && (
                    <SmallBtn title={P.resetPassword} disabled={busyId === p.id} onClick={() => setResetTarget(p)}><KeyRound size={12} /></SmallBtn>
                  )}
                  <SmallBtn title={P.removeAccess} disabled={busyId === p.id} danger onClick={() => setRemoveTarget(p)}><Trash2 size={12} /></SmallBtn>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {temp && <TempPasswordModal result={temp} onClose={() => setTemp(null)} />}
      {editing && directory && (
        <PortalUserModal
          user={editing}
          properties={directory.properties}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
      <ConfirmModal
        open={!!resetTarget}
        title={P.resetTitle}
        message={P.resetMessage(resetTarget?.name ?? '')}
        confirmLabel={P.resetPassword}
        onConfirm={() => { const p = resetTarget!; setResetTarget(null); resetPassword(p) }}
        onCancel={() => setResetTarget(null)}
        danger={false}
      />
      <PortalSettings clientId={clientId} />

      <ConfirmModal
        open={!!removeTarget}
        title={P.removeTitle}
        message={P.removeMessage(removeTarget?.name ?? '')}
        confirmLabel={P.removeAccess}
        onConfirm={() => { const p = removeTarget!; setRemoveTarget(null); removeAccess(p) }}
        onCancel={() => setRemoveTarget(null)}
        danger
      />
    </div>
  )
}

// Per-property switches: completion photos and the day-before reminder emails.
type Settings = { portalPhotoAccess: boolean; portalReminders: boolean; portalCompletedEmails: boolean }
// API key → column it switches.
const FIELD = { photoAccess: 'portalPhotoAccess', reminders: 'portalReminders', completedEmails: 'portalCompletedEmails' } as const
const toSettings = (d: Partial<Record<keyof Settings, unknown>>): Settings => ({
  portalPhotoAccess: !!d.portalPhotoAccess, portalReminders: !!d.portalReminders, portalCompletedEmails: !!d.portalCompletedEmails,
})

function PortalSettings({ clientId }: { clientId: string }) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchJsonOrThrow(`/api/portal-access/${clientId}`)
      .then(data => setSettings(toSettings(data)))
      .catch(err => setError(errMsg(err)))
  }, [clientId])

  async function toggle(key: keyof typeof FIELD) {
    if (!settings) return
    const field = FIELD[key]
    setBusy(true); setError(null)
    try {
      const data = await fetchJsonOrThrow(`/api/portal-access/${clientId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: !settings[field] }),
      })
      setSettings(toSettings(data))
    } catch (err) {
      setError(errMsg(err) || P.settingSaveError)
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return error ? <div className="text-xs text-[var(--danger)] mt-3">{error}</div> : null
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mt-3">
      {([
        ['photoAccess', settings.portalPhotoAccess, P.settingPhotos, P.settingPhotosHint],
        ['reminders', settings.portalReminders, P.settingReminders, P.settingRemindersHint],
        ['completedEmails', settings.portalCompletedEmails, P.settingCompleted, P.settingCompletedHint],
      ] as const).map(([key, on, label, hint]) => (
        <div key={key} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)]">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--text)]">{label}</div>
            <div className="text-[11px] text-[var(--muted)]">{hint}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={label}
            disabled={busy}
            onClick={() => toggle(key)}
            className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 ${on ? 'bg-[var(--accent)]' : 'bg-[var(--border2)]'}`}>
            <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${on ? 'translate-x-4' : ''}`} />
          </button>
        </div>
      ))}
      {error && <div className="text-xs text-[var(--danger)] sm:col-span-2 lg:col-span-3">{error}</div>}
    </div>
  )
}

function SmallBtn({ children, title, onClick, disabled, danger }: {
  children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean; danger?: boolean
}) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className={`p-1.5 rounded-lg border border-transparent text-[var(--muted2)] transition-all disabled:opacity-40 ${danger ? 'hover:text-[var(--danger)] hover:border-[var(--danger)]' : 'hover:text-[var(--text)] hover:border-[var(--border2)]'}`}>
      {children}
    </button>
  )
}

