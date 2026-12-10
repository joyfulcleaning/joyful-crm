'use client'

// A pill-shaped filter with its own option menu. The browser's native select
// list can't be styled, and on Windows it opens narrow and cramped; this one
// matches the portal everywhere. On phones the menu opens in place, full width.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import Icon from './Icon'

export default function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  active,
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  active: boolean
}) {
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const listId = useId()
  const selectedIndex = Math.max(0, options.findIndex(([k]) => k === value))
  const current = options[selectedIndex]?.[1] ?? ''

  // A tap or click anywhere else, or Escape, closes the menu (Safari doesn't
  // focus a clicked button, so Escape is heard on the whole page).
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const toggle = () => { setHi(selectedIndex); setOpen(o => !o) }
  const choose = (v: T) => { onChange(v); setOpen(false) }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { toggle(); return }
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHi(h => (h + step + options.length) % options.length)
      return
    }
    if (open && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(options[hi][0]) }
    if (open && e.key === 'Tab') setOpen(false)
  }

  return (
    <div ref={ref} className={'fsel' + (active ? ' on' : '') + (open ? ' open' : '')} onKeyDown={onKey}>
      <button type="button" className="fsel-b" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={toggle}>
        <span className="fsel-l">{label}</span>
        <b>{current}</b>
      </button>
      {open && (
        <ul id={listId} role="listbox" aria-label={label} className="fsel-m">
          {options.map(([k, l], i) => (
            <li
              key={k}
              role="option"
              aria-selected={k === value}
              className={(k === value ? 'sel' : '') + (i === hi ? ' hi' : '')}
              onMouseEnter={() => setHi(i)}
              onClick={() => choose(k)}
            >
              <span>{l}</span>
              {k === value && <Icon n="check" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
