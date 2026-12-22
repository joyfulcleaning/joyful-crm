import { describe, expect, it } from 'vitest'
import {
  closedDaysBetween, closedDaysFromSettings, closedInfo, parseRanges, portalClosedMessage, serializeRanges,
} from '@/lib/closed-days'
import { dateProblem } from '@/lib/portal/requests'

// Mon–Fri open, Sat/Sun off — what Joyful has saved today.
const HOURS: Record<string, string> = {
  'hours.mon.open': 'true', 'hours.tue.open': 'true', 'hours.wed.open': 'true', 'hours.thu.open': 'true',
  'hours.fri.open': 'true', 'hours.sat.open': 'false', 'hours.sun.open': 'false',
}
const RANGES = serializeRanges([
  { id: 'a', from: '2027-03-10', to: '2027-03-12', reason: 'Team training', showReason: true },
  { id: 'b', from: '2027-04-07', to: '2027-04-07', reason: 'Private thing', showReason: false },
])

describe('closed days config', () => {
  it('defaults: every holiday on, weekdays from Business Hours, portal blocks them', () => {
    const cfg = closedDaysFromSettings(HOURS)
    expect(cfg.weeklyClosed).toEqual(['sun', 'sat'])
    expect(cfg.portalWeekly).toBe(true)
    expect(cfg.holidays).toHaveLength(7)
    expect(cfg.ranges).toEqual([])
  })

  it('an empty holiday list switches them all off', () => {
    expect(closedDaysFromSettings({ ...HOURS, 'closed.holidays': '' }).holidays).toEqual([])
    expect(closedDaysFromSettings({ ...HOURS, 'closed.holidays': 'christmas,bogus' }).holidays).toEqual(['christmas'])
  })

  it('parses ranges defensively', () => {
    expect(parseRanges('not json')).toEqual([])
    expect(parseRanges('[{"from":"2027-01-05","to":"2027-01-01"}]')[0]).toMatchObject({ from: '2027-01-05', to: '2027-01-05', showReason: true })
    expect(parseRanges('[{"from":"nope"}]')).toEqual([])
  })
})

describe('closedInfo', () => {
  const cfg = closedDaysFromSettings({ ...HOURS, 'closed.ranges': RANGES })

  it('blocked range wins, with its reason', () => {
    expect(closedInfo('2027-03-11', cfg)).toMatchObject({ kind: 'range', reason: 'Team training', publicReason: 'Team training' })
    expect(closedInfo('2027-03-13', cfg)?.kind).toBe('weekly') // Saturday
    expect(closedInfo('2027-03-15', cfg)).toBeNull() // Monday
  })

  it('hidden reasons stay out of the portal', () => {
    expect(closedInfo('2027-04-07', cfg)).toMatchObject({ reason: 'Private thing', publicReason: '' })
  })

  it('holidays: Christmas 2027 falls on Saturday, observed Friday Dec 24', () => {
    expect(closedInfo('2027-12-24', cfg)).toMatchObject({ kind: 'holiday', key: 'christmas', publicReason: 'Christmas' })
    expect(closedInfo('2026-11-26', cfg)).toMatchObject({ kind: 'holiday', key: 'thanksgiving' })
    const off = closedDaysFromSettings({ ...HOURS, 'closed.holidays': 'newYear' })
    expect(closedInfo('2026-11-26', off)).toBeNull()
  })

  it('weekdays only reach the portal when the switch is on', () => {
    const noPortal = closedDaysFromSettings({ ...HOURS, 'closed.portalWeekly': 'false' })
    expect(closedInfo('2027-03-13', noPortal, { portal: true })).toBeNull()
    expect(closedInfo('2027-03-13', noPortal)?.kind).toBe('weekly')
  })

  it('lists the closed days in a window', () => {
    const days = closedDaysBetween('2027-03-08', '2027-03-14', cfg, { portal: true })
    expect(days.map(d => d.date)).toEqual(['2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14'])
  })
})

describe('portal date check', () => {
  const cfg = closedDaysFromSettings({ ...HOURS, 'closed.ranges': RANGES })
  it('refuses a closed day with a readable message', () => {
    expect(dateProblem('2027-03-11', '2027-03-01', cfg)).toBe(portalClosedMessage('2027-03-11', 'Team training'))
    expect(dateProblem('2027-03-11', '2027-03-01', cfg)).toMatch(/closed on Thu, Mar 11 \(Team training\)/)
    expect(dateProblem('2027-04-07', '2027-03-01', cfg)).toMatch(/closed on Wed, Apr 7\. Please/)
    expect(dateProblem('2027-03-15', '2027-03-01', cfg)).toBeNull()
  })
  it('without a config it behaves as before', () => {
    expect(dateProblem('2027-03-13', '2027-03-01')).toBeNull()
  })
})
