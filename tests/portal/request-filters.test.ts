import { describe, expect, it } from 'vitest'
import {
  dateRange, filtersToQuery, matchesFilters, NO_FILTERS, parseFilters, sortRows, tabCounts, timeMinutes, whenLabel,
  type FilterableRow,
} from '@/lib/portal/request-filters'

const TODAY = '2026-12-10' // a Thursday

const row = (o: Partial<FilterableRow> & { reference: string }): FilterableRow => ({
  serviceType: 'Unit Turn', unit: '101', propertyId: 'p1', propertyName: 'West End', date: TODAY, time: '', status: 'scheduled', changeRequested: null, ...o,
})

describe('parseFilters / filtersToQuery', () => {
  it('reads every filter from the URL and writes it back the same', () => {
    const f = parseFilters({ tab: 'upcoming', property: 'p1', q: ' 204 ', when: 'custom', from: '2026-12-01', to: '2026-12-15', type: 'Paint', changes: '1' })
    expect(f).toEqual({ tab: 'upcoming', property: 'p1', q: ' 204 ', when: 'custom', from: '2026-12-01', to: '2026-12-15', type: 'Paint', changes: true })
    expect(filtersToQuery(f)).toBe('?tab=upcoming&property=p1&q=204&when=custom&from=2026-12-01&to=2026-12-15&type=Paint&changes=1')
  })

  it('ignores unknown or broken values', () => {
    expect(parseFilters({ tab: 'nope', when: 'yesterday', from: '2026-02-30', changes: 'yes' })).toEqual(NO_FILTERS)
    expect(filtersToQuery(NO_FILTERS)).toBe('')
  })

  it('drops from/to unless the range is custom', () => {
    expect(filtersToQuery({ ...NO_FILTERS, when: 'next7', from: '2026-12-01', to: '2026-12-02' })).toBe('?when=next7')
  })
})

describe('dateRange', () => {
  it('covers each preset', () => {
    expect(dateRange({ when: 'today', from: null, to: null }, TODAY)).toEqual({ from: TODAY, to: TODAY })
    expect(dateRange({ when: 'week', from: null, to: null }, TODAY)).toEqual({ from: '2026-12-06', to: '2026-12-12' })
    expect(dateRange({ when: 'next7', from: null, to: null }, TODAY)).toEqual({ from: TODAY, to: '2026-12-16' })
    expect(dateRange({ when: 'month', from: null, to: null }, TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(dateRange({ when: 'month', from: null, to: null }, '2027-02-14')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    expect(dateRange({ when: 'last30', from: null, to: null }, TODAY)).toEqual({ from: '2026-11-11', to: TODAY })
  })

  it('accepts a custom range typed backwards or open on one side', () => {
    expect(dateRange({ when: 'custom', from: '2026-12-20', to: '2026-12-01' }, TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-20' })
    expect(dateRange({ when: 'custom', from: '2026-12-20', to: null }, TODAY)).toEqual({ from: '2026-12-20', to: null })
    expect(whenLabel({ when: 'custom', from: '2026-12-01', to: '2026-12-15' }, TODAY)).toBe('Dec 1 – Dec 15')
  })
})

describe('matchesFilters', () => {
  const rows = [
    row({ reference: 'PR-1', date: '2026-12-11', serviceType: 'Paint', unit: '204' }),
    row({ reference: 'PR-2', date: '2026-12-30', propertyId: 'p2', propertyName: 'Oak' }),
    row({ reference: 'S-3', date: '2026-11-20', status: 'done', changeRequested: { kind: 'cancel', newDate: null } }),
  ]
  const pick = (f: Partial<typeof NO_FILTERS>) => rows.filter(r => matchesFilters(r, { ...NO_FILTERS, ...f }, TODAY)).map(r => r.reference)

  it('combines property, type, dates, changes and search', () => {
    expect(pick({})).toEqual(['PR-1', 'PR-2', 'S-3'])
    expect(pick({ property: 'p2' })).toEqual(['PR-2'])
    expect(pick({ type: 'Paint' })).toEqual(['PR-1'])
    expect(pick({ when: 'next7' })).toEqual(['PR-1'])
    expect(pick({ when: 'last30' })).toEqual(['S-3'])
    expect(pick({ changes: true })).toEqual(['S-3'])
    expect(pick({ q: 'oak' })).toEqual(['PR-2'])
    expect(pick({ q: '204', when: 'month' })).toEqual(['PR-1'])
  })

  it('counts each tab over the filtered rows', () => {
    const c = tabCounts(rows)
    expect(c).toMatchObject({ all: 3, upcoming: 2, done: 1, cancelled: 0, reply: 0 })
  })
})

describe('sortRows', () => {
  const rows = [
    row({ reference: 'A', date: '2026-12-20' }),
    row({ reference: 'B', date: '2026-12-11', time: '10:00 AM' }),
    row({ reference: 'C', date: '2026-12-11', time: '9:00 AM' }),
    row({ reference: 'D', date: '2026-11-01' }),
    row({ reference: 'E', date: '2026-12-01' }),
  ]
  const order = (tab: Parameters<typeof sortRows>[1]) => sortRows(rows, tab, TODAY).map(r => r.reference).join('')

  it('puts the soonest first for upcoming and waiting work', () => {
    expect(order('upcoming')).toBe('DECBA')
    expect(order('reply')).toBe('DECBA')
  })
  it('puts the newest first for history', () => {
    expect(order('done')).toBe('ABCED')
  })
  it('shows today and later first, then the past newest first, on All', () => {
    expect(order('all')).toBe('CBAED')
  })
  it('reads 12-hour and 24-hour times', () => {
    expect(timeMinutes('9:00 AM')).toBe(540)
    expect(timeMinutes('12:30 PM')).toBe(750)
    expect(timeMinutes('12:15 AM')).toBe(15)
    expect(timeMinutes('14:05')).toBe(845)
    expect(timeMinutes('')).toBe(1440)
  })
})
