'use client'
import SelectWithAdd from '@/components/ui/SelectWithAdd'
import { PHASES, SERVICE_TYPE_GROUPS, SERVICE_TYPES, phasedType, splitPhase } from '@/lib/service-types'

const GROUPS = SERVICE_TYPE_GROUPS.map(g => ({ label: g.label, options: g.types }))

interface Props {
  value: string
  onChange: (v: string) => void
  className?: string
  placeholder?: string
}

// The service type menu, grouped. Post-Construction and Renovation get a
// second menu for the phase (Rough / Final / Touch-Up); both end up in the
// one stored name.
export default function ServiceTypeSelect({ value, onChange, className, placeholder }: Props) {
  const phased = splitPhase(value)
  return (
    <div className={phased ? 'space-y-1.5' : undefined}>
      <SelectWithAdd
        value={phased ? phased.base : value}
        onChange={v => onChange(phased && v === phased.base ? value : v)}
        options={SERVICE_TYPES}
        groups={GROUPS}
        storageKey="serviceType"
        addLabel="service type"
        capitalize={false}
        placeholder={placeholder}
        className={className}
      />
      {phased && (
        <select value={phased.phase} onChange={e => onChange(phasedType(phased.base, e.target.value))} className={className}>
          <option value="">Phase…</option>
          {PHASES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      )}
    </div>
  )
}
