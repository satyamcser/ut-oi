import { describe, expect, it } from 'vitest'
import { CHAT_STICKERS } from '../src/content/stickers'
import type { DailyAnswer } from '../src/models/types'
import { isBigEmoji, needsTime, splitLinks } from '../src/utils/chatText'
import { dailyPoints, gameDay, nextYearly, shiftDay, specialToday, streak, togetherDay } from '../src/utils/couple'

const a = (day: string, uid: string, extra: Partial<DailyAnswer> = {}): DailyAnswer => ({ uid, day, kind: 'open', question: 'q', answer: 'x', guess: '', correct: false, photo: false, ...extra })
const both = (day: string) => [a(day, 'me'), a(day, 'you')]

describe('game day', () => {
  it('starts at 8:00 in Korea and 6:00 in Vietnam', () => {
    expect(gameDay(Date.parse('2027-01-05T07:59:00+09:00'))).toBe('2027-01-04')
    expect(gameDay(Date.parse('2027-01-05T08:00:00+09:00'))).toBe('2027-01-05')
    expect(gameDay(Date.parse('2027-01-05T06:00:00+07:00'))).toBe('2027-01-05')
  })
})

describe('streak', () => {
  const list = [...both('2027-01-01'), ...both('2027-01-02'), ...both('2027-01-03'), ...both('2027-01-05'), ...both('2027-01-06')]
  it('counts days in a row that both answered', () => {
    expect(streak(list, '2027-01-06')).toEqual({ now: 2, best: 3 })
  })
  it('today does not break it until the day is over', () => {
    expect(streak([...list, a('2027-01-07', 'me')], '2027-01-07').now).toBe(2)
    expect(streak([...list, a('2027-01-07', 'me')], '2027-01-08').now).toBe(0)
  })
  it('one person alone never makes a streak', () => {
    expect(streak([a('2027-01-01', 'me'), a('2027-01-02', 'me')], '2027-01-02')).toEqual({ now: 0, best: 0 })
  })
})

describe('daily points', () => {
  it('answer 10, both 5, right 5, photo 5', () => {
    expect(dailyPoints([a('d1', 'me')], 'me')).toBe(10)
    expect(dailyPoints([a('d1', 'me', { photo: true }), a('d1', 'you')], 'me')).toBe(20)
    expect(dailyPoints([a('d1', 'me', { kind: 'quiz', correct: true })], 'me')).toBe(15)
    const guess = [a('d1', 'me', { kind: 'guess', answer: 'Sea', guess: 'Tea' }), a('d1', 'you', { kind: 'guess', answer: 'Tea', guess: 'Tea' })]
    expect(dailyPoints(guess, 'me')).toBe(20)
    expect(dailyPoints(guess, 'you')).toBe(15)
  })
})

describe('special dates', () => {
  it('the first day together is day 1', () => {
    expect(togetherDay('2027-01-01', '2027-01-01')).toBe(1)
    expect(togetherDay('2027-01-01', '2027-04-10')).toBe(100)
  })
  it('finds the next time a date comes round', () => {
    expect(nextYearly('2026-03-01', '2027-02-27')).toEqual({ date: '2027-03-01', in: 2, years: 1 })
    expect(nextYearly('2026-03-01', '2027-03-01')).toMatchObject({ in: 0, years: 1 })
    expect(nextYearly('2026-03-01', '2027-03-02')).toMatchObject({ date: '2028-03-01', years: 2 })
    expect(nextYearly('2027-05-01', '2027-03-02')).toMatchObject({ date: '2027-05-01', years: 0 })
  })
  it('celebrates years, hundreds of days and named dates', () => {
    const c = { since: '2026-01-01', dates: [{ name: 'Birthday', date: '2000-06-05' }] }
    expect(specialToday(c, '2027-01-01')).toBe('1 year together')
    expect(specialToday(c, shiftDay('2026-01-01', 99))).toBe('Day 100 together')
    expect(specialToday(c, '2027-06-05')).toBe('Birthday')
    expect(specialToday(c, '2027-06-06')).toBeNull()
    expect(specialToday({ since: '2027-06-06', dates: [] }, '2027-06-06')).toBeNull()
  })
})

describe('chat text', () => {
  it('shows a few emoji big, but not words or numbers', () => {
    for (const t of ['💛', '😂😂😂', '👍🏽', '👨‍👩‍👧']) expect(isBigEmoji(t), t).toBe(true)
    for (const t of ['hi 💛', '12', '#', '💛💛💛💛💛💛💛', '']) expect(isBigEmoji(t), t).toBe(false)
  })
  it('finds web addresses and nothing dangerous', () => {
    expect(splitLinks('see https://a.vn/b?c=1, ok')).toEqual(['see ', 'https://a.vn/b?c=1', ', ok'])
    expect(splitLinks('javascript:alert(1)')).toHaveLength(1)
  })
  it('adds a time after a quiet hour', () => {
    const t = Date.parse('2027-01-05T12:00:00')
    expect(needsTime(null, t)).toBe(true)
    expect(needsTime(t, t + 60_000)).toBe(false)
    expect(needsTime(t, t + 3_700_000)).toBe(true)
  })
  it('sticker ids fit the database rules', () => {
    for (const s of CHAT_STICKERS) expect(s.id).toMatch(/^[a-z-]{2,24}$/)
    expect(new Set(CHAT_STICKERS.map((s) => s.id)).size).toBe(CHAT_STICKERS.length)
  })
})
