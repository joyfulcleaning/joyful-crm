import chromium from '@sparticuz/chromium'
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import nodePath from 'node:path'
import { prisma } from './prisma'
import { sendPlainEmail } from './email'

/**
 * Pay voucher: a one-page PDF for one payroll payment, emailed to the person
 * paid. Bilingual (Spanish / English) because there is no per-person language.
 * It is a record of what was paid, not a tax pay stub: no withholdings, and it
 * never carries bank details or tax IDs.
 */

const STD_DAYS: Record<string, number> = { daily: 1, weekly: 5, biweekly: 10, monthly: 22 }

const SALARY_LABEL: Record<string, string> = {
  weekly:   'Salario semanal / Weekly salary',
  biweekly: 'Salario quincenal / Biweekly salary',
  monthly:  'Salario mensual / Monthly salary',
}

const METHOD_LABEL: Record<string, string> = {
  check:   'Cheque / Check',
  cash:    'Efectivo / Cash',
  zelle:   'Zelle',
  ach:     'Depósito directo / Direct deposit',
  venmo:   'Venmo',
  cashapp: 'CashApp',
  paypal:  'PayPal',
}

const money = (n: number) => Math.round(n * 100) / 100
const fmt   = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// @db.Date values are stored at midnight UTC; read them in UTC.
const usDate = (d: Date | null | undefined) => {
  if (!d) return '—'
  const [y, m, day] = d.toISOString().slice(0, 10).split('-')
  return `${m}/${day}/${y}`
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

export interface VoucherLine { label: string; detail?: string; amount: number }

export interface VoucherData {
  payrollNumber: number
  staffName:     string
  employeeCode:  string | null
  jobTitle:      string | null
  periodFrom:    Date
  periodTo:      Date
  payDate:       Date | null
  method:        string
  lines:         VoucherLine[]
  wages:         number
  tips:          number
  net:           number
  ytd:           { wages: number; tips: number; net: number; year: number }
}

/** What the wage was made of, read back from the record and its saved breakdown. */
function wageLines(
  rec: { paymentType: string; rate: unknown; daysWorked: number | null; analysisNotes: string | null },
  scheduleType: string | null,
  wage: number,
): VoucherLine[] {
  const notes     = rec.analysisNotes || ''
  const sep       = notes.indexOf(' · ')
  const breakdown = sep >= 0 ? notes.slice(0, sep) : notes
  const adminNote = sep >= 0 ? notes.slice(sep + 3).trim() : ''
  const rate      = Number(rec.rate) || 0

  const lines: VoucherLine[] = []
  let computed: number | null = null

  if (rec.paymentType === 'per_job') {
    const sizes: Record<string, string> = { '1BR': '1 hab. / 1BR', '2BR': '2 hab. / 2BR', '3BR': '3 hab. / 3BR', Extra: 'Extras' }
    computed = 0
    for (const m of breakdown.matchAll(/(1BR|2BR|3BR|Extra)×(\d+)\(\$([\d.]+)\)/g)) {
      const n = Number(m[2]), price = Number(m[3])
      if (n <= 0) continue
      lines.push({ label: `Servicios ${sizes[m[1]]} services`, detail: `${n} × $${fmt(price)}`, amount: money(n * price) })
      computed += n * price
    }
    if (lines.length === 0) computed = null
  } else if (scheduleType === 'daily' || breakdown.startsWith('dates:')) {
    const dates = breakdown.startsWith('dates:') ? breakdown.slice(6).split(',').filter(Boolean) : []
    const days  = rec.daysWorked ?? dates.length
    if (days > 0 && rate > 0) {
      const shown = dates.map(d => { const [, m, day] = d.split('-'); return `${m}/${day}` }).join(', ')
      lines.push({ label: 'Días trabajados / Days worked', detail: `${days} × $${fmt(rate)}${shown ? ` (${shown})` : ''}`, amount: money(days * rate) })
      computed = days * rate
    }
  } else if (rate > 0) {
    const freq = scheduleType || 'weekly'
    const std  = STD_DAYS[freq] || 5
    const days = rec.daysWorked ?? std
    computed   = days < std ? money(rate * days / std) : rate
    lines.push({
      label:  SALARY_LABEL[freq] ?? 'Salario / Salary',
      detail: days < std ? `${days} / ${std} días · days` : undefined,
      amount: computed,
    })
  }

  if (computed == null) return [{ label: 'Salario / Wages', amount: wage, detail: adminNote || undefined }]

  const adjustment = money(wage - computed)
  if (Math.abs(adjustment) >= 0.01) {
    lines.push({ label: 'Ajuste / Adjustment', detail: adminNote || undefined, amount: adjustment })
  }
  return lines
}

export async function voucherData(recordId: string): Promise<VoucherData | null> {
  const rec = await prisma.payrollRecord.findUnique({
    where: { id: recordId },
    include: { staff: { select: { name: true, scheduleType: true, hrProfile: { select: { employeeCode: true, jobTitle: true } } } } },
  })
  if (!rec) return null

  const tips  = money(Number(rec.tipAmount) || 0)
  const net   = money(Number(rec.netPay) || 0)
  const wages = money(net - tips)

  const lines = wageLines(rec, rec.staff.scheduleType, wages)
  if (tips > 0) lines.push({ label: 'Propinas / Tips', detail: 'Fondo de propinas / Tip fund', amount: tips })

  // Year to date: every payment to this person dated in the same calendar
  // year up to this one.
  const payDate = rec.payDate ?? rec.createdAt
  const year    = payDate.getUTCFullYear()
  const ytdRows = await prisma.payrollRecord.aggregate({
    where: { userId: rec.userId, payDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: payDate } },
    _sum: { netPay: true, tipAmount: true },
  })
  const ytdNet  = money(Number(ytdRows._sum.netPay ?? 0))
  const ytdTips = money(Number(ytdRows._sum.tipAmount ?? 0))

  return {
    payrollNumber: rec.payrollNumber,
    staffName:     rec.staff.name,
    employeeCode:  rec.staff.hrProfile?.employeeCode ?? null,
    jobTitle:      rec.staff.hrProfile?.jobTitle ?? null,
    periodFrom:    rec.periodFrom,
    periodTo:      rec.periodTo,
    payDate:       rec.payDate,
    method:        rec.paymentMethod ? (METHOD_LABEL[rec.paymentMethod] ?? rec.paymentMethod) : '—',
    lines, wages, tips, net,
    ytd: { wages: money(ytdNet - ytdTips), tips: ytdTips, net: ytdNet, year },
  }
}

