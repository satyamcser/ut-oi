import { describe, expect, it } from 'vitest'
import data from '../src/content/daily.json'
import { dailyFrom, dailyNews, dailyProps, todaysSurprise, type DailyDay } from '../src/content/daily'
import { buildHanoiMap, DAILY_SPOTS } from '../src/game/map/hanoiMap'
import { findPath } from '../src/game/systems/movement'

const days = data.days as unknown as DailyDay[]
const day = (date: string, extra: Partial<DailyDay> = {}): DailyDay => ({ date, from: 'cat', lines: [date], ...extra })

describe('daily surprises', () => {
  it('has one valid entry per date, oldest first', () => {
    days.forEach((d, i) => {
      expect(d.date, d.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(`${d.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(d.date)
      if (i) expect(d.date > days[i - 1].date, d.date).toBe(true)
    })
  })

  it('every entry is short, complete and never speaks as Satyam or Út', () => {
    for (const d of days) {
      expect(Object.keys(d).filter((k) => !['date', 'from', 'item', 'lines', 'note', 'prop'].includes(k)), d.date).toEqual([])
      expect(['seller', 'cat', 'simba', 'chalkboard'], d.date).toContain(d.from)
      if (d.from === 'seller') expect(d.item, d.date).toMatch(/^\p{Extended_Pictographic}\uFE0F?$/u)
      expect(d.lines.length, d.date).toBeGreaterThanOrEqual(1)
      expect(d.lines.length, d.date).toBeLessThanOrEqual(3)
      for (const text of [...d.lines, ...(d.note === undefined ? [] : [d.note])]) {
        expect(text.trim().length, d.date).toBeGreaterThan(1)
        expect(text.length, `${d.date}: ${text}`).toBeLessThanOrEqual(140)
        expect(text, d.date).not.toMatch(/Satyam|\bI love you\b|yêu|https?:|www\.|[<>{}]/i)
      }
    }
  })

  it('small objects are tidy pixel drawings that stand on the ground', () => {
    for (const { date, prop } of days) {
      if (!prop) continue
      expect(Object.keys(DAILY_SPOTS), date).toContain(prop.spot)
      expect(prop.name.length, date).toBeGreaterThan(2)
      expect(prop.name.length, date).toBeLessThanOrEqual(40)
      expect(prop.rows.length, date).toBeGreaterThanOrEqual(6)
      expect(prop.rows.length, date).toBeLessThanOrEqual(20)
      for (const [k, c] of Object.entries(prop.colors)) {
        expect(k, date).toMatch(/^[a-zA-Z]$/)
        expect(c, date).toMatch(/^#[0-9A-Fa-f]{6}$/)
      }
      for (const row of prop.rows) {
        expect(row.length, `${date}: ${row}`).toBe(prop.rows[0].length)
        expect(row.length, date).toBeLessThanOrEqual(16)
        for (const ch of row) expect(ch === '.' || ch in prop.colors, `${date}: ${ch}`).toBe(true)
      }
      expect(prop.rows.at(-1), date).toMatch(/[^.]/)
    }
  })

  it('shows only what is due, newest first', () => {
    const list = [
      day('2027-01-01', { prop: { spot: 'cafe', name: 'an old star', colors: {}, rows: [] } }),
      day('2027-01-02', { from: 'seller', item: '🥭', note: 'Sold.', prop: { spot: 'fence', name: 'a kite', colors: {}, rows: [] } }),
      day('2027-01-03', { prop: { spot: 'cafe', name: 'a new star', colors: {}, rows: [] } }),
      day('2027-01-04'),
    ]
    const now = new Date(2027, 0, 3, 9)
    expect(todaysSurprise(now, list)?.date).toBe('2027-01-03')
    expect(todaysSurprise(new Date(2027, 0, 9), list)).toBeUndefined()
    expect(dailyFrom('cat', now, list).map((d) => d.lines[0].text)).toEqual(['2027-01-03', '2027-01-01'])
    expect(dailyFrom('seller', now, list)[0]).toEqual({ item: '🥭', lines: [{ who: 'Corner seller', text: '2027-01-02' }, { who: 'SYSTEM', text: 'Sold.' }] })
    expect(dailyProps(now, list).map((p) => p.name)).toEqual(['a new star', 'a kite'])
    expect(dailyNews(list[1])).toBe('The corner seller has something new today. And look: a kite by the park fence.')
  })

  it('small objects never block the way to anything', () => {
    const m = buildHanoiMap()
    for (const { x, y } of Object.values(DAILY_SPOTS)) {
      expect(m.walk[y][x]).toBe(true)
      expect(m.spots.some((s) => s.tx === x && s.ty === y)).toBe(false)
      m.walk[y][x] = false
    }
    for (const g of m.gates) m.walk[g.y][g.x] = true
    for (const s of m.spots) expect(findPath(m.walk, m.start, { x: s.tx, y: s.ty }), s.id).not.toBeNull()
  })
})
