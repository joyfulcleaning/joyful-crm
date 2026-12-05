'use client'

import { useCallback, useSyncExternalStore, type ReactNode } from 'react'

// In-memory copy so a choice still sticks for the session when localStorage is blocked.
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

function subscribe(cb: () => void) {
  listeners.add(cb)
  window.addEventListener('storage', cb)
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb) }
}

function readChoice(key: string): string | null {
  try { return localStorage.getItem(key) ?? memory.get(key) ?? null } catch { return memory.get(key) ?? null }
}

/**
 * A view choice (cards / table / board…) remembered per screen in localStorage.
 * The server render always uses the default, and React swaps in the saved
 * value right after hydration, so there is never a hydration mismatch.
 */
export function usePersistentChoice<T extends string>(storageKey: string, allowed: readonly T[], fallback: T) {
  const stored = useSyncExternalStore(subscribe, () => readChoice(storageKey), () => null)
  const value = stored && (allowed as readonly string[]).includes(stored) ? stored as T : fallback

  const update = useCallback((next: T) => {
    memory.set(storageKey, next)
    try { localStorage.setItem(storageKey, next) } catch {}
    listeners.forEach(l => l())
  }, [storageKey])

  return [value, update] as const
}

export interface ViewOption<T extends string> {
  key:   T
  label: string
  icon:  ReactNode
}

/** Segmented control for switching between views of the same list. */
export default function ViewSwitcher<T extends string>({ value, onChange, options }: {
  value:    T
  onChange: (v: T) => void
  options:  ViewOption<T>[]
}) {
  return (
    <div className="flex items-center bg-[var(--surface2)] border border-[var(--border)] rounded-lg p-0.5 gap-0.5">
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          title={o.label}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
            value === o.key
              ? 'bg-[var(--accent)] text-white shadow'
              : 'text-[var(--muted)] hover:text-[var(--text)]'
          }`}
        >
          {o.icon}
          <span className="hidden xl:inline">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Compact labelled dropdown used for "Group by" and "Sort by". */
export function InlineSelect<T extends string>({ label, value, onChange, options }: {
  label:    string
  value:    T
  onChange: (v: T) => void
  options:  { key: T; label: string }[]
}) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
      <span className="whitespace-nowrap">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value as T)}
        className="px-2 py-1 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
      >
        {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** "Today" / "Tomorrow" / MM-DD-YYYY for a stored calendar date (YYYY-MM-DD…). */
export function relativeDay(dateStr: string | null | undefined, today: string, words: { today: string; tomorrow: string; yesterday: string }) {
  if (!dateStr) return '—'
  const ymd = dateStr.slice(0, 10)
  const shift = (d: string, n: number) => {
    const x = new Date(`${d}T00:00:00Z`)
    x.setUTCDate(x.getUTCDate() + n)
    return x.toISOString().slice(0, 10)
  }
  if (ymd === today) return words.today
  if (ymd === shift(today, 1)) return words.tomorrow
  if (ymd === shift(today, -1)) return words.yesterday
  const [y, m, d] = ymd.split('-')
  return `${m}-${d}-${y}`
}
