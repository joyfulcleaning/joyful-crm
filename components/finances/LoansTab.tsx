'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Landmark, Plus, X, TrendingDown, Percent, PiggyBank, CheckCircle } from 'lucide-react'
import ConfirmModal from '@/components/modals/ConfirmModal'
import ErrorBanner from '@/components/ErrorBanner'
import { useI18n } from '@/lib/i18n'
import { useSyncPoll } from '@/lib/useSyncPoll'
import { localDateStr } from '@/lib/local-date'

const PAYMENT_METHODS = ['cash', 'zelle', 'venmo', 'paypal', 'cashapp', 'check', 'ach', 'card', 'credit_card', 'eft']

const inputCls = 'w-full px-3 py-2 bg-[#0d0f14] border border-[#2a2f3d] rounded-lg text-xs text-[#e8eaf0] placeholder-[#6b7280] focus:outline-none focus:border-[#4f8ef7] transition-colors'
const labelCls = 'text-[10px] font-bold text-[#6b7280] uppercase tracking-wider block mb-1.5'

const fmt = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
const day = (iso?: string | null) => (iso ? String(iso).slice(0, 10) : '')
const mdY = (iso?: string | null) => {
  const d = day(iso)
  if (!d) return '—'
  const [y, m, dd] = d.split('-')
  return `${m}-${dd}-${y}`
}
const num = (s: string) => {
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}
const to2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const cents = (s: string) => Math.round(num(s) * 100)

interface Payment {
  id: string
  paymentDate: string
  amount: number
  interest: number
  principal: number
  paymentMethod: string | null
  notes: string | null
  expenseId: string | null
  balanceBefore: number
  balanceAfter: number
}

interface Loan {
  id: string
  name: string
  lender: string | null
  openingBalance: number
  openingDate: string
  interestRate: number | null
  monthlyPayment: number | null
  status: 'active' | 'paid_off'
  notes: string | null
  payments: Payment[]
  currentBalance: number
  interestPaid: number
  principalPaid: number
  totalPaid: number
}

/** An expense that was logged as a whole loan payment and is being moved into a loan. */
export interface ConvertExpense {
  id: string
  expenseNumber: number
  amount: number | string
  expenseDate: string
  paymentMethod?: string | null
  description?: string
}

const emptyLoan = () => ({
  name: '', lender: '', openingBalance: '', openingDate: localDateStr(),
  interestRate: '', monthlyPayment: '', status: 'active', notes: '',
})

