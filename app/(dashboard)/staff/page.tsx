'use client'

import { useState, useEffect, useMemo } from 'react'
import { useSession } from 'next-auth/react'
import {
  Plus, CheckCircle2, DollarSign,
  CalendarDays, Loader2, Search, ChevronDown, ChevronUp,
  Eye, Pencil, Trash2, X, Check, Users, Mail, FileText, AlertTriangle,
} from 'lucide-react'
import NewStaffWizard from '@/components/staff/NewStaffWizard'
import StaffDirectory from '@/components/staff/StaffDirectory'
import StaffProfile from '@/components/staff/StaffProfile'
import StaffAbsences from '@/components/staff/StaffAbsences'
import AbsenceModal from '@/components/staff/AbsenceModal'
import AbsenceDrawer from '@/components/staff/AbsenceDrawer'
import PayrollAbsences from '@/components/staff/PayrollAbsences'
import PayrollTips, { type TipFund } from '@/components/staff/PayrollTips'
import ComplianceMatrix from '@/components/staff/ComplianceMatrix'
import { complianceOf } from '@/lib/staff-documents'
import StaffGroupsModal from '@/components/modals/StaffGroupsModal'
import ConfirmModal from '@/components/modals/ConfirmModal'
import { PAY_FREQUENCIES } from '@/components/modals/StaffModal'
import ErrorBanner from '@/components/ErrorBanner'
import { fetchJsonOrThrow } from '@/lib/fetchJson'
import { localDateStr } from '@/lib/local-date'
import { useI18n } from '@/lib/i18n'

// Monday to Sunday of this week (0), last week (-1) and so on, as YYYY-MM-DD.
function payWeek(offset: number) {
  const d = new Date(); const day = d.getDay()
  const mon = new Date(d); mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1) + offset * 7)
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6)
  return { from: localDateStr(mon), to: localDateStr(sun) }
}

// ── Constants ──────────────────────────────────────────────────────────────────
const PAY_METHODS = [
  { value: 'check'   },
  { value: 'zelle'   },
  { value: 'cash'    },
  { value: 'ach'     }, // shown as "Direct deposit"; stored as the existing ach enum value
  { value: 'cashapp' },
]

// Older records may still say venmo; the label falls back to the raw value.
const payMethodLabel = (t: any, m: string | null | undefined) =>
  (m && t.staffPage.payMethods[m]) || m || ''

function fmt(dateStr: string) {
  const [y, m, d] = dateStr.split('T')[0].split('-')
  return `${m}-${d}-${y}`
}
function fmtFull(dateStr: string) {
  const [y, m, d] = dateStr.split('T')[0].split('-')
  return `${m}-${d}-${y}`
}
function fmtDay(dateStr: string) {
  const [y, m, d] = dateStr.split('T')[0].split('-')
  return `${m}-${d}-${y}`
}

// ── Types ──────────────────────────────────────────────────────────────────────
interface CalcRow {
  userId:          string
  name:            string
  scheduleType:    string
  hourlyRate:      number | null
  payRates:        Record<string, number> | null
  workedDays:      string[]
  workedDaysCount: number
  count1BR:        number
  count2BR:        number
  count3BR:        number
  countExtra:      number
  baseAmount:      number
  // Approved and pending time off inside the period (see /api/payroll/calculate).
  absences:        any[]
  // Admin switched into payroll from their file (the owner on salary).
  isOwner?:        boolean
  jobTitle?:       string | null
  // Email the pay voucher goes to; null when switched off in their file.
  voucherTo?:      string | null
  // Payroll already recorded for days in this period. Their days are left
  // out of the counts above, and paying sends their ids back so the server
  // knows this screen saw them.
  paidRecords?:    { id: string; payrollNumber: number; periodFrom: string; periodTo: string; payDate: string | null; netPay: number }[]
  // Nothing left to pay for this person in the period.
  alreadyPaid?:    boolean
  // Paid by the day or by the service: their services in the period that are
  // not completed, or still ahead. Left out of the counts above.
  pendingServices?: { serviceId: string; serviceNumber: number; date: string; time: string; status: string; client: string; address: string }[]
}

// Who the tip split ticks by default: staff who actually worked the period.
function workedInPeriod(row: CalcRow) {
  if (row.isOwner || row.alreadyPaid) return false
  if (row.scheduleType === 'daily') return row.workedDaysCount > 0
  if (row.scheduleType === 'per_service') return row.count1BR + row.count2BR + row.count3BR > 0
  return row.baseAmount > 0
}

interface RowEdits {
  adjustment: string
  adjustType: 'days' | 'money'
  method:     string
  notes:      string
}

