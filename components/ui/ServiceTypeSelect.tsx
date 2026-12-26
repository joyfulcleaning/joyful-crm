'use client'
import SelectWithAdd from '@/components/ui/SelectWithAdd'
import {
  POST_CONSTRUCTION, POST_CONSTRUCTION_PHASES, SERVICE_TYPE_GROUPS, SERVICE_TYPES,
  postConstructionPhase, postConstructionType,
} from '@/lib/service-types'

const GROUPS = SERVICE_TYPE_GROUPS.map(g => ({ label: g.label, options: g.types }))

interface Props {
  value: string
  onChange: (v: string) => void
  className?: string
  placeholder?: string
}

// The service type menu, grouped. Post-Construction gets a second menu for
// its phase (Rough / Final / Touch-Up); both end up in the one stored name.
export default function ServiceTypeSelect({ value, onChange, className, placeholder }: Props) {
  const phase = postConstructionPhase(value)
  return (
    <div className={phase !== null ? 'space-y-1.5' : undefined}>
      <SelectWithAdd
        value={phase !== null ? POST_CONSTRUCTION : value}
        onChange={v => onChange(v === POST_CONSTRUCTION && phase !== null ? value : v)}
        options={SERVICE_TYPES}
        groups={GROUPS}
        storageKey="serviceType"
        addLabel="service type"
        capitalize={false}
        placeholder={placeholder}
        className={className}
      />
      {phase !== null && (
        <select value={phase} onChange={e => onChange(postConstructionType(e.target.value))} className={className}>
          <option value="">Phase…</option>
          {POST_CONSTRUCTION_PHASES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      )}
    </div>
  )
}
