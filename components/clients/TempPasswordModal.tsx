'use client'

import { useState } from 'react'
import { Copy, Check, KeyRound } from 'lucide-react'
import { useI18n } from '@/lib/i18n'

export type TempPasswordResult = { email: string; temporaryPassword: string }

// Shows a portal user's temporary password once, so the admin can hand it
// over. It is never stored in clear and can't be shown again.
export default function TempPasswordModal({ result, onClose }: { result: TempPasswordResult; onClose: () => void }) {
  const { t } = useI18n()
  const P = t.portalAdmin
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(result.temporaryPassword)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard blocked — the field is selectable */ }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} />
      <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-md p-6 shadow-[0_32px_100px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text)] mb-2">
          <KeyRound size={15} className="text-[var(--accent)]" /> {P.tempPasswordTitle}
        </div>
        <p className="text-xs text-[var(--muted2)] mb-3">{P.tempPasswordShownOnce(result.email)}</p>
        <div className="flex gap-2">
          <input
            readOnly
            value={result.temporaryPassword}
            onFocus={e => e.currentTarget.select()}
            className="w-full bg-[var(--surface2)] border border-[var(--border)] rounded-lg px-3 py-2 text-base font-mono tracking-wide text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button onClick={copy}
            className="flex items-center gap-1 px-3 rounded-lg text-xs font-semibold border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)]">
            {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? P.copied : P.copy}
          </button>
        </div>
        <button onClick={onClose} className="mt-5 w-full py-2 rounded-lg text-xs font-bold text-white bg-[var(--accent)] hover:opacity-90">{P.close}</button>
      </div>
    </div>
  )
}