// ── Page ───────────────────────────────────────────────────────────────────────
export default function StaffPage() {
  const { data: session, status: sessionStatus } = useSession()
  const { t } = useI18n()
  const isAdmin = (session?.user as any)?.role === 'admin'

  const [staff, setStaff]           = useState<any[]>([])
  const [loading, setLoading]       = useState(true)
  const [loadError, setLoadError]   = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [activeTab, setActiveTab]   = useState('team')
  const [modalOpen, setModalOpen]   = useState(false)
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [selectedMember, setSelectedMember] = useState<any>(null)

  // ── Absences (directory, HR file and the Absences tab all read these) ────────
  const [absences, setAbsences]         = useState<any[]>([])
  const [absenceModal, setAbsenceModal] = useState<{ member?: any } | null>(null)
  const [openAbsenceId, setOpenAbsenceId] = useState<string | null>(null)

  const [documents, setDocuments] = useState<any[]>([])

  function loadDocuments() {
    fetchJsonOrThrow('/api/staff-documents')
      .then(setDocuments)
      .catch((err) => setLoadError(err.message || t.staffPage.loadStaffError))
  }

  function loadAbsences() {
    fetchJsonOrThrow('/api/staff-absences')
      .then(setAbsences)
      .catch((err) => setLoadError(err.message || t.staffPage.loadStaffError))
  }

  // ── Per-staff schedule visibility (set from each card) ───────────────────────
  const [visibilitySaving, setVisibilitySaving] = useState<string | null>(null)

  async function saveScheduleVisibility(memberId: string, value: string, field: 'future' | 'past' = 'future') {
    setVisibilitySaving(memberId)
    try {
      const res = await fetch(`/api/staff/${memberId}/schedule-visibility`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value, field }),
      })
      if (!res.ok) throw new Error()
      const column = field === 'past' ? 'schedulePastVisibility' : 'scheduleVisibility'
      setStaff(prev => prev.map(m => m.id === memberId ? { ...m, [column]: value } : m))
      setSelectedMember((prev: any) => prev?.id === memberId ? { ...prev, [column]: value } : prev)
    } catch {
      alert(t.staffPage.scheduleAccessError)
    } finally {
      setVisibilitySaving(null)
    }
  }

  // ── Payroll tab state ────────────────────────────────────────────────────────
  const [payrollRecords, setPayrollRecords] = useState<any[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyTab, setHistoryTab]         = useState<'batches' | 'employee'>('batches')
  const [expandedBatches, setExpandedBatches] = useState<Set<string>>(new Set())
  const [expandedEmpRows, setExpandedEmpRows] = useState<Set<string>>(new Set())
  const [reportStaffId, setReportStaffId]   = useState('')
  const [reportFrom, setReportFrom]         = useState('')
  const [reportTo, setReportTo]             = useState('')

  // Date range
  const today = localDateStr()
  // Pay weeks run Monday to Sunday.
  const [fromDate, setFromDate] = useState(() => payWeek(0).from)
  const [toDate, setToDate] = useState(() => payWeek(0).to)

  // Calculation state
  const [calcRows, setCalcRows]       = useState<CalcRow[]>([])
  const [calcLoading, setCalcLoading] = useState(false)
  const [calculated, setCalculated]   = useState(false)

  // Per-row edits
  const [rowEdits, setRowEdits] = useState<Record<string, RowEdits>>({})

  // Unchecked days per userId (daily employees): days excluded from pay
  const [uncheckedDays, setUncheckedDays] = useState<Record<string, Set<string>>>({})

  // Paying state
  const [payingIds, setPayingIds]         = useState<Set<string>>(new Set())
  const [paidThisBatch, setPaidThisBatch] = useState<Set<string>>(new Set())
  // Employees whose detail is open in the calculated payroll; all closed
  // after each calculation.
  const [openRows, setOpenRows] = useState<Set<string>>(new Set())

  // Tip fund for the calculated period and each person's share of it
  const [tipFund, setTipFund]         = useState<TipFund | null>(null)
  const [tipLoading, setTipLoading]   = useState(false)
  const [tipError, setTipError]       = useState<string | null>(null)
  const [tipShares, setTipShares]     = useState<Record<string, string>>({})
  const [tipSelected, setTipSelected] = useState<Set<string>>(new Set())
  // Rows whose pay voucher should NOT be emailed this time (ticked by default).
  const [voucherSkip, setVoucherSkip] = useState<Set<string>>(new Set())
  const [voucherSending, setVoucherSending] = useState<Set<string>>(new Set())

  async function resendVoucher(r: any) {
    if (!confirm(t.staffPage.voucherResendConfirm(r.staff?.name || ''))) return
    setVoucherSending(s => new Set(s).add(r.id))
    try {
      const res  = await fetch(`/api/payroll/${r.id}/voucher`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.sent) {
        setPayrollRecords(prev => prev.map((p: any) => p.id === r.id ? { ...p, voucherSentAt: new Date().toISOString(), voucherSentTo: data.to } : p))
      } else {
        alert(t.staffPage.voucherError(data.reason === 'no_email' ? t.staffPage.voucherNoEmail : (data.error || data.reason || res.statusText)))
      }
    } finally {
      setVoucherSending(s => { const n = new Set(s); n.delete(r.id); return n })
    }
  }

  // Payroll record edit / delete
  const [payEditOpen,   setPayEditOpen]   = useState(false)
  const [payEditRecord, setPayEditRecord] = useState<any>(null)
  const [payEditForm,   setPayEditForm]   = useState({ payDate: '', paymentMethod: '', basePay: '', tipAmount: '', note: '' })
  const [payEditSaving, setPayEditSaving] = useState(false)
  const [payDelTarget,  setPayDelTarget]  = useState<any>(null)
  const [payDelOpen,    setPayDelOpen]    = useState(false)
  const [payDeleting,   setPayDeleting]   = useState(false)

  // Batch delete
  const [batchDelTarget, setBatchDelTarget] = useState<any>(null)
  const [batchDelOpen,   setBatchDelOpen]   = useState(false)
  const [batchDeleting,  setBatchDeleting]  = useState(false)

  // ── Loaders ──────────────────────────────────────────────────────────────────
  function loadStaff() {
    fetchJsonOrThrow('/api/staff')
      .then(d => {
        setStaff(d)
        setLoadError(null)
        setLoading(false)
        setSelectedMember((prev: any) => prev ? (d.find((s: any) => s.id === prev.id) ?? prev) : null)
      })
      .catch((err) => { setLoadError(err.message || t.staffPage.loadStaffError); setLoading(false) })
  }

  function loadHistory() {
    setHistoryLoading(true)
    fetchJsonOrThrow('/api/payroll')
      .then(d => { setPayrollRecords(d); setHistoryError(null); setHistoryLoading(false) })
      .catch((err) => { setHistoryError(err.message || t.staffPage.loadPayrollHistoryError); setHistoryLoading(false) })
  }

  useEffect(() => { loadStaff(); loadAbsences(); loadDocuments() }, [])
  useEffect(() => { if (activeTab === 'payroll') loadHistory() }, [activeTab])

  // ── Helpers ──────────────────────────────────────────────────────────────────
  const initials = (name: string) =>
    name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()

  function setEdit(userId: string, field: keyof RowEdits, value: string) {
    setRowEdits(e => ({ ...e, [userId]: { ...e[userId], [field]: value } }))
  }

  function toggleDay(userId: string, dateStr: string) {
    setUncheckedDays(prev => {
      const next = new Map(Object.entries(prev))
      const cur  = new Set(next.get(userId) || [])
      cur.has(dateStr) ? cur.delete(dateStr) : cur.add(dateStr)
      next.set(userId, cur)
      return Object.fromEntries(next)
    })
  }

  function getActiveDays(row: CalcRow): string[] {
    const unc = uncheckedDays[row.userId] || new Set<string>()
    return row.workedDays.filter(d => !unc.has(d))
  }

  // ── Net amount ───────────────────────────────────────────────────────────────
  function tipOf(row: CalcRow): number {
    return Math.round((parseFloat(tipShares[row.userId] || '0') || 0) * 100) / 100
  }

  // Wage plus this person's share of the tips.
  function netAmount(row: CalcRow): number {
    return parseFloat((wageAmount(row) + tipOf(row)).toFixed(2))
  }

  function wageAmount(row: CalcRow): number {
    const edit    = rowEdits[row.userId]
    const adj     = parseFloat(edit?.adjustment || '0') || 0
    const freq    = row.scheduleType
    const adjType = edit?.adjustType || 'days'

    if (freq === 'daily') {
      const activeDays = getActiveDays(row).length
      const rate       = row.hourlyRate || 0
      if (adjType === 'days') return parseFloat(((activeDays + adj) * rate).toFixed(2))
      return parseFloat((activeDays * rate + adj).toFixed(2))
    }
    return parseFloat((row.baseAmount + adj).toFixed(2))
  }

  const totalPayout = useMemo(
    () => calcRows.filter(r => !paidThisBatch.has(r.userId)).reduce((s, r) => s + netAmount(r), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calcRows, rowEdits, paidThisBatch, uncheckedDays, tipShares]
  )

  // Tips assigned to people still to be paid can't exceed what the fund holds
  // (the fund already excludes what was paid out).
  const tipsAssigned = calcRows.filter(r => !paidThisBatch.has(r.userId)).reduce((s, r) => s + tipOf(r), 0)
  const tipsOver     = !!tipFund && tipsAssigned - tipFund.available > 0.004

  function loadTips(from: string, to: string) {
    setTipLoading(true)
    fetchJsonOrThrow(`/api/payroll/tips?from=${from}&to=${to}`)
      .then(f => { setTipFund(f); setTipError(null) })
      .catch(err => setTipError(err.message || t.staffPage.tips.loadError))
      .finally(() => setTipLoading(false))
  }

  // ── Calculate ────────────────────────────────────────────────────────────────
  async function calculate() {
    setCalcLoading(true)
    setCalculated(false)
    setPaidThisBatch(new Set())
    setTipShares({})
    setTipFund(null)
    try {
      const res  = await fetch(`/api/payroll/calculate?from=${fromDate}&to=${toDate}`)
      const rows: CalcRow[] = await res.json()
      setCalcRows(rows)
      // Whoever was already paid for this period comes in locked, out of the
      // total and of "Pay all".
      setPaidThisBatch(new Set(rows.filter(r => r.alreadyPaid).map(r => r.userId)))
      setOpenRows(new Set())

      const edits: Record<string, RowEdits>     = {}
      const unc:   Record<string, Set<string>>  = {}
      rows.forEach(r => {
        edits[r.userId] = { adjustment: '0', adjustType: 'days', method: 'check', notes: '' }
        unc[r.userId]   = new Set()
      })
      setRowEdits(edits)
      setUncheckedDays(unc)
      setTipSelected(new Set(rows.filter(workedInPeriod).map(r => r.userId)))
      loadTips(fromDate, toDate)
      setCalculated(true)
    } finally {
      setCalcLoading(false)
    }
  }

  // Unticking someone also drops whatever share they had.
  function toggleTipPerson(userId: string) {
    const wasOn = tipSelected.has(userId)
    setTipSelected(prev => {
      const next = new Set(prev)
      if (wasOn) next.delete(userId); else next.add(userId)
      return next
    })
    if (wasOn) setTipShares(s => ({ ...s, [userId]: '' }))
  }

  // ── Pay one employee ─────────────────────────────────────────────────────────
  async function payOne(row: CalcRow) {
    const freq   = row.scheduleType
    const edit   = rowEdits[row.userId] || { adjustment: '0', adjustType: 'days', method: 'check', notes: '' }
    const amount = wageAmount(row)

    const body: any = {
      userId:        row.userId,
      periodFrom:    fromDate,
      periodTo:      toDate,
      // The day it is paid, never later: a week paid on Friday still ends on Sunday.
      payDate:       toDate < today ? toDate : today,
      paymentMethod: edit.method,
      notes:         edit.notes?.trim() || '',
      tipAmount:     tipOf(row),
      // Emailed after the payment is saved, unless unticked on this row.
      sendVoucher:   !!row.voucherTo && !voucherSkip.has(row.userId),
      // Earlier payroll in this period that the calculation already left out.
      knownPaidIds:  (row.paidRecords ?? []).map(p => p.id),
    }

    if (freq === 'daily') {
      const activeDaysList = getActiveDays(row)
      const adj            = parseFloat(edit.adjustment || '0') || 0
      const adjType        = edit.adjustType || 'days'
      body.daysWorked      = adjType === 'days' ? activeDaysList.length + adj : activeDaysList.length
      body.workedDates     = activeDaysList
    } else if (freq === 'per_service') {
      body.count1BR   = row.count1BR
      body.count2BR   = row.count2BR
      body.count3BR   = row.count3BR
      body.countExtra = row.countExtra
    } else {
      body.daysWorked = null
    }

    // Always the amount on screen, so the per-service adjustment is paid too
    // (the counts still go along for the breakdown note).
    body.overrideAmount = amount

    setPayingIds(p => new Set(p).add(row.userId))
    try {
      const res = await fetch('/api/payroll', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      })
      if (res.ok) {
        setPaidThisBatch(p => new Set(p).add(row.userId))
        loadHistory()
        if (body.tipAmount > 0) loadTips(fromDate, toDate)
      } else {
        const err = await res.json().catch(() => ({}))
        alert(t.staffPage.payError(row.name, err.error || res.statusText))
        return false
      }
    } finally {
      setPayingIds(p => { const n = new Set(p); n.delete(row.userId); return n })
    }
  }

  async function payAll() {
    const unpaid = calcRows.filter(r => !paidThisBatch.has(r.userId))
    // Stop at the first failure instead of alerting once per person.
    for (const row of unpaid) if (await payOne(row) === false) break
  }

  // ── History grouped by batch ─────────────────────────────────────────────────
  const historyBatches = useMemo(() => {
    const map = new Map<string, { key: string; payDate: string; periodFrom: string; periodTo: string; records: any[]; total: number }>()
    for (const r of payrollRecords) {
      const pd  = r.payDate?.split('T')[0]    || ''
      const pf  = r.periodFrom?.split('T')[0] || ''
      const pt  = r.periodTo?.split('T')[0]   || ''
      const key = `${pd}|${pf}|${pt}`
      if (!map.has(key)) map.set(key, { key, payDate: pd, periodFrom: pf, periodTo: pt, records: [], total: 0 })
      const batch = map.get(key)!
      batch.records.push(r)
      batch.total += Number(r.netPay) || 0
    }
    return Array.from(map.values()).sort((a, b) => b.payDate.localeCompare(a.payDate))
  }, [payrollRecords])

  // ── Employee report ──────────────────────────────────────────────────────────
  const reportResults = useMemo(() => {
    if (!reportStaffId) return []
    return payrollRecords
      .filter(r => {
        if (r.userId !== reportStaffId) return false
        const pd = r.payDate?.split('T')[0] || ''
        if (reportFrom && pd < reportFrom) return false
        if (reportTo   && pd > reportTo)   return false
        return true
      })
      .sort((a, b) => (b.payDate || '').localeCompare(a.payDate || ''))
  }, [payrollRecords, reportStaffId, reportFrom, reportTo])

  function toggleEmpRow(key: string) {
    setExpandedEmpRows(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n })
  }
  function toggleBatch(key: string) {
    setExpandedBatches(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n })
  }

  // ── Payroll record handlers ──────────────────────────────────────────────────
  function openPayEdit(r: any) {
    const notes = r.analysisNotes || ''
    const sep   = notes.indexOf(' · ')
    const note  = sep >= 0 ? notes.slice(sep + 3) : ''
    setPayEditRecord(r)
    setPayEditForm({ payDate: r.payDate?.split('T')[0] || '', paymentMethod: r.paymentMethod || 'check', basePay: (Number(r.netPay) - (Number(r.tipAmount) || 0)).toFixed(2), tipAmount: (Number(r.tipAmount) || 0).toFixed(2), note })
    setPayEditOpen(true)
  }

  async function savePayEdit() {
    if (!payEditRecord) return
    setPayEditSaving(true)
    try {
      const notes     = payEditRecord.analysisNotes || ''
      const sep       = notes.indexOf(' · ')
      const breakdown = sep >= 0 ? notes.slice(0, sep) : notes
      const newNotes  = [breakdown, payEditForm.note.trim()].filter(Boolean).join(' · ')
      const res = await fetch(`/api/payroll/${payEditRecord.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          payDate: payEditForm.payDate, paymentMethod: payEditForm.paymentMethod,
          basePay: parseFloat(payEditForm.basePay) || 0, tipAmount: parseFloat(payEditForm.tipAmount) || 0,
          analysisNotes: newNotes,
        }),
      })
      if (res.ok) { setPayEditOpen(false); loadHistory() }
      else {
        const err = await res.json().catch(() => ({}))
        alert(t.staffPage.payError(payEditRecord.staff?.name || '', err.error || res.statusText))
      }
    } finally {
      setPayEditSaving(false)
    }
  }

  async function confirmBatchDelete() {
    if (!batchDelTarget) return
    setBatchDeleting(true)
    try {
      await Promise.all(batchDelTarget.records.map((r: any) => fetch(`/api/payroll/${r.id}`, { method: 'DELETE' })))
      const ids = new Set(batchDelTarget.records.map((r: any) => r.id))
      setPayrollRecords(prev => prev.filter((r: any) => !ids.has(r.id)))
      setBatchDelOpen(false); setBatchDelTarget(null)
    } finally { setBatchDeleting(false) }
  }

  async function confirmPayDelete() {
    if (!payDelTarget) return
    setPayDeleting(true)
    try {
      const res = await fetch(`/api/payroll/${payDelTarget.id}`, { method: 'DELETE' })
      if (res.ok) {
        setPayrollRecords(prev => prev.filter((r: any) => r.id !== payDelTarget.id))
        setPayDelOpen(false); setPayDelTarget(null)
      }
    } finally { setPayDeleting(false) }
  }

  // ── History detail panel (reusable) ─────────────────────────────────────────
  function PayrollDetail({ r }: { r: any }) {
    const base   = Number(r.basePay) || 0
    const net    = Number(r.netPay)  || 0
    const tips   = Number(r.tipAmount) || 0
    const adj    = parseFloat((net - base - tips).toFixed(2))
    const notes  = r.analysisNotes || ''
    const sep    = notes.indexOf(' · ')
    const bkd    = sep >= 0 ? notes.slice(0, sep) : notes
    const note   = sep >= 0 ? notes.slice(sep + 3) : ''

    // Dates stored as "dates:YYYY-MM-DD,YYYY-MM-DD,..."
    const hasDates  = bkd.startsWith('dates:')
    const datesList = hasDates ? bkd.replace('dates:', '').split(',').filter(Boolean) : []

    // Service breakdown stored as "1BR×N($P) + 2BR×N($P) + 3BR×N($P) + Extra×N($P)"
    const svcChips = (!hasDates && r.paymentType === 'per_job')
      ? bkd.split(' + ').map((p: string) => {
          const m = p.match(/^(\w+)×(\d+)\(\$(\d+(?:\.\d+)?)\)$/)
          return m ? { type: m[1], count: parseInt(m[2]), rate: m[3] } : null
        }).filter((s: any) => s !== null && s.count > 0)
      : []

    const typeLabel = t.staffPage.payTypeLabels[r.paymentType] || t.staffPage.payTypeLabels.daily

    const svcColors: Record<string, string> = {
      '1BR': 'bg-[rgba(79,142,247,0.1)] border-[rgba(79,142,247,0.3)] text-[#4f8ef7]',
      '2BR': 'bg-[rgba(167,139,250,0.1)] border-[rgba(167,139,250,0.3)] text-[#a78bfa]',
      '3BR': 'bg-[rgba(245,158,11,0.1)] border-[rgba(245,158,11,0.3)] text-[#f59e0b]',
      'Extra': 'bg-[rgba(56,217,169,0.1)] border-[rgba(56,217,169,0.3)] text-[#38d9a9]',
    }

    return (
      <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#2a2f3d] flex items-center justify-between bg-[rgba(56,217,169,0.04)]">
          <span className="text-[9px] font-bold text-[#6b7280] uppercase tracking-wider">{t.staffPage.paymentDetail}</span>
          <span className="text-sm font-bold text-[#38d9a9]">${net.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
        </div>

        <div className="divide-y divide-[#1e2330]">
          {/* Pay type + Method */}
          <div className="px-4 py-2.5 grid grid-cols-2 gap-x-6">
            <div>
              <div className="text-[9px] text-[#6b7280] uppercase font-bold mb-1">{t.staffPage.payType}</div>
              <span className={`inline-block px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                r.paymentType === 'per_job'   ? 'bg-[rgba(167,139,250,0.15)] text-[#a78bfa]' :
                r.paymentType === 'fixed_day' ? 'bg-[rgba(79,142,247,0.15)] text-[#4f8ef7]'  :
                                                'bg-[rgba(167,139,250,0.15)] text-[#a78bfa]'
              }`}>{typeLabel}</span>
            </div>
            <div>
              <div className="text-[9px] text-[#6b7280] uppercase font-bold mb-1">{t.staffPage.method}</div>
              <div className="text-xs font-semibold text-[#e8eaf0]">{payMethodLabel(t, r.paymentMethod)}</div>
            </div>
          </div>

          {/* Days worked — count + date chips */}
          {r.daysWorked != null && (
            <div className="px-4 py-2.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] text-[#6b7280]">{t.staffPage.daysWorked}</span>
                <span className="font-semibold text-[#a78bfa]">{t.staffPage.dayCount(r.daysWorked)}</span>
              </div>
              {datesList.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {datesList.map((d: string) => (
                    <span key={d} className="px-2 py-1 rounded-md bg-[rgba(167,139,250,0.08)] border border-[rgba(167,139,250,0.25)] text-[9px] font-medium text-[#a78bfa]">
                      {fmtDay(d)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Services — count + type chips */}
          {r.servicesCount != null && r.paymentType === 'per_job' && (
            <div className="px-4 py-2.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] text-[#6b7280]">{t.staffPage.servicesCompleted}</span>
                <span className="font-semibold text-[#a78bfa]">{t.staffPage.serviceCount(r.servicesCount)}</span>
              </div>
              {svcChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {svcChips.map((s: any) => (
                    <div key={s.type} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border ${svcColors[s.type] || svcColors['Extra']}`}>
                      <span className="text-[9px] font-bold uppercase">{s.type}</span>
                      <span className="text-sm font-bold leading-none">{s.count}</span>
                      <span className="text-[9px] opacity-70 border-l border-current pl-2">${s.rate}/ea</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Base pay */}
          <div className="px-4 py-2.5 flex items-center justify-between">
            <span className="text-[10px] text-[#6b7280]">{t.staffPage.basePay}</span>
            <span className="font-semibold text-[#e8eaf0]">${base.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
          </div>

          {/* Adjustment */}
          {adj !== 0 && (
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[10px] text-[#6b7280]">{t.staffPage.adjustment}</span>
              <span className={`font-semibold ${adj > 0 ? 'text-[#38d9a9]' : 'text-[#f87171]'}`}>
                {adj > 0 ? '+' : ''}${adj.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </span>
            </div>
          )}

          {/* Tip share */}
          {tips > 0 && (
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[10px] text-[#6b7280]">{t.staffPage.tipShare}</span>
              <span className="font-semibold text-[#38d9a9]">+${tips.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
            </div>
          )}

          {/* Net pay */}
          <div className="px-4 py-2.5 flex items-center justify-between bg-[rgba(56,217,169,0.04)]">
            <span className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{t.staffPage.netPay}</span>
            <span className="text-sm font-bold text-[#38d9a9]">${net.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
          </div>

          {/* Status */}
          <div className="px-4 py-2.5 flex items-center justify-between">
            <span className="text-[10px] text-[#6b7280]">{t.staffPage.status}</span>
            <span className={`font-semibold capitalize ${r.status === 'paid' ? 'text-[#38d9a9]' : 'text-[#f59e0b]'}`}>{r.status}</span>
          </div>

          {/* Raw breakdown fallback for old records */}
          {bkd && !hasDates && svcChips.length === 0 && (
            <div className="px-4 py-2.5">
              <div className="text-[9px] text-[#6b7280] uppercase font-bold mb-1.5">{t.staffPage.breakdown}</div>
              <div className="text-[10px] text-[#c4c9d8] leading-relaxed">{bkd}</div>
            </div>
          )}

          {/* User note */}
          {note && (
            <div className="px-4 py-2.5">
              <div className="text-[9px] text-[#6b7280] uppercase font-bold mb-1">{t.staffPage.note}</div>
              <div className="text-[10px] text-[#4f8ef7] leading-relaxed">{note}</div>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  if (sessionStatus === 'authenticated' && !isAdmin) {
    return <div className="text-center py-16 text-xs text-[#6b7280]">{t.staffHr.adminOnly}</div>
  }

  const absenceOverlays = (
    <>
      {absenceModal && (
        <AbsenceModal
          staff={staff}
          absences={absences}
          member={absenceModal.member}
          onClose={() => setAbsenceModal(null)}
          onSaved={() => { setAbsenceModal(null); loadAbsences() }}
        />
      )}
      {openAbsenceId && (
        <AbsenceDrawer
          absenceId={openAbsenceId}
          staff={staff}
          absences={absences}
          onClose={() => setOpenAbsenceId(null)}
          onChanged={loadAbsences}
          onOpenMember={member => { setOpenAbsenceId(null); setSelectedMember(member) }}
        />
      )}
    </>
  )

  if (selectedMember) {
    return (
      <>
      <StaffProfile
        member={selectedMember}
        staff={staff}
        absences={absences}
        documents={documents}
        onDocumentsChanged={loadDocuments}
        onOpenAbsence={a => setOpenAbsenceId(a.id)}
        onRegisterAbsence={() => setAbsenceModal({ member: selectedMember })}
        onBack={() => setSelectedMember(null)}
        onSelect={setSelectedMember}
        onSaved={updated => {
          setStaff(prev => prev.map(m => m.id === updated.id ? updated : m))
          setSelectedMember(updated)
        }}
        visibilitySaving={visibilitySaving === selectedMember.id}
        onVisibilityChange={saveScheduleVisibility}
      />
      {absenceOverlays}
      </>
    )
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-[#e8eaf0]">{t.nav.staff}</h1>
          <p className="text-xs text-[#6b7280] mt-0.5">{t.staffPage.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAbsenceModal({})}
            className="flex items-center gap-2 px-4 py-2 border border-[#2a2f3d] text-[#6b7280] hover:text-[#e8eaf0] hover:border-[#343c52] text-sm font-semibold rounded-lg transition-colors"
          >
            <CalendarDays size={15} />{t.staffAbsence.register}
          </button>
          <button
            onClick={() => setGroupsOpen(true)}
            className="flex items-center gap-2 px-4 py-2 border border-[#2a2f3d] text-[#6b7280] hover:text-[#e8eaf0] hover:border-[#343c52] text-sm font-semibold rounded-lg transition-colors"
          >
            <Users size={15} />{t.staffPage.groups.manage}
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[#4f8ef7] hover:bg-[#3a7ee0] text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <Plus size={15} />{t.staffPage.newStaffMember}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[#2a2f3d]">
        {[
          { key: 'team',    label: `👥 ${t.staffPage.tabTeam}` },
          { key: 'absences', label: `🗓 ${t.staffAbsence.tab}`, count: absences.filter(a => a.status === 'pending').length },
          {
            key: 'compliance',
            label: `📋 ${t.staffDocs.tab}`,
            count: staff.filter(m => m.status !== 'inactive').reduce((s, m) => s + complianceOf(m, documents, localDateStr()).alerts, 0),
          },
          { key: 'payroll', label: `💰 ${t.staffPage.tabPayroll}` },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === tab.key ? 'border-[#4f8ef7] text-[#4f8ef7]' : 'border-transparent text-[#6b7280] hover:text-[#e8eaf0]'
            }`}
          >
            {tab.label}
            {!!tab.count && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(245,158,11,0.15)] text-[#f59e0b]">{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Team Tab ─────────────────────────────────────────────────────────── */}
      {activeTab === 'team' && (
        <div className="space-y-3">
          {loadError && <ErrorBanner message={loadError} onRetry={loadStaff} />}
          {loading
            ? <div className="text-center py-10 text-[#6b7280] text-xs">{t.staffPage.loading}</div>
            : <StaffDirectory staff={staff} absences={absences} documents={documents} onOpen={setSelectedMember} onOpenAbsence={a => setOpenAbsenceId(a.id)} />}
        </div>
      )}

      {/* ── Compliance Tab ───────────────────────────────────────────────────── */}
      {activeTab === 'compliance' && (
        <ComplianceMatrix staff={staff} documents={documents} onOpen={setSelectedMember} />
      )}

      {/* ── Absences Tab ─────────────────────────────────────────────────────── */}
      {activeTab === 'absences' && (
        <StaffAbsences staff={staff} absences={absences} onOpen={a => setOpenAbsenceId(a.id)} />
      )}

      {/* ── Payroll Tab ───────────────────────────────────────────────────────── */}
      {activeTab === 'payroll' && (
        <div className="space-y-4">
          {historyError && <ErrorBanner message={historyError} onRetry={loadHistory} />}

          {/* ── Date range + Calculate ───────────────────────────────────────── */}
          <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl p-5">
            <div className="flex items-end gap-4 flex-wrap">
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">
                  <CalendarDays size={9} className="inline mr-1" />{t.staffPage.from}
                </label>
                <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
                  className="px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
              </div>
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">
                  <CalendarDays size={9} className="inline mr-1" />{t.staffPage.to}
                </label>
                <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
                  className="px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
              </div>

              <div className="flex gap-1.5 flex-wrap">
                {[
                  { label: t.staffPage.thisWeek, fn: () => {
                    const w = payWeek(0); setFromDate(w.from); setToDate(w.to)
                  }},
                  { label: t.staffPage.lastWeek, fn: () => {
                    const w = payWeek(-1); setFromDate(w.from); setToDate(w.to)
                  }},
                  { label: t.staffPage.thisMonth, fn: () => {
                    const d = new Date()
                    setFromDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`); setToDate(today)
                  }},
                ].map(p => (
                  <button key={p.label} onClick={p.fn}
                    className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border border-[#2a2f3d] text-[#6b7280] hover:text-[#e8eaf0] hover:border-[#4f8ef7] transition-all">
                    {p.label}
                  </button>
                ))}
              </div>

              <button onClick={calculate} disabled={calcLoading || !fromDate || !toDate}
                className="flex items-center gap-2 px-5 py-2 bg-[#4f8ef7] hover:bg-[#3a7ee0] disabled:opacity-40 text-white text-xs font-bold rounded-lg transition-all ml-auto">
                {calcLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                {calcLoading ? t.staffPage.calculating : t.staffPage.calculatePayroll}
              </button>
            </div>
          </div>

          {/* ── Tips of the period ───────────────────────────────────────────── */}
          {calculated && (
            <PayrollTips
              fund={tipFund}
              loading={tipLoading}
              error={tipError}
              people={calcRows.map(r => ({ userId: r.userId, name: r.name, paid: paidThisBatch.has(r.userId) }))}
              selected={tipSelected}
              onToggle={toggleTipPerson}
              shares={tipShares}
              onShares={setTipShares}
            />
          )}

          {/* ── Results ──────────────────────────────────────────────────────── */}
          {calculated && (
            <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-hidden">
              {/* Header */}
              <div className="px-5 py-4 border-b border-[#2a2f3d] flex items-center justify-between flex-wrap gap-3">
                <div>
                  <div className="text-sm font-bold text-[#e8eaf0] flex items-center gap-2">
                    <DollarSign size={14} className="text-[#38d9a9]" />
                    {t.staffPage.payrollRangeTitle(fmt(fromDate), fmt(toDate))}
                  </div>
                  <div className="text-[10px] text-[#6b7280] mt-0.5">{t.staffPage.employeeCount(calcRows.length)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={() => setOpenRows(openRows.size > 0 ? new Set() : new Set(calcRows.map(r => r.userId)))}
                    className="text-[10px] font-semibold text-[#6b7280] hover:text-[#e8eaf0] transition-colors">
                    {openRows.size > 0 ? t.staffPage.collapseAll : t.staffPage.expandAll}
                  </button>
                  <div className="text-xs font-bold text-[#38d9a9]">
                    {t.staffPage.total}: ${totalPayout.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <button onClick={payAll} disabled={payingIds.size > 0 || paidThisBatch.size === calcRows.length || tipsOver || tipLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-[#38d9a9] hover:bg-[#2bc99a] disabled:opacity-40 text-[#0a0d14] text-xs font-bold rounded-lg transition-all">
                    <DollarSign size={12} />{t.staffPage.payAll}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#2a2f3d]">
                {calcRows.map(row => {
                  const isPaid   = paidThisBatch.has(row.userId)
                  const isPaying = payingIds.has(row.userId)
                  const edit     = rowEdits[row.userId] || { adjustment: '0', adjustType: 'days', method: 'check', notes: '' }
                  const freq     = row.scheduleType
                  const isDaily  = freq === 'daily'
                  const isPerSvc = freq === 'per_service'
                  const isFixed  = !isDaily && !isPerSvc
                  const net      = netAmount(row)
                  const rates    = row.payRates || {} as any
                  const activeDays = isDaily ? getActiveDays(row) : []
                  const unc        = uncheckedDays[row.userId] || new Set<string>()

                  const isOpen   = openRows.has(row.userId)
                  const lastPaid = row.paidRecords?.[row.paidRecords.length - 1]

                  return (
                    <div key={row.userId} className={`transition-colors ${isPaid ? 'bg-[rgba(107,114,128,0.06)]' : ''}`}>

                      {/* ── Employee header (always visible) ── */}
                      <button type="button" aria-expanded={isOpen}
                        onClick={() => setOpenRows(s => { const n = new Set(s); n.has(row.userId) ? n.delete(row.userId) : n.add(row.userId); return n })}
                        className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-[rgba(255,255,255,0.02)] transition-colors">
                        {isOpen ? <ChevronUp size={14} className="text-[#6b7280] flex-shrink-0" /> : <ChevronDown size={14} className="text-[#6b7280] flex-shrink-0" />}
                        <div className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0"
                          style={isPaid ? { background: 'rgba(107,114,128,0.18)', color: '#6b7280' } : { background: 'rgba(79,142,247,0.2)', color: '#4f8ef7' }}>
                          {initials(row.name)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className={`text-xs font-semibold truncate ${isPaid ? 'text-[#6b7280]' : 'text-[#e8eaf0]'}`}>{row.name}</div>
                          <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                            isPaid   ? 'bg-[rgba(107,114,128,0.15)] text-[#6b7280]' :
                            isPerSvc || isDaily ? 'bg-[rgba(167,139,250,0.15)] text-[#a78bfa]' :
                            'bg-[rgba(79,142,247,0.15)] text-[#4f8ef7]'
                          }`}>
                            {PAY_FREQUENCIES.find(f => f.value === freq)?.label || freq}
                          </span>
                          {row.isOwner && (
                            <span className={`inline-block mt-0.5 ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              isPaid ? 'bg-[rgba(107,114,128,0.15)] text-[#6b7280]' : 'bg-[rgba(245,158,11,0.15)] text-[#f59e0b]'
                            }`}>
                              {row.jobTitle || t.staffPage.ownerBadge}
                            </span>
                          )}
                          {(row.pendingServices?.length ?? 0) > 0 && !row.alreadyPaid && (
                            <span className="inline-flex items-center gap-1 mt-0.5 ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[rgba(245,158,11,0.15)] text-[#f59e0b]">
                              <AlertTriangle size={9} />{t.staffPage.pendingSvcBadge(row.pendingServices!.length)}
                            </span>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className={`text-sm font-bold ${isPaid ? 'text-[#6b7280]' : 'text-[#e8eaf0]'}`}>
                            ${(row.alreadyPaid && lastPaid ? lastPaid.netPay : net).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                          {row.alreadyPaid && lastPaid && (
                            <div className="text-[9px] text-[#6b7280]">#{lastPaid.payrollNumber}</div>
                          )}
                        </div>
                        <span className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold whitespace-nowrap flex-shrink-0 ${
                          isPaid ? 'bg-[rgba(107,114,128,0.15)] text-[#9ca3af]' : 'bg-[rgba(245,158,11,0.12)] text-[#f59e0b]'
                        }`}>
                          {isPaid && <CheckCircle2 size={11} />}
                          {isPaid ? (row.alreadyPaid ? t.staffPage.alreadyPaid : t.staffPage.paid) : t.staffPage.pending}
                        </span>
                      </button>

                      {isOpen && (<>
                      {/* ── Employee detail ── */}
                      <div className="px-5 pt-1 pb-2 pl-[4.25rem] grid grid-cols-[1fr_auto] gap-6 items-start">

                        {/* Col 2: Breakdown */}
                        <div className="space-y-2.5">

                          {/* Payroll already recorded in this period */}
                          {(row.paidRecords?.length ?? 0) > 0 && (
                            <div className="text-[10px] text-[#38d9a9] space-y-0.5">
                              {row.paidRecords!.map(p => (
                                <div key={p.id}>{t.staffPage.alreadyPaidRecord(p.payrollNumber, fmt(p.periodFrom), fmt(p.periodTo), p.netPay.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</div>
                              ))}
                              {!row.alreadyPaid && <div className="text-[#6b7280]">{t.staffPage.onlyPendingShown}</div>}
                            </div>
                          )}

                          {/* Services not completed yet: not in this pay */}
                          {(row.pendingServices?.length ?? 0) > 0 && (
                            <div className="rounded-lg border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.08)] px-3 py-2 space-y-1">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#f59e0b]">
                                <AlertTriangle size={12} />{t.staffPage.pendingSvcTitle(row.pendingServices!.length)}
                              </div>
                              {row.pendingServices!.map(s => (
                                <div key={s.serviceId} className="text-[10px] text-[#e8eaf0]">
                                  {fmt(s.date)} · {s.time} · #{s.serviceNumber} {s.client}{s.address ? ` · ${s.address}` : ''}
                                  <span className="ml-1.5 text-[#f59e0b]">
                                    {t.staffPage.pendingSvcStatus[s.date > today ? 'upcoming' : s.status] ?? s.status}
                                  </span>
                                </div>
                              ))}
                              <div className="text-[10px] text-[#6b7280]">{t.staffPage.pendingSvcNote}</div>
                            </div>
                          )}

                          {/* ── DAILY: interactive day checkboxes ── */}
                          {isDaily && (
                            <>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] text-[#6b7280]">
                                  {t.staffPage.daysOfTotal(activeDays.length, row.workedDays.length)} · ${row.hourlyRate?.toLocaleString()}/{t.staffPage.day}
                                </span>
                                {activeDays.length !== row.workedDays.length && (
                                  <span className="text-[9px] text-[#a78bfa] font-medium">
                                    {t.staffPage.excludedCount(row.workedDays.length - activeDays.length)}
                                  </span>
                                )}
                              </div>

                              {row.workedDays.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {row.workedDays.map(d => {
                                    const checked = !unc.has(d)
                                    return (
                                      <button
                                        key={d}
                                        disabled={isPaid}
                                        onClick={() => toggleDay(row.userId, d)}
                                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-medium transition-all disabled:cursor-not-allowed ${
                                          checked
                                            ? 'bg-[rgba(167,139,250,0.08)] border-[rgba(167,139,250,0.3)] text-[#a78bfa] hover:bg-[rgba(167,139,250,0.15)]'
                                            : 'bg-[rgba(248,113,113,0.06)] border-[rgba(248,113,113,0.2)] text-[#f87171] opacity-60 line-through hover:opacity-80'
                                        }`}
                                      >
                                        <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0 transition-all ${
                                          checked ? 'bg-[#a78bfa] border-[#a78bfa]' : 'border-[#3a4155] bg-transparent'
                                        }`}>
                                          {checked && <Check size={9} className="text-white" strokeWidth={3} />}
                                        </div>
                                        {fmtDay(d)}
                                      </button>
                                    )
                                  })}
                                </div>
                              ) : (
                                <div className="text-[10px] text-[#4b5568] italic">{t.staffPage.noServiceDaysFound}</div>
                              )}

                              {/* Adjustment for daily */}
                              <div className="flex items-center gap-2 pt-0.5">
                                <span className="text-[10px] text-[#6b7280]">{t.staffPage.adjustmentLabel}</span>
                                <div className="flex rounded-lg overflow-hidden border border-[#2a2f3d]">
                                  {(['days', 'money'] as const).map(adjType => (
                                    <button key={adjType} disabled={isPaid}
                                      onClick={() => setEdit(row.userId, 'adjustType', adjType)}
                                      className={`px-2 py-1 text-[10px] font-bold transition-colors disabled:opacity-40 ${
                                        edit.adjustType === adjType ? 'bg-[#4f8ef7] text-white' : 'bg-[#1e2330] text-[#6b7280] hover:text-[#e8eaf0]'
                                      }`}>
                                      {adjType === 'days' ? t.staffPage.days : '$'}
                                    </button>
                                  ))}
                                </div>
                                <input type="number" step={edit.adjustType === 'money' ? '1' : '0.5'} min="-9999" max="9999"
                                  value={edit.adjustment} disabled={isPaid}
                                  onChange={e => setEdit(row.userId, 'adjustment', e.target.value)}
                                  className="w-20 px-2 py-1 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] text-center focus:outline-none focus:border-[#4f8ef7] disabled:opacity-40 transition-colors"
                                />
                                <span className="text-[10px] text-[#6b7280]">
                                  {edit.adjustType === 'days' ? t.staffPage.extraDays : t.staffPage.dollars}
                                </span>
                              </div>
                            </>
                          )}

                          {/* ── PER SERVICE: room counts ── */}
                          {isPerSvc && (
                            <>
                              <div className="text-[10px] text-[#6b7280]">{t.staffPage.servicesInPeriod}</div>
                              <div className="flex items-center gap-2 flex-wrap">
                                {[
                                  { key: 'count1BR',   label: '1BR',  rate: rates.per1BR,   color: '#4f8ef7' },
                                  { key: 'count2BR',   label: '2BR',  rate: rates.per2BR,   color: '#a78bfa' },
                                  { key: 'count3BR',   label: '3BR',  rate: rates.per3BR,   color: '#f59e0b' },
                                  { key: 'countExtra', label: '+Fee', rate: rates.extraFee, color: '#38d9a9' },
                                ].map(({ key, label, rate, color }) => (
                                  <div key={key} className="flex items-center gap-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg px-3 py-2">
                                    <div>
                                      <div className="text-[9px] font-bold uppercase" style={{ color }}>{label}</div>
                                      <div className="text-sm font-bold text-[#e8eaf0]">{(row as any)[key]}</div>
                                    </div>
                                    {rate ? <div className="text-[9px] text-[#6b7280] border-l border-[#2a2f3d] pl-2">${Number(rate).toLocaleString()}/ea</div> : null}
                                  </div>
                                ))}
                              </div>
                              <div className="flex items-center gap-2 pt-0.5">
                                <span className="text-[10px] text-[#6b7280]">{t.staffPage.adjustmentDollarsLabel}</span>
                                <input type="number" step="1" min="-9999" value={edit.adjustment} disabled={isPaid}
                                  onChange={e => setEdit(row.userId, 'adjustment', e.target.value)}
                                  className="w-20 px-2 py-1 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] text-center focus:outline-none focus:border-[#4f8ef7] disabled:opacity-40 transition-colors"
                                  placeholder="0" />
                              </div>
                            </>
                          )}

                          {/* ── FIXED ── */}
                          {isFixed && (
                            <>
                              <div className="text-[10px] text-[#6b7280]">
                                {t.staffPage.fixedPay} · {PAY_FREQUENCIES.find(f => f.value === freq)?.label}
                              </div>
                              <div className="flex items-center gap-4">
                                <div className="text-sm font-bold text-[#e8eaf0]">
                                  ${row.hourlyRate?.toLocaleString('en-US', { minimumFractionDigits: 2 }) || '0.00'}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] text-[#6b7280]">{t.staffPage.adjustmentDollarsLabel}</span>
                                  <input type="number" step="1" min="-9999" value={edit.adjustment} disabled={isPaid}
                                    onChange={e => setEdit(row.userId, 'adjustment', e.target.value)}
                                    className="w-20 px-2 py-1 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] text-center focus:outline-none focus:border-[#4f8ef7] disabled:opacity-40 transition-colors"
                                    placeholder="0" />
                                </div>
                              </div>
                            </>
                          )}
                        </div>

                        {/* Col 3: Amount + Method + Pay */}
                        <div className="flex flex-col items-end gap-2 pt-0.5">
                          {/* Amount */}
                          <div className="text-right">
                            <div className={`text-lg font-bold ${isPaid ? 'text-[#6b7280]' : 'text-[#e8eaf0]'}`}>
                              ${net.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            {isDaily && activeDays.length > 0 && (
                              <div className="text-[9px] text-[#6b7280]">
                                {t.staffPage.daysAtRate(activeDays.length, row.hourlyRate ?? 0)}
                                {parseFloat(edit.adjustment || '0') !== 0 && (
                                  <span className="text-[#a78bfa] ml-1">
                                    {parseFloat(edit.adjustment) > 0 ? '+' : ''}{edit.adjustment}
                                    {edit.adjustType === 'days' ? ` ${t.staffPage.day}` : '$'}
                                  </span>
                                )}
                              </div>
                            )}
                            {tipOf(row) > 0 && (
                              <div className="text-[9px] text-[#38d9a9]">
                                {t.staffPage.tipShare} +${tipOf(row).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </div>
                            )}
                          </div>

                          {/* Pay voucher by email */}
                          {row.voucherTo ? (
                            <label title={row.voucherTo}
                              className={`flex items-center gap-1.5 text-[10px] text-[#9ca3af] whitespace-nowrap ${isPaid ? 'opacity-40' : 'cursor-pointer'}`}>
                              <input type="checkbox" disabled={isPaid} checked={!voucherSkip.has(row.userId)}
                                onChange={() => setVoucherSkip(s => { const n = new Set(s); n.has(row.userId) ? n.delete(row.userId) : n.add(row.userId); return n })}
                                className="accent-[#4f8ef7]" />
                              <Mail size={11} />{t.staffPage.voucherEmail}
                            </label>
                          ) : (
                            <span className="text-[10px] text-[#6b7280] whitespace-nowrap" title={t.staffPage.voucherOffHint}>{t.staffPage.voucherOff}</span>
                          )}

                          {/* Method */}
                          <select value={edit.method} disabled={isPaid}
                            onChange={e => setEdit(row.userId, 'method', e.target.value)}
                            className="px-2 py-1.5 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] disabled:opacity-40 transition-colors">
                            {PAY_METHODS.map(m => <option key={m.value} value={m.value}>{t.staffPage.payMethods[m.value]}</option>)}
                          </select>

                          {/* Pay button */}
                          {isPaid ? (
                            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[rgba(107,114,128,0.15)] text-[#9ca3af] text-xs font-semibold whitespace-nowrap">
                              <CheckCircle2 size={12} />{row.alreadyPaid ? t.staffPage.alreadyPaid : t.staffPage.paid}
                            </div>
                          ) : (
                            <button onClick={() => payOne(row)} disabled={isPaying || (tipOf(row) > 0 && (tipsOver || tipLoading))}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4f8ef7] hover:bg-[#3a7ee0] disabled:opacity-50 text-white text-xs font-semibold transition-all whitespace-nowrap">
                              {isPaying ? <Loader2 size={12} className="animate-spin" /> : <DollarSign size={12} />}
                              {isPaying ? t.staffPage.paying : t.staffPage.pay}
                            </button>
                          )}
                        </div>
                      </div>

                      <PayrollAbsences
                        absences={row.absences ?? []}
                        disabled={isPaid}
                        onOpen={setOpenAbsenceId}
                        onNote={text => setEdit(row.userId, 'notes', edit.notes?.trim() ? `${edit.notes.trim()} · ${text}` : text)}
                      />

                      {/* Notes */}
                      <div className="px-5 pb-3.5">
                        <input type="text" value={edit.notes} disabled={isPaid}
                          onChange={e => setEdit(row.userId, 'notes', e.target.value)}
                          placeholder={t.staffPage.notesPlaceholder}
                          className="w-full px-3 py-1.5 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] placeholder-[#4b5568] focus:outline-none focus:border-[#4f8ef7] disabled:opacity-40 transition-colors" />
                      </div>
                      </>)}
                    </div>
                  )
                })}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-[#2a2f3d] flex justify-between items-center">
                <div className="text-[10px] text-[#6b7280]">{fmt(fromDate)} – {fmt(toDate)}</div>
                <div className="text-sm font-bold text-[#38d9a9]">
                  {t.staffPage.total}: ${totalPayout.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          )}

          {/* ── History Panel ─────────────────────────────────────────────────── */}
          <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-hidden">
            {/* Sub-tabs */}
            <div className="flex items-end border-b border-[#2a2f3d] px-5 pt-3.5">
              {([
                { key: 'batches',  label: t.staffPage.payrollHistory },
                { key: 'employee', label: t.staffPage.employeeReport  },
              ] as const).map(tabItem => (
                <button key={tabItem.key} onClick={() => setHistoryTab(tabItem.key)}
                  className={`pb-3 mr-6 text-xs font-semibold border-b-2 transition-all ${
                    historyTab === tabItem.key ? 'border-[#4f8ef7] text-[#4f8ef7]' : 'border-transparent text-[#6b7280] hover:text-[#e8eaf0]'
                  }`}>
                  {tabItem.label}
                </button>
              ))}
              <div className="ml-auto pb-3 text-[10px] text-[#6b7280]">
                {historyTab === 'batches'
                  ? t.staffPage.batchesAndRecordsCount(historyBatches.length, payrollRecords.length)
                  : reportResults.length > 0 ? t.staffPage.paymentsCount(reportResults.length) : ''}
              </div>
            </div>

            {historyLoading ? (
              <div className="flex items-center justify-center py-10 gap-2 text-[#6b7280] text-xs">
                <Loader2 size={14} className="animate-spin" />{t.staffPage.loadingEllipsis}
              </div>

            ) : historyTab === 'batches' ? (
              /* ════════ Batch History ════════ */
              payrollRecords.length === 0 ? (
                <div className="text-center py-10 text-[#6b7280] text-xs">{t.staffPage.noPayrollRecordsYet}</div>
              ) : (
                <div className="divide-y divide-[#2a2f3d]">
                  {historyBatches.map(batch => {
                    const batchOpen = expandedBatches.has(batch.key)
                    return (
                      <div key={batch.key}>
                        {/* Batch header */}
                        <div className="flex items-center hover:bg-[#1a1f2e] transition-colors group">
                          <button onClick={() => toggleBatch(batch.key)}
                            className="flex-1 px-5 py-3.5 flex items-center gap-4 text-left">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                              style={{ background: 'rgba(56,217,169,0.12)' }}>
                              <DollarSign size={14} className="text-[#38d9a9]" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-[#e8eaf0]">
                                  {batch.payDate ? fmtFull(batch.payDate) : '—'}
                                </span>
                                <span className="text-[10px] text-[#6b7280]">
                                  {t.staffPage.periodRange(batch.periodFrom ? fmt(batch.periodFrom) : '—', batch.periodTo ? fmt(batch.periodTo) : '—')}
                                </span>
                              </div>
                              <div className="text-[10px] text-[#6b7280] mt-0.5">
                                {t.staffPage.employeeOrEmployees(batch.records.length)}
                              </div>
                            </div>
                            <div className="flex items-center gap-3 flex-shrink-0">
                              <span className="text-sm font-bold text-[#38d9a9]">
                                ${batch.total.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </span>
                              {batchOpen ? <ChevronUp size={14} className="text-[#6b7280]" /> : <ChevronDown size={14} className="text-[#6b7280]" />}
                            </div>
                          </button>
                          <button onClick={() => { setBatchDelTarget(batch); setBatchDelOpen(true) }} title={t.staffPage.deleteEntireBatch}
                            className="mr-3 p-1.5 rounded text-[#6b7280] hover:text-[#f87171] hover:bg-[rgba(248,113,113,0.1)] transition-all opacity-0 group-hover:opacity-100">
                            <Trash2 size={14} />
                          </button>
                        </div>

                        {/* Expanded employees */}
                        {batchOpen && (
                          <div className="bg-[#0d0f14] border-t border-[#2a2f3d] divide-y divide-[#1e2330]">
                            {batch.records.map((r: any) => {
                              const rowKey = `${batch.key}::${r.id}`
                              const rowOpen = expandedEmpRows.has(rowKey)
                              return (
                                <div key={r.id}>
                                  <div className="pl-14 pr-5 py-3 flex items-center gap-3 hover:bg-[#161922] transition-colors">
                                    <div className="w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-bold flex-shrink-0"
                                      style={{ background: 'rgba(79,142,247,0.2)', color: '#4f8ef7' }}>
                                      {initials(r.staff?.name || '')}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-semibold text-[#e8eaf0]">{r.staff?.name}</div>
                                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                        <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                          r.paymentType === 'per_job'   ? 'bg-[rgba(167,139,250,0.15)] text-[#a78bfa]' :
                                          r.paymentType === 'fixed_day' ? 'bg-[rgba(79,142,247,0.15)] text-[#4f8ef7]'  :
                                          'bg-[rgba(245,158,11,0.15)] text-[#f59e0b]'
                                        }`}>
                                          {t.staffPage.payTypeLabelsShort[r.paymentType] || t.staffPage.payTypeLabelsShort.daily}
                                        </span>
                                        <span className="text-[10px] text-[#6b7280]">{payMethodLabel(t, r.paymentMethod)}</span>
                                        {r.daysWorked    != null && <span className="text-[10px] text-[#a78bfa]">{t.staffPage.dayCount(r.daysWorked)}</span>}
                                        {r.servicesCount != null && r.paymentType === 'per_job' && <span className="text-[10px] text-[#a78bfa]">{t.staffPage.serviceCount(r.servicesCount)}</span>}
                                        {r.voucherSentAt && (
                                          <span className="text-[10px] text-[#38d9a9] flex items-center gap-1" title={r.voucherSentTo || ''}>
                                            <Mail size={10} />{t.staffPage.voucherSentOn(new Date(r.voucherSentAt).toLocaleDateString())}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="text-sm font-bold text-[#38d9a9] flex-shrink-0">
                                      ${Number(r.netPay).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                    </span>
                                    <div className="flex items-center gap-0.5 flex-shrink-0">
                                      <button onClick={() => toggleEmpRow(rowKey)} title={t.staffPage.viewDetail}
                                        className="p-1 rounded text-[#6b7280] hover:text-[#4f8ef7] hover:bg-[rgba(79,142,247,0.1)] transition-all">
                                        <Eye size={13} />
                                      </button>
                                      <a href={`/api/payroll/${r.id}/voucher`} target="_blank" rel="noopener noreferrer" title={t.staffPage.voucherDownload}
                                        className="p-1 rounded text-[#6b7280] hover:text-[#a78bfa] hover:bg-[rgba(167,139,250,0.1)] transition-all">
                                        <FileText size={13} />
                                      </a>
                                      <button onClick={() => resendVoucher(r)} disabled={voucherSending.has(r.id)}
                                        title={r.voucherSentAt ? t.staffPage.voucherResend : t.staffPage.voucherSend}
                                        className="p-1 rounded text-[#6b7280] hover:text-[#38d9a9] hover:bg-[rgba(56,217,169,0.1)] disabled:opacity-50 transition-all">
                                        {voucherSending.has(r.id) ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
                                      </button>
                                      <button onClick={() => openPayEdit(r)} title={t.staffPage.edit}
                                        className="p-1 rounded text-[#6b7280] hover:text-[#f59e0b] hover:bg-[rgba(245,158,11,0.1)] transition-all">
                                        <Pencil size={13} />
                                      </button>
                                      <button onClick={() => { setPayDelTarget(r); setPayDelOpen(true) }} title={t.staffPage.delete}
                                        className="p-1 rounded text-[#6b7280] hover:text-[#f87171] hover:bg-[rgba(248,113,113,0.1)] transition-all">
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </div>

                                  {/* Detail panel */}
                                  {rowOpen && (
                                    <div className="pl-14 pr-5 pb-3">
                                      <div className="ml-10">
                                        <PayrollDetail r={r} />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                            {/* Batch footer */}
                            <div className="pl-14 pr-5 py-2.5 flex justify-between items-center">
                              <span className="text-[10px] text-[#6b7280]">
                                {t.staffPage.batchTotal} · {t.staffPage.employeeOrEmployees(batch.records.length)}
                              </span>
                              <span className="text-sm font-bold text-[#38d9a9]">
                                ${batch.total.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )

            ) : (
              /* ════════ Employee Report ════════ */
              <div className="p-5 space-y-4">
                <div className="flex items-end gap-3 flex-wrap">
                  <div className="flex-1 min-w-52">
                    <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.employee}</label>
                    <select value={reportStaffId} onChange={e => setReportStaffId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors">
                      <option value="">{t.staffPage.selectEmployee}</option>
                      {staff.filter((s: any) => s.role === 'user').map((s: any) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.from}</label>
                    <input type="date" value={reportFrom} onChange={e => setReportFrom(e.target.value)}
                      className="px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.to}</label>
                    <input type="date" value={reportTo} onChange={e => setReportTo(e.target.value)}
                      className="px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
                  </div>
                  {(reportFrom || reportTo) && (
                    <button onClick={() => { setReportFrom(''); setReportTo('') }}
                      className="px-3 py-2 text-[10px] text-[#6b7280] hover:text-[#e8eaf0] transition-colors">
                      {t.staffPage.clearDates}
                    </button>
                  )}
                </div>

                {!reportStaffId ? (
                  <div className="text-center py-10 text-[#6b7280] text-xs">{t.staffPage.selectEmployeeHint}</div>
                ) : reportResults.length === 0 ? (
                  <div className="text-center py-10 text-[#6b7280] text-xs">
                    {reportFrom || reportTo ? t.staffPage.noPaymentsFoundInRange : t.staffPage.noPaymentsFound}
                  </div>
                ) : (() => {
                  const totalPaid     = reportResults.reduce((s: number, r: any) => s + (Number(r.netPay) || 0), 0)
                  const totalDays     = reportResults.reduce((s: number, r: any) => s + (r.daysWorked  || 0), 0)
                  const totalServices = reportResults.reduce((s: number, r: any) => s + (r.servicesCount || 0), 0)
                  const selectedStaff = staff.find((s: any) => s.id === reportStaffId)
                  return (
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold"
                          style={{ background: 'rgba(79,142,247,0.2)', color: '#4f8ef7' }}>
                          {initials(selectedStaff?.name || '')}
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#e8eaf0]">{selectedStaff?.name}</div>
                          <div className="text-[10px] text-[#6b7280]">
                            {t.staffPage.paymentsCount(reportResults.length)} · {reportFrom || reportTo ? `${reportFrom || '…'} to ${reportTo || '…'}` : t.staffPage.allTime}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-3">
                        {[
                          { label: t.staffPage.totalPaid,  value: `$${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, color: '#38d9a9' },
                          { label: t.staffPage.payments,    value: reportResults.length,  color: '#4f8ef7' },
                          { label: t.staffPage.daysWorkedCard, value: totalDays     || '—',  color: '#f59e0b' },
                          { label: t.staffPage.services,    value: totalServices || '—',  color: '#a78bfa' },
                        ].map(card => (
                          <div key={card.label} className="bg-[#1e2330] border border-[#2a2f3d] rounded-xl p-3 text-center">
                            <div className="text-[9px] font-bold text-[#6b7280] uppercase tracking-wider mb-1.5">{card.label}</div>
                            <div className="text-lg font-bold" style={{ color: card.color }}>{card.value}</div>
                          </div>
                        ))}
                      </div>

                      <div className="bg-[#0d0f14] border border-[#2a2f3d] rounded-xl overflow-hidden divide-y divide-[#1e2330]">
                        {reportResults.map((r: any) => {
                          const rowOpen = expandedEmpRows.has(r.id)
                          return (
                            <div key={r.id}>
                              <div className="px-4 py-3 flex items-center gap-3 hover:bg-[#161922] transition-colors">
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-semibold text-[#e8eaf0]">
                                      {r.payDate ? fmtFull(r.payDate.split('T')[0]) : '—'}
                                    </span>
                                    <span className="text-[10px] text-[#6b7280]">
                                      {r.periodFrom ? fmt(r.periodFrom.split('T')[0]) : '—'} – {r.periodTo ? fmt(r.periodTo.split('T')[0]) : '—'}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-[#6b7280] mt-0.5 flex items-center gap-2">
                                    <span>{payMethodLabel(t, r.paymentMethod)}</span>
                                    {r.daysWorked    != null && <span>· {t.staffPage.dayCount(r.daysWorked)}</span>}
                                    {r.servicesCount != null && r.paymentType === 'per_job' && <span>· {t.staffPage.serviceCount(r.servicesCount)}</span>}
                                  </div>
                                </div>
                                <span className="text-sm font-bold text-[#38d9a9] flex-shrink-0">
                                  ${Number(r.netPay).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                </span>
                                <div className="flex items-center gap-0.5 flex-shrink-0">
                                  <button onClick={() => toggleEmpRow(r.id)} title={t.staffPage.viewDetail}
                                    className="p-1 rounded text-[#6b7280] hover:text-[#4f8ef7] hover:bg-[rgba(79,142,247,0.1)] transition-all">
                                    <Eye size={13} />
                                  </button>
                                  <button onClick={() => openPayEdit(r)} title={t.staffPage.edit}
                                    className="p-1 rounded text-[#6b7280] hover:text-[#f59e0b] hover:bg-[rgba(245,158,11,0.1)] transition-all">
                                    <Pencil size={13} />
                                  </button>
                                  <button onClick={() => { setPayDelTarget(r); setPayDelOpen(true) }} title={t.staffPage.delete}
                                    className="p-1 rounded text-[#6b7280] hover:text-[#f87171] hover:bg-[rgba(248,113,113,0.1)] transition-all">
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>
                              {rowOpen && (
                                <div className="px-4 pb-3">
                                  <PayrollDetail r={r} />
                                </div>
                              )}
                            </div>
                          )
                        })}
                        <div className="px-4 py-2.5 flex justify-between items-center border-t border-[#2a2f3d]">
                          <span className="text-[10px] text-[#6b7280]">{t.staffPage.paymentsTotalCount(reportResults.length)}</span>
                          <span className="text-sm font-bold text-[#38d9a9]">
                            ${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {modalOpen && (
        <NewStaffWizard
          staff={staff}
          onClose={() => setModalOpen(false)}
          onCreated={id => {
            setModalOpen(false)
            loadDocuments()
            fetchJsonOrThrow('/api/staff')
              .then(d => { setStaff(d); setSelectedMember(d.find((s: any) => s.id === id) ?? null) })
              .catch(() => loadStaff())
          }}
        />
      )}
      {absenceOverlays}
      <StaffGroupsModal
        open={groupsOpen} onClose={() => setGroupsOpen(false)}
        staff={staff} onSuccess={loadStaff}
      />

      {/* Payroll Edit Modal */}
      {payEditOpen && payEditRecord && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-black/75" onClick={() => setPayEditOpen(false)} />
          <div className="relative bg-[#161922] border border-[#2a2f3d] rounded-2xl w-full max-w-sm p-6 shadow-[0_32px_100px_rgba(0,0,0,0.6)]">
            <div className="flex items-center justify-between mb-5">
              <div className="text-sm font-bold text-[#e8eaf0]">{t.staffPage.editPayrollRecord}</div>
              <button onClick={() => setPayEditOpen(false)}
                className="p-1.5 rounded-lg text-[#6b7280] hover:text-[#e8eaf0] hover:bg-[#252b3b] transition-all">
                <X size={14} />
              </button>
            </div>
            <div className="text-[10px] text-[#6b7280] mb-4">{payEditRecord.staff?.name}</div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.payDate}</label>
                <input type="date" value={payEditForm.payDate}
                  onChange={e => setPayEditForm(f => ({ ...f, payDate: e.target.value }))}
                  className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
              </div>
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.paymentMethod}</label>
                <select value={payEditForm.paymentMethod}
                  onChange={e => setPayEditForm(f => ({ ...f, paymentMethod: e.target.value }))}
                  className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors">
                  {PAY_METHODS.map(m => <option key={m.value} value={m.value}>{t.staffPage.payMethods[m.value]}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.wageDollars}</label>
                <input type="number" step="0.01" min="0" value={payEditForm.basePay}
                  onChange={e => setPayEditForm(f => ({ ...f, basePay: e.target.value }))}
                  className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
              </div>
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.tipsDollars}</label>
                <input type="number" step="0.01" min="0" value={payEditForm.tipAmount}
                  onChange={e => setPayEditForm(f => ({ ...f, tipAmount: e.target.value }))}
                  className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
                <div className="text-[10px] text-[#6b7280] mt-1">
                  {t.staffPage.editTotal(((parseFloat(payEditForm.basePay) || 0) + (parseFloat(payEditForm.tipAmount) || 0)).toFixed(2))}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5">{t.staffPage.note}</label>
                <input type="text" value={payEditForm.note} placeholder={t.staffPage.optionalNotePlaceholder}
                  onChange={e => setPayEditForm(f => ({ ...f, note: e.target.value }))}
                  className="w-full px-3 py-2 bg-[#1e2330] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] placeholder-[#6b7280] focus:outline-none focus:border-[#4f8ef7] transition-colors" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setPayEditOpen(false)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold border border-[#2a2f3d] text-[#9ca3af] hover:text-[#e8eaf0] hover:border-[#4f8ef7] transition-all">
                {t.staffPage.cancel}
              </button>
              <button onClick={savePayEdit} disabled={payEditSaving}
                className="flex-1 py-2 rounded-lg text-xs font-bold text-white bg-[#4f8ef7] hover:bg-[#3a7ee0] disabled:opacity-50 transition-all">
                {payEditSaving ? t.staffPage.saving : t.staffPage.save}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={payDelOpen}
        title={t.staffPage.deletePayrollRecordTitle}
        message={t.staffPage.deletePayrollRecordMessage(Number(payDelTarget?.netPay || 0).toFixed(2), payDelTarget?.staff?.name || '')}
        confirmLabel={payDeleting ? t.staffPage.deletingEllipsis : t.staffPage.delete}
        onConfirm={confirmPayDelete}
        onCancel={() => { setPayDelOpen(false); setPayDelTarget(null) }}
      />
      <ConfirmModal
        open={batchDelOpen}
        title={t.staffPage.deleteBatchTitle}
        message={t.staffPage.deleteBatchMessage(
          batchDelTarget?.records?.length || 0,
          batchDelTarget?.payDate ? fmtFull(batchDelTarget.payDate) : '—',
          (batchDelTarget?.total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })
        )}
        confirmLabel={batchDeleting ? t.staffPage.deletingEllipsis : t.staffPage.deleteBatch}
        onConfirm={confirmBatchDelete}
        onCancel={() => { setBatchDelOpen(false); setBatchDelTarget(null) }}
      />
    </div>
  )
}
