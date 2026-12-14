'use client'

import { useMemo, useState } from 'react'
import { X, Star, Search } from 'lucide-react'
import type { TempPasswordResult } from './TempPasswordModal'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { useI18n } from '@/lib/i18n'

// Add or edit one Client Portal user: profile, every property they can see,
// and which one is primary (the name the portal shows first). Used by
// Clients → Portal and by the Client Portal tab of a client's profile.

export type PortalUserRow = {
  id: string
  name: string
  role: string | null
  email: string
  phone: string | null
  status: 'active' | 'disabled'
  mustChangePassword: boolean
  lastLoginAt: string | null
  createdAt: string
  createdBy: { name: string } | null
  clients: { clientId: string; isPrimary: boolean; client: { name: string; propertyCode: string | null } }[]
}

export type PropertyRow = {
  id: string
  name: string
  type: 'residential' | 'commercial'
  propertyCode: string | null
  portalPhotoAccess: boolean
  management: { name: string } | null
}

const inputCls =
  'w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]'
const labelCls = 'block text-[11px] font-semibold text-[var(--muted2)] uppercase tracking-wide mb-1'

export default function PortalUserModal({ user, properties, onClose, onSaved }: {
  user: PortalUserRow | null
  properties: PropertyRow[]
  onClose: () => void
  onSaved: (temp: TempPasswordResult | null) => void
}) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const [name, setName] = useState(user?.name ?? '')
  const [role, setRole] = useState(user?.role ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [selected, setSelected] = useState<string[]>(user?.clients.map(c => c.clientId) ?? [])
  const [primary, setPrimary] = useState<string | null>(user?.clients.find(c => c.isPrimary)?.clientId ?? null)
  const [tempPassword, setTempPassword] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The person's current properties on top (fixed when the editor opens, so
  // ticking a box doesn't move rows), then commercial ones — portal users are
  // property staff.
  const [initial] = useState(() => new Set(user?.clients.map(c => c.clientId) ?? []))
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return properties
      .filter(p => !needle || p.name.toLowerCase().includes(needle) || (p.propertyCode ?? '').includes(needle) || (p.management?.name ?? '').toLowerCase().includes(needle))
      .sort((a, b) => Number(initial.has(b.id)) - Number(initial.has(a.id)) || Number(b.type === 'commercial') - Number(a.type === 'commercial') || a.name.localeCompare(b.name))
  }, [properties, q, initial])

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
        ...(user ? {} : { temporaryPassword: tempPassword || null }),
      }
      const data = await fetchJsonOrThrow(user ? `/api/portal-users/${user.id}` : '/api/portal-users', {
        method: user ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!user && data?.linkedExisting) {
        // Existing account got the properties added — tell the admin, keep the modal.
        setNotice(P.linkedExisting(data.user?.email ?? email))
        setSaving(false)
        return
      }
      onSaved(!user && data?.temporaryPassword ? { email: data.user?.email ?? email, temporaryPassword: data.temporaryPassword } : null)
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
            <div>
              <label className={labelCls}>{P.tempPassword}</label>
              <input className={inputCls + ' font-mono'} autoComplete="new-password" value={tempPassword} onChange={e => setTempPassword(e.target.value)} />
              <p className="text-[11px] text-[var(--muted)] mt-1">{P.tempPasswordHint}</p>
            </div>
          )}
          {notice && <div className="text-xs text-[var(--accent2)] bg-[rgba(56,217,169,0.08)] border border-[rgba(56,217,169,0.3)] rounded-lg px-3 py-2">{notice}</div>}
        </div>
        <div className="flex gap-3 px-6 py-4 border-t border-[var(--border)]">
          <button onClick={onClose}
            className="flex-1 py-2 rounded-lg text-xs font-semibold border border-[var(--border)] text-[var(--muted2)] hover:text-[var(--text)] transition-all">
            {P.cancel}
          </button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2 rounded-lg text-xs font-bold text-white bg-[var(--accent)] hover:opacity-90 disabled:opacity-60 transition-all">
            {saving ? P.saving : user ? P.save : P.add}
          </button>
        </div>
      </div>
    </div>
  )
}

