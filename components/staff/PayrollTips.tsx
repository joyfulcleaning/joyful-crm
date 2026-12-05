'use client'

import { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { useI18n } from '@/lib/i18n'

// Shape of GET /api/payroll/tips (lib/payroll-tips.ts).
export interface TipLine {
  invoiceId: string; invoiceNumber: string; client: string; paidOn: string
  serviceDates: string[]; crew: string[]; amount: number
}
export interface TipFund {
  since: string
  periodTips: TipLine[]; periodTotal: number
  carriedOver: number; carriedTips: TipLine[]
  distributed: number; available: number
}

export interface TipPerson { userId: string; name: string; paid: boolean }

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const mdy = (ymd: string) => { const [y, m, d] = ymd.split('-'); return `${m}-${d}-${y}` }

/** `total` split evenly to the cent; leftover cents go to the first people. */
export function evenSplit(total: number, count: number): number[] {
  if (count <= 0) return []
  const cents = Math.round(total * 100)
  const base  = Math.floor(cents / count)
  const extra = cents - base * count
  return Array.from({ length: count }, (_, i) => (base + (i < extra ? 1 : 0)) / 100)
}

interface Props {
  fund:     TipFund | null
  loading:  boolean
  error:    string | null
  people:   TipPerson[]
  // Who is ticked for the even split.
  selected: Set<string>
  onToggle: (userId: string) => void
  // Dollar amount per person, as typed.
  shares:   Record<string, string>
  onShares: (shares: Record<string, string>) => void
}

export default function PayrollTips({ fund, loading, error, people, selected, onToggle, shares, onShares }: Props) {
  const { t } = useI18n()
  const T = t.staffPage.tips
  const [showCarried, setShowCarried] = useState(false)

  const open      = people.filter(p => !p.paid)
  const available = fund?.available ?? 0
  // Shares already paid are out of the fund (available was reloaded after each
  // payment), so only what is still to be paid counts against it.
  const assigned  = Math.round(open.reduce((s, p) => s + (parseFloat(shares[p.userId] || '0') || 0), 0) * 100) / 100
  const left      = Math.round((available - assigned) * 100) / 100

  function splitEven() {
    const picked = open.filter(p => selected.has(p.userId))
    const parts  = evenSplit(available, picked.length)
    const next   = { ...shares }
    for (const p of open) next[p.userId] = ''
    picked.forEach((p, i) => { next[p.userId] = parts[i] ? parts[i].toFixed(2) : '' })
    onShares(next)
  }

  function clear() {
    const next = { ...shares }
    for (const p of open) next[p.userId] = ''
    onShares(next)
  }

  const th = 'px-3 py-2 text-left text-[9px] font-bold text-[#6b7280] uppercase tracking-wider'
  const td = 'px-3 py-2 text-[11px] text-[#c4c9d8] align-top'

  function tipRows(lines: TipLine[]) {
    return lines.map(l => (
      <tr key={l.invoiceId} className="border-t border-[#1e2330]">
        <td className={`${td} font-mono text-[#4f8ef7]`}>{l.invoiceNumber}</td>
        <td className={td}>{l.client}</td>
        <td className={td}>{mdy(l.paidOn)}</td>
        <td className={td}>{l.serviceDates.map(mdy).join(', ') || '—'}</td>
        <td className={td}>{l.crew.join(', ') || '—'}</td>
        <td className={`${td} text-right font-semibold text-[#38d9a9]`}>${money(l.amount)}</td>
      </tr>
    ))
  }

  return (
    <div className="bg-[#161922] border border-[#2a2f3d] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#2a2f3d] flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-sm font-bold text-[#e8eaf0]">💵 {T.title}</div>
          <div className="text-[10px] text-[#6b7280] mt-0.5 max-w-xl">{T.subtitle}</div>
        </div>
        {fund && (
          <div className="flex items-center gap-5 text-right">
            <div>
              <div className="text-[9px] font-bold text-[#6b7280] uppercase tracking-wider">{T.periodTotal}</div>
              <div className="text-sm font-bold text-[#e8eaf0]">${money(fund.periodTotal)}</div>
            </div>
            {fund.carriedOver > 0 && (
              <div>
                <div className="text-[9px] font-bold text-[#6b7280] uppercase tracking-wider">{T.carriedOver}</div>
                <div className="text-sm font-bold text-[#f59e0b]">${money(fund.carriedOver)}</div>
              </div>
            )}
            <div>
              <div className="text-[9px] font-bold text-[#6b7280] uppercase tracking-wider">{T.available}</div>
              <div className="text-lg font-bold text-[#38d9a9]">${money(available)}</div>
            </div>
          </div>
        )}
      </div>

      {loading && <div className="px-5 py-6 flex items-center gap-2 text-xs text-[#6b7280]"><Loader2 size={13} className="animate-spin" /></div>}
      {!loading && error && <div className="px-5 py-4 text-xs text-[#f87171]">{error}</div>}

      {!loading && fund && (
        <>
          {fund.periodTips.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr>
                  <th className={th}>{T.invoice}</th><th className={th}>{T.client}</th><th className={th}>{T.collected}</th>
                  <th className={th}>{T.service}</th><th className={th}>{T.crew}</th><th className={`${th} text-right`}>{T.amount}</th>
                </tr></thead>
                <tbody>{tipRows(fund.periodTips)}</tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-4 text-xs text-[#6b7280]">{T.none}</div>
          )}

          {fund.carriedOver > 0 && (
            <div className="px-5 py-2.5 border-t border-[#2a2f3d] text-[11px]">
              <span className="text-[#f59e0b] font-semibold">{T.carriedOver}: ${money(fund.carriedOver)}</span>
              <button onClick={() => setShowCarried(v => !v)} className="ml-2 text-[#4f8ef7] hover:underline">{T.showCarried}</button>
              {showCarried && (
                <table className="w-full mt-2"><tbody>{tipRows(fund.carriedTips)}</tbody></table>
              )}
            </div>
          )}

          {available > 0 || assigned > 0 ? (
            <div className="px-5 py-4 border-t border-[#2a2f3d] space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[10px] font-bold text-[#6b7280] uppercase tracking-wider">{T.splitTitle}</span>
                <div className="flex gap-2">
                  <button onClick={clear}
                    className="px-3 py-1.5 rounded-lg border border-[#2a2f3d] text-[10px] font-semibold text-[#6b7280] hover:text-[#e8eaf0] transition-all">
                    {T.clear}
                  </button>
                  <button onClick={splitEven} disabled={!open.some(p => selected.has(p.userId))}
                    className="px-3 py-1.5 rounded-lg bg-[#4f8ef7] hover:bg-[#3a7ee0] disabled:opacity-40 text-white text-[10px] font-bold transition-all">
                    {T.splitEven}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {people.map(p => {
                  const ticked = selected.has(p.userId)
                  return (
                    <div key={p.userId} className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                      ticked ? 'border-[rgba(56,217,169,0.35)] bg-[rgba(56,217,169,0.05)]' : 'border-[#2a2f3d] bg-[#1e2330]'
                    } ${p.paid ? 'opacity-60' : ''}`}>
                      <button onClick={() => onToggle(p.userId)} disabled={p.paid} aria-pressed={ticked}
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${ticked ? 'bg-[#38d9a9] border-[#38d9a9]' : 'border-[#3a4155]'}`}>
                        {ticked && <Check size={10} className="text-[#0a0d14]" strokeWidth={3} />}
                      </button>
                      <span className="text-[11px] text-[#e8eaf0] truncate flex-1" title={p.name}>{p.name}</span>
                      {p.paid && <span className="text-[9px] text-[#38d9a9] font-bold uppercase">{T.paidTag}</span>}
                      <span className="text-[11px] text-[#6b7280]">$</span>
                      <input type="number" min="0" step="0.01" value={shares[p.userId] ?? ''} disabled={p.paid}
                        onChange={e => onShares({ ...shares, [p.userId]: e.target.value })}
                        placeholder="0.00"
                        className="w-20 px-2 py-1 bg-[#161922] border border-[#2a2f3d] rounded-md text-xs text-[#e8eaf0] text-right focus:outline-none focus:border-[#4f8ef7] disabled:opacity-60" />
                    </div>
                  )
                })}
              </div>

              <div className="flex items-center justify-end gap-5 text-[11px]">
                <span className="text-[#6b7280]">{T.assigned}: <strong className="text-[#e8eaf0]">${money(assigned)}</strong></span>
                {left > 0.004 && <span className="text-[#6b7280]">{T.left}: <strong className="text-[#f59e0b]">${money(left)}</strong></span>}
              </div>
              {left < -0.004 && (
                <div className="bg-[rgba(248,113,113,0.1)] border border-[rgba(248,113,113,0.25)] text-[#f87171] text-xs rounded-lg p-3">
                  {T.overBy(money(-left))}
                </div>
              )}
            </div>
          ) : null}

          <div className="px-5 py-2 border-t border-[#2a2f3d] text-[9px] text-[#4b5568]">{T.since(mdy(fund.since))}</div>
        </>
      )}
    </div>
  )
}