function voucherHtml(v: VoucherData) {
  const fontBase64  = fs.readFileSync(nodePath.join(process.cwd(), 'public', 'Joyful.ttf')).toString('base64')
  const logoDataUrl = `data:image/png;base64,${fs.readFileSync(nodePath.join(process.cwd(), 'public', 'Joyful_logo_transparent.png')).toString('base64')}`

  const rows = v.lines.map(l => `
    <tr>
      <td>${esc(l.label)}${l.detail ? `<div class="detail">${esc(l.detail)}</div>` : ''}</td>
      <td class="num">${l.amount < 0 ? '−' : ''}$${fmt(Math.abs(l.amount))}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <style>
    @font-face { font-family: Joyful; src: url('data:font/truetype;base64,${fontBase64}') format('truetype'); }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Helvetica, Arial, sans-serif; font-size: 12px; color: #1a1a2e; }
    .page { padding: 4px 6px; }
    .header { display: flex; align-items: center; gap: 18px; }
    .brand-name { font-family: Joyful, cursive; font-size: 26px; color: #4b3fa0; }
    .brand-info { font-size: 11px; color: #6b7280; margin-top: 4px; line-height: 1.6; }
    .title { margin-left: auto; text-align: right; }
    .title .big { font-size: 18px; font-weight: 700; color: #4b3fa0; }
    .title .small { font-size: 11px; color: #6b7280; margin-top: 2px; }
    .divider { border-top: 1px solid #e5e7eb; margin: 16px 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 30px; }
    .label { font-size: 9.5px; font-weight: 700; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 3px; }
    .value { font-size: 13px; color: #111827; }
    .value.name { font-size: 15px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { text-align: left; font-size: 9.5px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px; padding: 8px 10px; background: #f9fafb; border-bottom: 2px solid #e5e7eb; }
    td { padding: 8px 10px; border-bottom: 1px solid #f3f4f6; vertical-align: top; }
    .num { text-align: right; white-space: nowrap; }
    .detail { font-size: 10.5px; color: #6b7280; margin-top: 2px; }
    .total { display: flex; justify-content: space-between; align-items: baseline; border-top: 2px solid #e5e7eb; margin-top: 4px; padding: 10px 10px 0; font-size: 15px; font-weight: 700; }
    .total .amt { color: #059669; font-size: 18px; }
    .ytd { margin-top: 22px; background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 14px; }
    .ytd-row { display: flex; justify-content: space-between; font-size: 11.5px; color: #4b5563; padding: 2px 0; }
    .note { margin-top: 26px; font-size: 10px; color: #9ca3af; line-height: 1.6; text-align: center; }
  </style>
</head>
<body>
<div class="page">
  <div class="header">
    <img src="${logoDataUrl}" style="height:80px;width:auto;object-fit:contain"/>
    <div>
      <div class="brand-name">Joyful Cleaning Services Corp.</div>
      <div class="brand-info">320 Laketree Blvd, Spring Lake NC 28390<br/>(919) 322-9092</div>
    </div>
    <div class="title">
      <div class="big">Comprobante de pago</div>
      <div class="small">Pay voucher · #${v.payrollNumber}</div>
    </div>
  </div>
  <div class="divider"></div>
  <div class="grid">
    <div>
      <div class="label">Empleado / Employee</div>
      <div class="value name">${esc(v.staffName)}</div>
      ${v.employeeCode || v.jobTitle ? `<div class="detail">${esc([v.employeeCode, v.jobTitle].filter(Boolean).join(' · '))}</div>` : ''}
    </div>
    <div>
      <div class="label">Período / Pay period</div>
      <div class="value">${usDate(v.periodFrom)} – ${usDate(v.periodTo)}</div>
    </div>
    <div>
      <div class="label">Fecha de pago / Pay date</div>
      <div class="value">${usDate(v.payDate)}</div>
    </div>
    <div>
      <div class="label">Método / Method</div>
      <div class="value">${esc(v.method)}</div>
    </div>
  </div>
  <div class="divider"></div>
  <table>
    <thead><tr><th>Concepto / Description</th><th class="num">Monto / Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="total"><span>Total pagado / Total paid</span><span class="amt">$${fmt(v.net)}</span></div>
  <div class="ytd">
    <div class="label">Acumulado ${v.ytd.year} / Year to date</div>
    <div class="ytd-row"><span>Salario / Wages</span><span>$${fmt(v.ytd.wages)}</span></div>
    <div class="ytd-row"><span>Propinas / Tips</span><span>$${fmt(v.ytd.tips)}</span></div>
    <div class="ytd-row" style="font-weight:700;color:#111827"><span>Total</span><span>$${fmt(v.ytd.net)}</span></div>
  </div>
  <div class="note">
    Este comprobante resume el pago registrado; no incluye retenciones de impuestos.<br/>
    This voucher summarizes the payment recorded; it does not show tax withholdings.<br/>
    ¿Preguntas? / Questions? (919) 322-9092
  </div>
</div>
</body>
</html>`
}

export async function generateVoucherPDF(v: VoucherData): Promise<Buffer> {
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || await chromium.executablePath()
  const browser = await puppeteer.launch({ args: chromium.args, defaultViewport: null, executablePath, headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent(voucherHtml(v), { waitUntil: 'load' })
    const pdf = await page.pdf({ format: 'Letter', printBackground: true, margin: { top: '12mm', right: '12mm', bottom: '10mm', left: '12mm' } })
    return Buffer.from(pdf)
  } finally {
    await browser.close()
  }
}

export const voucherFileName = (v: VoucherData) =>
  `Voucher-${v.payrollNumber}-${v.staffName.split(/\s+/)[0]}-${v.periodTo.toISOString().slice(0, 10)}.pdf`

export type VoucherSendResult =
  | { sent: true; to: string }
  | { sent: false; reason: 'not_found' | 'disabled' | 'zero' | 'no_email' | 'failed'; error?: string }

/** Subject and body of the voucher email (the PDF goes as an attachment). */
export function voucherEmail(v: VoucherData) {
  const first  = esc(v.staffName.split(/\s+/)[0])
  const period = `${usDate(v.periodFrom)} – ${usDate(v.periodTo)}`
  return {
    subject: `Comprobante de pago / Pay voucher · ${period}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a1a2e;line-height:1.6">
        <p>Hola ${first},</p>
        <p>Adjunto encontrarás el comprobante de tu pago del período ${period}: <strong>$${fmt(v.net)}</strong>.</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0"/>
        <p>Hi ${first},</p>
        <p>Attached is the voucher for your pay for ${period}: <strong>$${fmt(v.net)}</strong>.</p>
        <p style="color:#6b7280;font-size:12px">Joyful Cleaning Services Corp. · (919) 322-9092</p>
      </div>`,
  }
}

/**
 * Email the voucher of one payment. `force` sends even when the person has
 * vouchers switched off (an admin pressing "Resend").
 */
export async function sendPayrollVoucher(recordId: string, { force = false } = {}): Promise<VoucherSendResult> {
  const rec = await prisma.payrollRecord.findUnique({
    where: { id: recordId },
    select: { netPay: true, staff: { select: { email: true, hrProfile: { select: { personalEmail: true, sendPayVoucher: true } } } } },
  })
  if (!rec) return { sent: false, reason: 'not_found' }
  if (!force && rec.staff.hrProfile?.sendPayVoucher === false) return { sent: false, reason: 'disabled' }
  if (Number(rec.netPay) <= 0) return { sent: false, reason: 'zero' }

  const to = (rec.staff.hrProfile?.personalEmail || rec.staff.email || '').trim()
  if (!to.includes('@')) return { sent: false, reason: 'no_email' }

  try {
    const v = await voucherData(recordId)
    if (!v) return { sent: false, reason: 'not_found' }
    const pdf   = await generateVoucherPDF(v)
    const email = voucherEmail(v)
    await sendPlainEmail(to, email.subject, email.html, {
      attachments: [{ filename: voucherFileName(v), content: pdf, contentType: 'application/pdf' }],
    })
    await prisma.payrollRecord.update({ where: { id: recordId }, data: { voucherSentAt: new Date(), voucherSentTo: to } })
    return { sent: true, to }
  } catch (e) {
    console.error('sendPayrollVoucher:', recordId, e)
    return { sent: false, reason: 'failed', error: e instanceof Error ? e.message : String(e) }
  }
}