export default function LoansTab({
  convertExpense,
  onConvertHandled,
  onExpensesChanged,
}: {
  convertExpense: ConvertExpense | null
  onConvertHandled: () => void
  onExpensesChanged: () => void
}) {
  const { t } = useI18n()
  const L = t.financesPage.loans
  const methodLabel = (m: string) => t.financesPage.paymentMethods[m] || m.replace(/_/g, ' ')

  const [loans, setLoans] = useState<Loan[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch('/api/loans', { cache: 'no-store' })
      .then(async r => {
        const d = await r.json()
        if (!r.ok || !Array.isArray(d)) throw new Error()
        setLoans(d)
        setLoadError(null)
      })
      .catch(() => setLoadError(L.errors.failedLoad))
      .finally(() => setLoading(false))
  }, [L.errors.failedLoad])

  useEffect(() => { load() }, [load])
  useSyncPoll(['loans'], load)

  const replaceLoan = (loan: Loan) => setLoans(prev => prev.map(l => (l.id === loan.id ? loan : l)))

  // ── Loan modal ──
  const [loanModal, setLoanModal] = useState<{ id: string | null } | null>(null)
  const [loanForm, setLoanForm] = useState(emptyLoan())
  const [loanSaving, setLoanSaving] = useState(false)
  const [loanError, setLoanError] = useState('')

  function openNewLoan() {
    setLoanForm(emptyLoan())
    setLoanError('')
    setLoanModal({ id: null })
  }
  function openEditLoan(l: Loan) {
    setLoanForm({
      name: l.name, lender: l.lender || '', openingBalance: to2(l.openingBalance), openingDate: day(l.openingDate),
      interestRate: l.interestRate == null ? '' : String(l.interestRate),
      monthlyPayment: l.monthlyPayment == null ? '' : to2(l.monthlyPayment),
      status: l.status, notes: l.notes || '',
    })
    setLoanError('')
    setLoanModal({ id: l.id })
  }

  async function saveLoan() {
    if (!loanModal) return
    if (!loanForm.name.trim() || loanForm.openingBalance === '' || !loanForm.openingDate) {
      setLoanError(L.errors.nameBalanceDate)
      return
    }
    setLoanSaving(true)
    setLoanError('')
    try {
      const res = await fetch(loanModal.id ? `/api/loans/${loanModal.id}` : '/api/loans', {
        method: loanModal.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loanForm),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error)
      if (loanModal.id) {
        replaceLoan(data)
        onExpensesChanged() // a rename also renames its interest expenses
      } else {
        setLoans(prev => [...prev, data])
        // Created on the way to moving an expense: go straight to the split.
        if (pendingConvert) openPayment(data, null, pendingConvert)
      }
      setLoanModal(null)
    } catch (e) {
      setLoanError((e instanceof Error && e.message) || L.errors.failedSave)
    } finally {
      setLoanSaving(false)
    }
  }

  // ── Payment modal ──
  const [payModal, setPayModal] = useState<{ paymentId: string | null; fromExpense: ConvertExpense | null } | null>(null)
  const [payForm, setPayForm] = useState({ loanId: '', paymentDate: localDateStr(), amount: '', interest: '', principal: '', paymentMethod: '', notes: '' })
  const [paySaving, setPaySaving] = useState(false)
  const [payError, setPayError] = useState('')
  const [pendingConvert, setPendingConvert] = useState<ConvertExpense | null>(null)

  function openPayment(loan: Loan | null, payment: Payment | null, fromExpense: ConvertExpense | null = null) {
    setPayError('')
    if (payment && loan) {
      setPayForm({
        loanId: loan.id, paymentDate: day(payment.paymentDate),
        amount: to2(payment.amount), interest: to2(payment.interest), principal: to2(payment.principal),
        paymentMethod: payment.paymentMethod || '', notes: payment.notes || '',
      })
    } else if (fromExpense) {
      const amount = Number(fromExpense.amount)
      setPayForm({
        loanId: loan?.id || '', paymentDate: day(fromExpense.expenseDate),
        amount: to2(amount), interest: '', principal: to2(amount),
        paymentMethod: fromExpense.paymentMethod || '', notes: '',
      })
    } else {
      const amount = loan?.monthlyPayment ?? 0
      setPayForm({
        loanId: loan?.id || '', paymentDate: localDateStr(),
        amount: amount ? to2(amount) : '', interest: '', principal: amount ? to2(amount) : '',
        paymentMethod: '', notes: '',
      })
    }
    setPendingConvert(null)
    setPayModal({ paymentId: payment?.id ?? null, fromExpense })
  }

  // An expense handed over from the Expenses tab: open its split right away
  // (or ask for the loan first when there is none yet).
  // Handled while rendering (React's "adjust state when a prop changes"
  // pattern) so the modal opens in the same render; the parent is told after.
  const [handledConvert, setHandledConvert] = useState<ConvertExpense | null>(null)
  if (convertExpense && !loading && convertExpense !== handledConvert) {
    setHandledConvert(convertExpense)
    const active = loans.filter(l => l.status === 'active')
    if (loans.length === 0) {
      openNewLoan()
      setPendingConvert(convertExpense)
    } else {
      openPayment(active.length === 1 ? active[0] : null, null, convertExpense)
    }
  }
  useEffect(() => {
    if (handledConvert) onConvertHandled()
  }, [handledConvert, onConvertHandled])

  // Typing in one box keeps the three in balance: total stays, and whichever
  // of interest/principal was not typed takes up the difference.
  function setSplit(field: 'amount' | 'interest' | 'principal', value: string) {
    setPayForm(f => {
      const next = { ...f, [field]: value }
      if (field === 'interest') next.principal = value === '' ? f.principal : to2(num(f.amount) - num(value))
      if (field === 'principal') next.interest = value === '' ? f.interest : to2(num(f.amount) - num(value))
      if (field === 'amount') next.principal = to2(num(value) - num(f.interest))
      return next
    })
  }

  const payLoan = loans.find(l => l.id === payForm.loanId) || null

  // Interest a month of the loan's rate would charge on what was owed before
  // this payment. Only a hint — the lender statement is the real figure.
  const suggestedInterest = useMemo(() => {
    if (!payLoan || payLoan.interestRate == null || !payForm.paymentDate) return null
    let balance = payLoan.openingBalance
    for (const p of payLoan.payments) {
      if (p.id === payModal?.paymentId) continue
      if (day(p.paymentDate) < payForm.paymentDate) balance -= p.principal
    }
    if (balance <= 0) return null
    return Math.round(balance * (payLoan.interestRate / 100 / 12) * 100) / 100
  }, [payLoan, payForm.paymentDate, payModal?.paymentId])

  const splitDiff = cents(payForm.amount) - cents(payForm.interest) - cents(payForm.principal)

  async function savePayment() {
    if (!payModal) return
    if (!payForm.loanId) { setPayError(L.errors.loanRequired); return }
    if (!payForm.paymentDate) { setPayError(L.errors.dateRequired); return }
    if (splitDiff !== 0 || num(payForm.amount) <= 0) { setPayError(L.errors.splitMismatch); return }
    setPaySaving(true)
    setPayError('')
    try {
      const url = payModal.paymentId ? `/api/loans/payments/${payModal.paymentId}` : `/api/loans/${payForm.loanId}/payments`
      const res = await fetch(url, {
        method: payModal.paymentId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payForm, fromExpenseId: payModal.fromExpense?.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error)
      replaceLoan(data)
      onExpensesChanged()
      setPayModal(null)
    } catch (e) {
      setPayError((e instanceof Error && e.message) || L.errors.failedSave)
    } finally {
      setPaySaving(false)
    }
  }

  // ── Deletes ──
  const [confirm, setConfirm] = useState<null | { kind: 'loan'; loan: Loan } | { kind: 'payment'; payment: Payment }>(null)
  async function runDelete() {
    if (!confirm) return
    const target = confirm
    setConfirm(null)
    try {
      const res = await fetch(target.kind === 'loan' ? `/api/loans/${target.loan.id}` : `/api/loans/payments/${target.payment.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error)
      if (target.kind === 'loan') setLoans(prev => prev.filter(l => l.id !== target.loan.id))
      else replaceLoan(data)
      onExpensesChanged()
    } catch (e) {
      alert((e instanceof Error && e.message) || L.errors.failedDelete)
    }
  }

  // ── Totals ──
  const year = new Date().getFullYear()
  const stats = useMemo(() => {
    let owed = 0, interestYear = 0, principalYear = 0
    for (const l of loans) {
      if (l.status === 'active') owed += l.currentBalance
      for (const p of l.payments) {
        if (day(p.paymentDate).startsWith(String(year))) {
          interestYear += p.interest
          principalYear += p.principal
        }
      }
    }
    return { owed, interestYear, principalYear, active: loans.filter(l => l.status === 'active').length }
  }, [loans, year])

  const cards = [
    { label: L.totalOwed,               value: fmt(stats.owed),          icon: Landmark,    color: '#f59e0b', border: 'border-t-[#f59e0b]' },
    { label: L.interestYear(year),      value: fmt(stats.interestYear),  icon: Percent,     color: '#f87171', border: 'border-t-[#f87171]' },
    { label: L.principalYear(year),     value: fmt(stats.principalYear), icon: PiggyBank,   color: '#38d9a9', border: 'border-t-[#38d9a9]' },
    { label: L.activeLoans,             value: String(stats.active),     icon: TrendingDown, color: '#4f8ef7', border: 'border-t-[#4f8ef7]' },
  ]

  return (
    <div className="space-y-4">
      {loadError && <ErrorBanner message={loadError} onRetry={load} />}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {cards.map(card => (
          <div key={card.label} className={`bg-[#161922] border border-[#2a2f3d] border-t-2 ${card.border} rounded-xl p-4 relative overflow-hidden`}>
            <card.icon size={20} className="absolute right-3 top-3 opacity-20" style={{ color: card.color }} />
            <div className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{card.label}</div>
            <div className="text-xl font-bold mt-2 font-mono" style={{ color: card.color }}>{card.value}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[11px] text-[#9ca3af]">{L.subtitle} {L.expenseNote}</p>
        <button onClick={openNewLoan}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[rgba(79,142,247,0.12)] border border-[#4f8ef7] text-[#4f8ef7] text-[10px] font-semibold rounded-lg hover:bg-[rgba(79,142,247,0.2)] transition-all">
          <Plus size={11} /> {L.addLoan}
        </button>
      </div>

      {!loading && loans.length === 0 && (
        <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl text-center py-10 text-[#6b7280] text-xs">{L.noLoans}</div>
      )}

      {loans.map(loan => (
        <div key={loan.id} className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2a2f3d] flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Landmark size={13} className="text-[#f59e0b]" />
                <span className="text-sm font-bold text-[#e8eaf0]">{loan.name}</span>
                {loan.lender && <span className="text-[11px] text-[#6b7280]">· {loan.lender}</span>}
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${loan.status === 'active' ? 'bg-[rgba(56,217,169,0.1)] text-[#38d9a9]' : 'bg-[#1e2330] text-[#9ca3af]'}`}>
                  {loan.status === 'active' ? L.active : L.paidOff}
                </span>
              </div>
              <div className="text-[11px] text-[#6b7280] mt-1 flex gap-x-4 gap-y-0.5 flex-wrap">
                <span>{L.openingBalance}: <span className="text-[#9ca3af] font-mono">{fmt(loan.openingBalance)}</span> ({mdY(loan.openingDate)})</span>
                {loan.interestRate != null && <span>{L.interestRate}: <span className="text-[#9ca3af]">{loan.interestRate}%</span></span>}
                {loan.monthlyPayment != null && <span>{L.monthlyPayment}: <span className="text-[#9ca3af] font-mono">{fmt(loan.monthlyPayment)}</span></span>}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{L.currentBalance}</div>
                <div className="text-lg font-bold font-mono text-[#f59e0b]">{fmt(loan.currentBalance)}</div>
              </div>
              <div className="flex gap-1">
                <button onClick={() => openPayment(loan, null)}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-[#38d9a9] hover:opacity-90 text-[#0d0f14] text-[10px] font-bold rounded-lg">
                  <Plus size={11} /> {L.addPayment}
                </button>
                <button onClick={() => openEditLoan(loan)} className="text-[10px] text-[#4f8ef7] px-1.5 py-1 rounded bg-[#1e2330]">✏️</button>
                <button onClick={() => setConfirm({ kind: 'loan', loan })} className="text-[10px] text-[#f87171] px-1.5 py-1 rounded bg-[#1e2330]">🗑</button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-[#1e2330]">
                  {[L.date, L.total, L.interest, L.principal, L.balanceAfter, L.method, L.notes, ''].map((h, i) => (
                    <th key={i} className={`text-[10px] font-bold text-[#6b7280] uppercase tracking-wider px-4 py-2.5 ${i >= 1 && i <= 4 ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loan.payments.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-6 text-[#6b7280] text-xs">{L.noPayments}</td></tr>
                ) : loan.payments.map(p => (
                  <tr key={p.id} className="border-t border-[#2a2f3d]/50 hover:bg-white/[0.04]">
                    <td className="px-4 py-2.5 text-xs text-[#9ca3af] whitespace-nowrap">{mdY(p.paymentDate)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono font-bold text-[#e8eaf0]">{fmt(p.amount)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono text-[#f87171]">{fmt(p.interest)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono text-[#38d9a9]">{fmt(p.principal)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono text-[#9ca3af]">{fmt(p.balanceAfter)}</td>
                    <td className="px-4 py-2.5 text-xs text-[#6b7280] capitalize">{p.paymentMethod ? methodLabel(p.paymentMethod) : '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-[#6b7280] max-w-[180px] truncate">{p.notes || '—'}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-1 justify-end">
                        <button onClick={() => openPayment(loan, p)} className="text-[10px] text-[#4f8ef7] px-1.5 py-1 rounded bg-[#1e2330]">✏️</button>
                        <button onClick={() => setConfirm({ kind: 'payment', payment: p })} className="text-[10px] text-[#f87171] px-1.5 py-1 rounded bg-[#1e2330]">🗑</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              {loan.payments.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[#2a2f3d] bg-[#1e2330]/50">
                    <td className="px-4 py-2.5 text-[10px] font-bold text-[#6b7280] uppercase">{loan.payments.length} {L.payments.toLowerCase()}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono font-bold text-[#e8eaf0]">{fmt(loan.totalPaid)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono font-bold text-[#f87171]">{fmt(loan.interestPaid)}</td>
                    <td className="px-4 py-2.5 text-xs text-right font-mono font-bold text-[#38d9a9]">{fmt(loan.principalPaid)}</td>
                    <td colSpan={4} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      ))}

      {/* ── Loan modal ── */}
      {loanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="bg-[#161922] border border-[#2a2f3d] rounded-2xl w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2a2f3d]">
              <div className="text-sm font-bold text-[#e8eaf0]">{loanModal.id ? L.editLoan : L.addLoan}</div>
              <button onClick={() => { setLoanModal(null); setPendingConvert(null) }} className="text-[#6b7280] hover:text-[#e8eaf0]"><X size={16} /></button>
            </div>
            <div className="p-5 space-y-3">
              {pendingConvert && (
                <div className="bg-[rgba(79,142,247,0.08)] border border-[rgba(79,142,247,0.3)] text-[#9ca3af] text-[11px] rounded-lg p-2.5">{L.needLoanFirst}</div>
              )}
              {loanError && <div className="bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-2.5">{loanError}</div>}
              <div>
                <label className={labelCls}>{L.name} <span className="text-[#f87171]">*</span></label>
                <input value={loanForm.name} onChange={e => setLoanForm(f => ({ ...f, name: e.target.value }))} placeholder={L.namePlaceholder} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>{L.lender}</label>
                <input value={loanForm.lender} onChange={e => setLoanForm(f => ({ ...f, lender: e.target.value }))} placeholder="Chase" className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>{L.openingBalance} <span className="text-[#f87171]">*</span></label>
                  <input type="number" step="0.01" value={loanForm.openingBalance} onChange={e => setLoanForm(f => ({ ...f, openingBalance: e.target.value }))} placeholder="0.00" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>{L.openingDate} <span className="text-[#f87171]">*</span></label>
                  <input type="date" value={loanForm.openingDate} onChange={e => setLoanForm(f => ({ ...f, openingDate: e.target.value }))} className={inputCls} />
                </div>
              </div>
              <p className="text-[10px] text-[#6b7280] -mt-1">{L.openingBalanceHint}</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>{L.interestRate}</label>
                  <input type="number" step="0.001" value={loanForm.interestRate} onChange={e => setLoanForm(f => ({ ...f, interestRate: e.target.value }))} placeholder="0.000" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>{L.monthlyPayment}</label>
                  <input type="number" step="0.01" value={loanForm.monthlyPayment} onChange={e => setLoanForm(f => ({ ...f, monthlyPayment: e.target.value }))} placeholder="0.00" className={inputCls} />
                </div>
              </div>
              {loanModal.id && (
                <div>
                  <label className={labelCls}>{L.status}</label>
                  <select value={loanForm.status} onChange={e => setLoanForm(f => ({ ...f, status: e.target.value }))} className={inputCls}>
                    <option value="active">{L.active}</option>
                    <option value="paid_off">{L.paidOff}</option>
                  </select>
                </div>
              )}
              <div>
                <label className={labelCls}>{L.notes}</label>
                <textarea value={loanForm.notes} onChange={e => setLoanForm(f => ({ ...f, notes: e.target.value }))} rows={2} className={inputCls + ' resize-none'} />
              </div>
            </div>
            <div className="flex gap-3 px-5 pb-5">
              <button onClick={() => { setLoanModal(null); setPendingConvert(null) }}
                className="flex-1 py-2 bg-[#1e2330] border border-[#2a2f3d] text-[#9ca3af] text-xs font-semibold rounded-lg hover:text-[#e8eaf0]">{t.financesPage.common.cancel}</button>
              <button onClick={saveLoan} disabled={loanSaving}
                className="flex-1 py-2 bg-[#4f8ef7] hover:bg-[#3a7ee0] text-white text-xs font-bold rounded-lg disabled:opacity-50">
                {loanSaving ? t.financesPage.common.saving : L.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Payment modal: total, interest and principal on one line ── */}
      {payModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="bg-[#161922] border border-[#2a2f3d] rounded-2xl w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2a2f3d]">
              <div className="text-sm font-bold text-[#e8eaf0]">{payModal.paymentId ? L.editPayment : L.addPayment}</div>
              <button onClick={() => setPayModal(null)} className="text-[#6b7280] hover:text-[#e8eaf0]"><X size={16} /></button>
            </div>
            <div className="p-5 space-y-3">
              {payModal.fromExpense && (
                <div className="bg-[rgba(79,142,247,0.08)] border border-[rgba(79,142,247,0.3)] text-[#9ca3af] text-[11px] rounded-lg p-2.5">
                  {L.fromExpense(payModal.fromExpense.expenseNumber, fmt(Number(payModal.fromExpense.amount)))}
                  {payModal.fromExpense.description && <div className="mt-1 text-[#6b7280]">“{payModal.fromExpense.description}”</div>}
                </div>
              )}
              {payError && <div className="bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-2.5">{payError}</div>}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>{L.loan} <span className="text-[#f87171]">*</span></label>
                  <select value={payForm.loanId} disabled={!!payModal.paymentId}
                    onChange={e => setPayForm(f => ({ ...f, loanId: e.target.value }))} className={inputCls + ' disabled:opacity-60'}>
                    <option value="">{L.selectLoan}</option>
                    {loans.filter(l => l.status === 'active' || l.id === payForm.loanId).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>{L.date} <span className="text-[#f87171]">*</span></label>
                  <input type="date" value={payForm.paymentDate} onChange={e => setPayForm(f => ({ ...f, paymentDate: e.target.value }))} className={inputCls} />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={labelCls}>{L.total} <span className="text-[#f87171]">*</span></label>
                  <input type="number" step="0.01" value={payForm.amount} onChange={e => setSplit('amount', e.target.value)} placeholder="0.00" className={inputCls + ' font-mono'} />
                </div>
                <div>
                  <label className={labelCls} style={{ color: '#f87171' }}>{L.interest}</label>
                  <input type="number" step="0.01" value={payForm.interest} onChange={e => setSplit('interest', e.target.value)} placeholder="0.00" className={inputCls + ' font-mono'} />
                </div>
                <div>
                  <label className={labelCls} style={{ color: '#38d9a9' }}>{L.principal}</label>
                  <input type="number" step="0.01" value={payForm.principal} onChange={e => setSplit('principal', e.target.value)} placeholder="0.00" className={inputCls + ' font-mono'} />
                </div>
              </div>
              <div className={`text-[11px] flex items-center gap-1.5 ${splitDiff === 0 ? 'text-[#38d9a9]' : 'text-[#f59e0b]'}`}>
                {splitDiff === 0 ? <><CheckCircle size={12} /> {L.splitOk}</> : L.splitOff(fmt(Math.abs(splitDiff) / 100))}
              </div>
              {suggestedInterest != null && (
                <div className="text-[10px] text-[#6b7280]">
                  <button type="button" onClick={() => setSplit('interest', to2(suggestedInterest))} className="text-[#4f8ef7] hover:underline font-semibold">
                    {L.applySuggested(fmt(suggestedInterest))}
                  </button>
                  <span className="ml-1">— {L.suggestedHint}</span>
                </div>
              )}

              <div>
                <label className={labelCls}>{L.method}</label>
                <select value={payForm.paymentMethod} onChange={e => setPayForm(f => ({ ...f, paymentMethod: e.target.value }))} className={inputCls}>
                  <option value="">—</option>
                  {PAYMENT_METHODS.map(m => <option key={m} value={m}>{methodLabel(m)}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>{L.notes}</label>
                <textarea value={payForm.notes} onChange={e => setPayForm(f => ({ ...f, notes: e.target.value }))} rows={2} className={inputCls + ' resize-none'} />
              </div>
            </div>
            <div className="flex gap-3 px-5 pb-5">
              <button onClick={() => setPayModal(null)}
                className="flex-1 py-2 bg-[#1e2330] border border-[#2a2f3d] text-[#9ca3af] text-xs font-semibold rounded-lg hover:text-[#e8eaf0]">{t.financesPage.common.cancel}</button>
              <button onClick={savePayment} disabled={paySaving || splitDiff !== 0}
                className="flex-1 py-2 bg-[#38d9a9] hover:opacity-90 text-[#0d0f14] text-xs font-bold rounded-lg disabled:opacity-50">
                {paySaving ? t.financesPage.common.saving : L.save}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!confirm}
        title={t.financesPage.common.delete}
        message={confirm?.kind === 'loan' ? L.deleteLoanConfirm(confirm.loan.name) : L.deletePaymentConfirm}
        confirmLabel={t.financesPage.common.delete}
        onConfirm={runDelete}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}
