'use client'

import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { useSyncPoll } from '@/lib/useSyncPoll'

type Message = { id: string; from: 'client' | 'joyful'; name: string; text: string; at: string }

// Notes the client left on this service from the Client Portal, with our
// replies (admins only). Hidden while the client hasn't written anything.
export default function ClientNotesPanel({ serviceId }: { serviceId: string }) {
  const { t, lang } = useI18n()
  const s = t.clientNotes
  const [items, setItems] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/services/${serviceId}/client-notes`)
      if (!res.ok) throw new Error()
      setItems(await res.json())
      setError(null)
    } catch {
      setError(s.loadError)
    }
  }, [serviceId, s.loadError])
  useEffect(() => { queueMicrotask(load) }, [load])
  useSyncPoll(['portalRequests'], load)

  async function send() {
    const message = draft.trim()
    if (!message || sending) return
    setSending(true); setError(null); setSent(false)
    try {
      const res = await fetch(`/api/services/${serviceId}/client-notes`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setError(data?.error || s.sendError); return }
      setItems(data)
      setDraft('')
      setSent(true)
    } catch {
      setError(s.sendError)
    } finally {
      setSending(false)
    }
  }

  if (items.length === 0) return error ? <div className="text-[10px] text-[#f87171]">{error}</div> : null
  return (
    <div className="border border-[#f59e0b]/40 bg-[#f59e0b]/10 rounded-lg p-3 space-y-2">
      <div className="text-[10px] font-bold text-[#f59e0b] uppercase tracking-wider">{s.title}</div>
      <div className="max-h-56 overflow-y-auto space-y-2">
        {items.map(m => (
          <div key={m.id} className={`flex flex-col ${m.from === 'joyful' ? 'items-end' : 'items-start'}`}>
            <div className="text-[9px] text-[var(--muted)] mb-0.5 px-1">
              <span className="font-semibold">{m.name}</span> · {new Date(m.at).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </div>
            <div className={`max-w-[85%] px-2.5 py-1.5 rounded-lg text-xs whitespace-pre-wrap break-words ${m.from === 'joyful' ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface2)] text-[var(--text)] border border-[var(--border)]'}`}>{m.text}</div>
          </div>
        ))}
      </div>
      <textarea
        value={draft} onChange={e => { setDraft(e.target.value); setSent(false) }} rows={2} maxLength={1000} placeholder={s.placeholder} aria-label={s.placeholder}
        className="w-full px-2.5 py-1.5 bg-[var(--surface)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] text-[var(--muted)]">{s.hint}</span>
        <button type="button" onClick={send} disabled={!draft.trim() || sending} className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--accent)] text-white disabled:opacity-40">
          {sending ? s.sending : s.send}
        </button>
      </div>
      {sent && <div className="text-[10px] text-[#26BD97]" role="status">{s.sent}</div>}
      {error && <div className="text-[10px] text-[#f87171]">{error}</div>}
    </div>
  )
}
