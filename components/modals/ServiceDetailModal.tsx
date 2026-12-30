'use client'

import { useState, useEffect, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { X, Pencil, Save, Copy, Layers, Camera, Trash2, ZoomIn, ImagePlus, Repeat2, Bell, Download, Share2 } from 'lucide-react'
import SelectWithAdd from '@/components/ui/SelectWithAdd'
import StaffNoteThread from '@/components/StaffNoteThread'
import ClientNotesPanel from '@/components/ClientNotesPanel'
import StaffGroupPicker from '@/components/StaffGroupPicker'
import ServiceModal from './ServiceModal'
import InvoicePDFModal from './InvoicePDFModal'
import ServiceInvoicePanel from '@/components/ServiceInvoicePanel'
import { localDateStr } from '@/lib/local-date'
import { thumbUrl, viewUrl } from '@/lib/photo-url'
import { ROOM_SIZES, deepCleanKind } from '@/lib/service-types'
import ServiceTypeSelect from '@/components/ui/ServiceTypeSelect'
import ClosedDayNotice, { closedLines, confirmClosedDays, useClosedDays } from '@/components/ClosedDayNotice'
import { useI18n } from '@/lib/i18n'



const STATUS_COLORS: Record<string, string> = {
  pending: '#f59e0b',
  in_progress: '#4f8ef7',
  reschedule: '#a78bfa',
  completed: '#38d9a9',
  cancelled: '#f87171',
}


const TIME_SLOTS = Array.from({ length: 29 }, (_, i) => {
  const totalMinutes = 7 * 60 + i * 30
  const h24 = Math.floor(totalMinutes / 60)
  const m  = totalMinutes % 60
  const hh = String(h24).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  const ampm = h24 < 12 ? 'AM' : 'PM'
  return { value: `${hh}:${mm}`, label: `${h12}:${mm} ${ampm}` }
})

const FREQUENCIES = [
  { value: 'one_time', label: 'One-time' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Biweekly' },
  { value: 'monthly', label: 'Monthly' },
]

interface Props {
  service: any
  open: boolean
  onClose: () => void
  onSuccess: () => void
}


function fmtDate(raw: string | undefined) {
  if (!raw) return '—'
  const [y, m, d] = raw.split('T')[0].split('-')
  return `${m}-${d}-${y}`
}

export default function ServiceDetailModal({ service, open, onClose, onSuccess }: Props) {
  // Download/share of service photos is admin-only.
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === 'admin'
  // Days Joyful doesn't work: warn, never block (Settings → Business Hours).
  const closedCfg = useClosedDays()
  const { t, lang } = useI18n()
  const isDuplicate = service?._isDuplicate === true
  const isSeriesMember = !isDuplicate && !!(service?.parentServiceId || (service?._count?.duplicates ?? 0) > 0)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState<any>(null)
  const [clients, setClients] = useState<any[]>([])
  const [staff, setStaff] = useState<any[]>([])
  const [recurOpen, setRecurOpen] = useState(false)
  const [seriesDialogOpen, setSeriesDialogOpen] = useState(false)
  const [pdfInvoice, setPdfInvoice] = useState<any>(null)

  // ── Photos ──
  const [photos, setPhotos] = useState<any[]>([])
  const [photoTab, setPhotoTab] = useState<'before' | 'after'>('before')
  const [uploading, setUploading] = useState(false)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState<'download' | 'share' | null>(null)
  const [shareNote, setShareNote] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    Promise.all([
      fetch('/api/clients').then(r => r.json()).catch(() => []),
      fetch('/api/staff').then(r => r.json()).catch(() => []),
    ]).then(([c, s]) => {
      setClients(c)
      // Ordering now comes from the groups themselves (sortOrder, then name),
      // which replaces the old hardcoded list of first names.
      setStaff(Array.isArray(s) ? s : [])
    })
  }, [open])

  // Load photos when modal opens for a real service
  useEffect(() => {
    if (!open || !service?.id || isDuplicate) return
    fetch(`/api/services/${service.id}/photos`)
      .then(r => r.json())
      .then(data => setPhotos(Array.isArray(data) ? data : []))
      .catch(() => setPhotos([]))
  }, [open, service?.id, isDuplicate])

  async function handleUploadPhoto(files: FileList | null) {
    if (!files || !service?.id) return
    setUploading(true)
    let failed = 0
    try {
      for (const file of Array.from(files)) {
        try {
          // Straight to storage: a request body of ~4.5 MB or more never
          // reaches our function (Vercel returns 413), and photos routinely
          // exceed that. Only the two JSON calls go through the API.
          const prep = await fetch(`/api/services/${service.id}/photos/upload-url`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ fileName: file.name, type: photoTab }),
          })
          if (!prep.ok) throw new Error()
          const { uploadUrl, storagePath } = await prep.json()

          const put = await fetch(uploadUrl, {
            method:  'PUT',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body:    file,
          })
          if (!put.ok) throw new Error()

          const confirm = await fetch(`/api/services/${service.id}/photos`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ storagePath, type: photoTab }),
          })
          if (!confirm.ok) throw new Error()
          const created = await confirm.json()
          setPhotos(prev => [...prev, created])
        } catch {
          failed++
        }
      }
      if (failed > 0) setError(`${failed} file${failed > 1 ? 's' : ''} failed to upload. Please try again.`)
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleDeletePhoto(photoId: string) {
    if (!service?.id) return
    const res = await fetch(`/api/services/${service.id}/photos/${photoId}`, { method: 'DELETE' })
    if (res.ok) setPhotos(prev => prev.filter(p => p.id !== photoId))
  }

  // Auto-start editing for duplicates
  useEffect(() => {
    if (open && isDuplicate && service) {
      setForm({
        ...service,
        serviceDate: service.serviceDate?.split('T')[0] || localDateStr(),
        staffIds: service.staff?.map((st: any) => st.userId) || [],
      })
      setEditing(true)
    }
  }, [open, isDuplicate, service])

  // No auto-price on edit — prices are manually managed

  function startEdit() {
    setForm({
      ...service,
      serviceDate: service.serviceDate?.split('T')[0],
      staffIds: service.staff?.map((st: any) => st.userId) || [],
    })
    setEditing(true)
  }

  function cancelEdit() {
    setEditing(false)
    setForm(null)
    setError('')
    if (isDuplicate) onClose()
  }

  function set(field: string, value: any) {
    setForm((f: any) => ({ ...f, [field]: value }))
  }

  // ── Photo download / share ────────────────────────────────────────────────
  // Name the file after the service so a photo saved to disk is still
  // identifiable later, instead of the storage key's random basename.
  function photoFileName(url: string) {
    const raw = url.split('?')[0].split('/').pop() || 'photo.jpg'
    const ext = raw.includes('.') ? raw.slice(raw.lastIndexOf('.')) : '.jpg'
    const base = raw.slice(0, raw.length - ext.length).slice(0, 40) || 'photo'
    return service?.serviceNumber ? `service-${service.serviceNumber}-${base}${ext}` : `${base}${ext}`
  }

  // The photos live on another origin, where the <a download> attribute is
  // ignored — the browser would just navigate to the image. Fetching the bytes
  // and handing over a blob URL is what actually saves a file.
  async function downloadPhoto(url: string) {
    setPhotoBusy('download')
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error()
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = photoFileName(url)
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(href)
    } catch {
      // Blocked or offline: at least open the image so it can be saved by hand.
      window.open(url, '_blank')
    } finally {
      setPhotoBusy(null)
    }
  }

  async function sharePhoto(url: string) {
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    const name = photoFileName(url)
    setPhotoBusy('share')
    try {
      // Share the actual image where the browser allows it (phones, Safari);
      // otherwise share the link, and failing that copy it to the clipboard —
      // desktop Firefox has no share sheet at all.
      if (nav.canShare && nav.share) {
        const res = await fetch(url)
        const blob = await res.blob()
        const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: name })
          return
        }
      }
      if (nav.share) {
        await nav.share({ url, title: name })
        return
      }
      await navigator.clipboard.writeText(url)
      setShareNote('Link copied')
      setTimeout(() => setShareNote(''), 2000)
    } catch (err) {
      // Dismissing the share sheet rejects with AbortError — not a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setShareNote('Share failed')
        setTimeout(() => setShareNote(''), 2000)
      }
    } finally {
      setPhotoBusy(null)
    }
  }

  const total = form ? (parseFloat(form.basePrice) || 0) + (parseFloat(form.additionalFee) || 0) : 0

  function handleSaveClick() {
    if (isSeriesMember) {
      setSeriesDialogOpen(true)
    } else {
      handleSave(false)
    }
  }

  async function handleSave(applyToSeries: boolean) {
    setSeriesDialogOpen(false)
    // A duplicate is a new service; an edit only asks when the date moved.
    const originalDate = service?.serviceDate?.split('T')[0]
    if ((isDuplicate || form.serviceDate !== originalDate)
      && !confirmClosedDays(closedLines([form.serviceDate], closedCfg, t, lang), t, isDuplicate ? 'create' : 'date')) return
    setLoading(true)
    setError('')
    try {
      if (isDuplicate) {
        const res = await fetch('/api/services', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: form.clientId,
            type: form.type,
            serviceDate: form.serviceDate,
            serviceTime: form.serviceTime,
            address: form.address,
            unit: form.unit,
            roomSize: form.roomSize,
            frequency: form.frequency,
            basePrice: parseFloat(form.basePrice),
            additionalFee: parseFloat(form.additionalFee) || 0,
            total,
            paymentMethod: form.paymentMethod,
            status: 'pending',
            notes: form.internalNotes,
            staffIds: form.staffIds || [],
            // A duplicate inherits the reminder setting from the service it
            // was copied from, same as the mobile duplicate flow.
            sendReminder: !!form.sendReminder,
          })
        })
        if (!res.ok) throw new Error()
      } else {
        const res = await fetch(`/api/services/${service.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, total, applyToSeries })
        })
        if (!res.ok) throw new Error()
      }
      onSuccess()
      onClose()
      setEditing(false)
      setForm(null)
    } catch {
      setError(isDuplicate ? 'Failed to create service.' : 'Failed to update service.')
    } finally {
      setLoading(false)
    }
  }

  if (!open || !service) return null

  const data = editing ? form : service
  const statusColor = STATUS_COLORS[data?.status] || '#6b7280'

  const selectedClient = clients.find(c => c.id === form?.clientId)
  const hasMgmt = editing && !!selectedClient?.management
  const mgmtName = selectedClient?.management?.name

  // The service payload carries only the client's id and name, so the email
  // the reminder would go to comes from the clients list this modal loads.
  const canRemind = !!clients.find(c => c.id === data?.clientId)?.email

  const deepKind = deepCleanKind(form?.type)
  const feeLabel =
    deepKind === 'deep' ? 'Deep Clean Fee' :
    deepKind === 'heavy' ? 'HDC Fee' :
    'Additional Fee'

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />

      <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-[0_32px_100px_rgba(0,0,0,0.6)] mx-4">
        {/* Header */}
        <div className="sticky top-0 bg-[var(--surface)] border-b border-[var(--border)] px-6 py-4 flex items-center justify-between z-10">
          <div>
            <div className="flex items-center gap-2">
              {isDuplicate ? (
                <>
                  <Copy size={14} className="text-[#38d9a9]" />
                  <span className="text-sm font-bold text-[#38d9a9]">Duplicate Service</span>
                </>
              ) : (
                <>
                  <span className="text-sm font-bold text-[var(--text)]">Service</span>
                  <span className="text-sm font-bold text-[var(--accent)]" style={{ fontFamily: 'var(--font-mono)' }}>
                    #{service.serviceNumber}
                  </span>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: `${statusColor}20`, color: statusColor }}
                  >
                    {data?.status?.replace('_', ' ')}
                  </span>
                </>
              )}
            </div>
            <div className="text-[10px] text-[var(--muted)] mt-0.5">
              {isDuplicate
                ? 'Review and modify before saving'
                : `${service.client?.name} · ${fmtDate(service.serviceDate)}`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!editing && !isDuplicate && (
              <button
                onClick={() => setRecurOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[#38d9a9] hover:border-[#38d9a9] transition-all"
                title="Create recurring services based on this one"
              >
                <Repeat2 size={12} /> Recurrence
              </button>
            )}
            {!editing && !isDuplicate ? (
              <button
                onClick={startEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all"
              >
                <Pencil size={12} /> Edit
              </button>
            ) : editing ? (
              <button
                onClick={cancelEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-all"
              >
                Cancel
              </button>
            ) : null}
            <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface3)] transition-all">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {error && (
            <div className="bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-3">
              {error}
            </div>
          )}

          {/* Client + Type */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Client</label>
              {editing ? (
                <>
                  <select
                    value={form.clientId}
                    onChange={e => set('clientId', e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  {hasMgmt && (
                    <div className="flex items-center gap-1 mt-1">
                      <Layers size={9} className="text-[var(--accent)]" />
                      <span className="text-[10px] text-[var(--accent)]">{mgmtName}</span>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-[var(--text)]">{data.client?.name || '—'}</div>
              )}
            </div>
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Type</label>
              {editing ? (
                <ServiceTypeSelect
                  value={form.type}
                  onChange={v => set('type', v)}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              ) : (
                <div className="text-xs text-[var(--text)]">{data.type || '—'}</div>
              )}
            </div>
          </div>

          {/* Date + Time */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Date</label>
              {editing ? (
                <>
                <input
                  type="date"
                  value={form.serviceDate}
                  onChange={e => set('serviceDate', e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                <ClosedDayNotice dates={[form.serviceDate]} cfg={closedCfg} />
                </>
              ) : (
                <div className="text-xs text-[var(--text)]">{fmtDate(data.serviceDate)}</div>
              )}
            </div>
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Time</label>
              {editing ? (
                <select
                  value={form.serviceTime}
                  onChange={e => set('serviceTime', e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="">Select time…</option>
                  {TIME_SLOTS.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              ) : (
                <div className="text-xs text-[var(--text)]">{data.serviceTime || '—'}</div>
              )}
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Address</label>
            {editing ? (
              <input
                type="text"
                value={form.address || ''}
                onChange={e => set('address', e.target.value)}
                className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            ) : (
              <div className="text-xs text-[var(--text)]">{data.address || '—'}</div>
            )}
          </div>

          {/* Unit + Room Size */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Unit</label>
              {editing ? (
                <input
                  type="text"
                  value={form.unit || ''}
                  onChange={e => set('unit', e.target.value)}
                  placeholder="Apt 2B, Unit 101..."
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                />
              ) : (
                <div className="text-xs text-[var(--text)]">{data.unit || '—'}</div>
              )}
            </div>
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Room Size</label>
              {editing ? (
                <SelectWithAdd
                  value={form.roomSize || ''}
                  onChange={v => set('roomSize', v)}
                  options={ROOM_SIZES}
                  storageKey="roomSize"
                  placeholder="Select size..."
                  addLabel="room size"
                  capitalize={false}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              ) : (
                <div className="text-xs text-[var(--text)]">{data.roomSize || '—'}</div>
              )}
            </div>
          </div>

          {/* Frequency */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Frequency</label>
              {editing ? (
                <select
                  value={form.frequency || 'one_time'}
                  onChange={e => set('frequency', e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                >
                  {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              ) : (
                <div className="text-xs text-[var(--text)]">{data.frequency?.replace('_', '-') || '—'}</div>
              )}
            </div>
          </div>

          {/* Pricing */}
          <div>
            {editing && (
              <div className="mb-2">
                <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider">Pricing</label>
              </div>
            )}
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Base Price</label>
                {editing ? (
                  <div className="relative rounded-lg border border-[var(--border)]">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)] text-xs">$</span>
                    <input
                      type="number"
                      value={form.basePrice}
                      onChange={e => set('basePrice', e.target.value)}
                      className="w-full pl-6 pr-3 py-2 bg-[var(--surface2)] rounded-lg text-xs text-[var(--text)] focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text)]">${data.basePrice}</div>
                )}
              </div>
              <div>
                <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">
                  {editing ? feeLabel : 'Additional Fee'}
                </label>
                {editing ? (
                  <div className="relative rounded-lg border border-[var(--border)]">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)] text-xs">$</span>
                    <input
                      type="number"
                      value={form.additionalFee || ''}
                      onChange={e => set('additionalFee', e.target.value)}
                      className="w-full pl-6 pr-3 py-2 bg-[var(--surface2)] rounded-lg text-xs text-[var(--text)] focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text)]">{data.additionalFee ? `$${data.additionalFee}` : '—'}</div>
                )}
              </div>
              <div>
                <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Total</label>
                {editing ? (
                  <div className="px-3 py-2 bg-[var(--bg)] border border-[var(--border)] rounded-lg text-xs font-bold text-[#38d9a9]">
                    ${total.toFixed(2)}
                  </div>
                ) : (
                  <div className="text-xs font-bold text-[#38d9a9]">${data.total}</div>
                )}
              </div>
            </div>

          </div>

          {/* Status */}
          <div className="grid grid-cols-1 gap-4">
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Status</label>
              {editing ? (
                <select
                  value={form.status}
                  onChange={e => set('status', e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="pending">Pending</option>
                  <option value="in_progress">In Progress</option>
                  <option value="reschedule">Reschedule</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              ) : (
                <span
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: `${statusColor}20`, color: statusColor }}
                >
                  {data.status?.replace('_', ' ')}
                </span>
              )}
            </div>
          </div>

          {/* Staff */}
          {editing ? (
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-2">Assign Staff</label>
              <StaffGroupPicker
                staff={staff}
                value={form.staffIds || []}
                onChange={ids => set('staffIds', ids)}
              />
            </div>
          ) : (
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Staff</label>
              <div className="text-xs text-[var(--text)]">
                {data.staff?.length > 0
                  ? data.staff.map((st: any) => st.user?.name).join(', ')
                  : '—'}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Internal Notes</label>
            {editing ? (
              <textarea
                value={form.internalNotes || ''}
                onChange={e => set('internalNotes', e.target.value)}
                rows={2}
                className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
              />
            ) : (
              <div className="text-xs text-[var(--muted)]">{data.internalNotes || '—'}</div>
            )}
          </div>

          {/* The office's note to the client: shown on this service in the
              Client Portal and in the "completed" email. Admins only. */}
          {(isAdmin || data.completionNotes) && (
            <div>
              <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Note for the client</label>
              {editing && isAdmin ? (
                <>
                  <textarea
                    value={form.completionNotes || ''}
                    onChange={e => set('completionNotes', e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder="e.g. Found a leak under the kitchen sink — please check."
                    className="w-full px-3 py-2 bg-[var(--surface2)] border border-[var(--border)] rounded-lg text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
                  />
                  <p className="text-[10px] text-[var(--muted)] mt-1">The client sees this in the Client Portal and in the “Service completed” email.</p>
                </>
              ) : (
                <div className="text-xs text-[var(--muted)] whitespace-pre-wrap">{data.completionNotes || '—'}</div>
              )}
            </div>
          )}

          {/* Day-before reminder. Editable like every other field here (Edit →
              toggle → Save); in view mode it just reports where it stands, so
              you can tell at a glance whether the client will be reminded. */}
          <div className={`flex items-center justify-between p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-lg ${canRemind || !editing ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-3">
              <Bell size={14} className="text-[var(--accent)]" />
              <div>
                <div className="text-xs font-semibold text-[var(--text)]">Reminder the Day Before</div>
                <div className="text-[10px] text-[var(--muted)] mt-0.5">
                  {editing && !canRemind
                    ? 'This client has no email on file'
                    : data.reminderSentAt
                      ? `Sent ${fmtDate(data.reminderSentAt)}`
                      : data.sendReminder
                        ? 'Will go out the morning before the service'
                        : 'Off — the client gets no reminder'}
                </div>
              </div>
            </div>
            {editing ? (
              <button
                type="button"
                disabled={!canRemind}
                onClick={() => set('sendReminder', !form.sendReminder)}
                className={`w-10 h-5 rounded-full relative transition-colors flex-shrink-0 disabled:cursor-not-allowed ${
                  form.sendReminder ? 'bg-[var(--accent)]' : 'bg-[var(--border)]'
                }`}
              >
                <div className={`w-3.5 h-3.5 rounded-full bg-white absolute top-0.5 transition-all ${
                  form.sendReminder ? 'left-5' : 'left-0.5'
                }`} />
              </button>
            ) : (
              <div className={`text-[10px] font-bold uppercase tracking-wider ${data.sendReminder ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>
                {data.sendReminder ? 'On' : 'Off'}
              </div>
            )}
          </div>

          {/* Private Customer services can be invoiced right here (admins);
              Finances → Generate Invoices keeps working as before. */}
          {isAdmin && !isDuplicate && !editing && service?.id && (
            <ServiceInvoicePanel service={service} onOpenInvoice={setPdfInvoice} />
          )}

          {/* What the client wrote from the Client Portal, and our answers. */}
          {isAdmin && !isDuplicate && service?.id && <ClientNotesPanel serviceId={service.id} />}

          {/* Staff notes are a conversation, not a field: the thread stays
              visible and writable in both view and edit mode. */}
          {!isDuplicate && service?.id && <StaffNoteThread serviceId={service.id} />}

          {/* ── Photos section (non-duplicate services only) ── */}
          {!isDuplicate && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider">
                  Service Photos
                </label>
                <div className="flex items-center gap-2">
                  {/* Before / After tabs */}
                  {(['before', 'after'] as const).map(t => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPhotoTab(t)}
                      className={`px-3 py-1 text-[10px] font-bold rounded-full capitalize border transition-all ${
                        photoTab === t
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                          : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                  {/* Gallery upload */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    title="Upload from gallery"
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] disabled:opacity-50 text-[var(--text)] text-[10px] font-bold rounded-lg transition-all"
                  >
                    <ImagePlus size={11} />
                    Gallery
                  </button>
                  {/* Camera capture */}
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={uploading}
                    title="Take a photo"
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:opacity-90 disabled:opacity-50 text-white text-[10px] font-bold rounded-lg transition-all"
                  >
                    <Camera size={11} />
                    {uploading ? 'Uploading…' : 'Camera'}
                  </button>
                  {/* Hidden: gallery (multiple files) */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={e => handleUploadPhoto(e.target.files)}
                  />
                  {/* Hidden: camera capture */}
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={e => handleUploadPhoto(e.target.files)}
                  />
                </div>
              </div>

              {/* Photo grid */}
              {(() => {
                const visible = photos.filter(p => p.type === photoTab)
                return visible.length === 0 ? (
                  <div className="border-2 border-dashed border-[var(--border)] rounded-xl py-8 flex flex-col items-center justify-center gap-4">
                    <Camera size={24} className="text-[var(--muted)]" />
                    <span className="text-xs text-[var(--muted)]">No {photoTab} photos yet</span>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-4 py-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold rounded-lg transition-all"
                      >
                        <ImagePlus size={13} /> Upload from gallery
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold rounded-lg transition-all"
                      >
                        <Camera size={13} /> Take photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {visible.map(photo => (
                      <div key={photo.id} className="relative group rounded-xl overflow-hidden aspect-square bg-[var(--surface2)]">
                        <img
                          src={thumbUrl(photo.url)}
                          alt={`${photoTab} photo`}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-all flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => setLightbox(photo.url)}
                            className="p-1.5 bg-white/20 hover:bg-white/30 rounded-lg backdrop-blur-sm transition-all"
                          >
                            <ZoomIn size={14} className="text-white" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePhoto(photo.id)}
                            className="p-1.5 bg-red-500/80 hover:bg-red-500 rounded-lg backdrop-blur-sm transition-all"
                          >
                            <Trash2 size={14} className="text-white" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {/* Add more tile — shows both options */}
                    <div className="aspect-square rounded-xl border-2 border-dashed border-[var(--border)] hover:border-[var(--accent)] flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors group">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex flex-col items-center gap-1 text-[var(--muted)] group-hover:text-[var(--accent)] transition-colors"
                        title="Upload from gallery"
                      >
                        <ImagePlus size={16} />
                        <span className="text-[9px] font-bold uppercase tracking-wide">Gallery</span>
                      </button>
                      <div className="w-8 h-px bg-[var(--border)]" />
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="flex flex-col items-center gap-1 text-[var(--muted)] group-hover:text-[var(--accent)] transition-colors"
                        title="Take a photo"
                      >
                        <Camera size={16} />
                        <span className="text-[9px] font-bold uppercase tracking-wide">Camera</span>
                      </button>
                    </div>
                  </div>
                )
              })()}
            </div>
          )}
        </div>

        {/* Lightbox */}
        {lightbox && (
          <div
            className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setLightbox(null)}
          >
            {/* `lightbox` holds the original URL so the download button below
                still saves the full-resolution file; only the on-screen copy
                is scaled. */}
            <img
              src={viewUrl(lightbox)}
              alt="Full size"
              className="max-w-full max-h-full object-contain rounded-xl"
              onClick={e => e.stopPropagation()}
            />
            <div className="absolute top-4 right-4 flex items-center gap-2" onClick={e => e.stopPropagation()}>
              {/* Admins only: staff view the photos but can't take them off
                  the device. */}
              {isAdmin && (
                <>
                  <button
                    onClick={() => downloadPhoto(lightbox)}
                    disabled={photoBusy !== null}
                    title="Download photo"
                    className="flex items-center gap-2 px-3 py-2 bg-white/10 hover:bg-white/20 rounded-full transition-all disabled:opacity-50"
                  >
                    <Download size={16} className="text-white" />
                    <span className="text-xs font-semibold text-white">
                      {photoBusy === 'download' ? 'Downloading...' : 'Download'}
                    </span>
                  </button>
                  <button
                    onClick={() => sharePhoto(lightbox)}
                    disabled={photoBusy !== null}
                    title="Share photo"
                    className="flex items-center gap-2 px-3 py-2 bg-white/10 hover:bg-white/20 rounded-full transition-all disabled:opacity-50"
                  >
                    <Share2 size={16} className="text-white" />
                    <span className="text-xs font-semibold text-white">
                      {photoBusy === 'share' ? 'Sharing...' : shareNote || 'Share'}
                    </span>
                  </button>
                </>
              )}
              <button
                onClick={() => setLightbox(null)}
                className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-all"
              >
                <X size={20} className="text-white" />
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        {editing && (
          <div className="sticky bottom-0 bg-[var(--surface)] border-t border-[var(--border)] px-6 py-4 flex items-center justify-between">
            <div className="text-xs text-[var(--muted)]">
              {isDuplicate && '📋 New service based on duplicate'}
            </div>
            <div className="flex gap-3">
              <button
                onClick={cancelEdit}
                className="px-4 py-2 rounded-lg border border-[var(--border)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-all"
              >
                Cancel
              </button>
              <button
                onClick={isDuplicate ? () => handleSave(false) : handleSaveClick}
                disabled={loading}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
              >
                <Save size={13} />
                {loading ? 'Saving...' : isDuplicate ? 'Create Service' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>

    <InvoicePDFModal
      invoice={pdfInvoice}
      open={!!pdfInvoice}
      onClose={() => setPdfInvoice(null)}
    />

    <ServiceModal
      open={recurOpen}
      onClose={() => setRecurOpen(false)}
      onSuccess={() => { setRecurOpen(false); onSuccess() }}
      initialService={service}
    />

    {/* Series edit dialog */}
    {seriesDialogOpen && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center">
        <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setSeriesDialogOpen(false)} />
        <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 w-full max-w-sm mx-4 shadow-[0_32px_80px_rgba(0,0,0,0.7)] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[rgba(74,63,176,0.15)] flex items-center justify-center shrink-0">
              <Repeat2 size={16} className="text-[var(--accent)]" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--text)]">Edit Recurring Series</div>
              <div className="text-[10px] text-[var(--muted)] mt-0.5">This service belongs to a recurring series</div>
            </div>
          </div>

          <div className="space-y-2">
            <button
              onClick={() => handleSave(false)}
              disabled={loading}
              className="w-full text-left px-4 py-3.5 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--muted)] rounded-xl transition-all disabled:opacity-50"
            >
              <div className="text-xs font-semibold text-[var(--text)]">This service only</div>
              <div className="text-[10px] text-[var(--muted)] mt-0.5">
                Update only service #{service.serviceNumber}
              </div>
            </button>

            <button
              onClick={() => handleSave(true)}
              disabled={loading}
              className="w-full text-left px-4 py-3.5 bg-[rgba(74,63,176,0.08)] hover:bg-[rgba(74,63,176,0.12)] border border-[var(--accent)] rounded-xl transition-all disabled:opacity-50"
            >
              <div className="text-xs font-semibold text-[var(--accent)]">This and all future services</div>
              <div className="text-[10px] text-[var(--muted)] mt-0.5">
                Apply changes to all upcoming services in the series
              </div>
            </button>
          </div>

          <button
            onClick={() => setSeriesDialogOpen(false)}
            className="w-full text-center text-xs text-[var(--muted)] hover:text-[var(--text)] py-1 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    )}
    </>
  )
}
