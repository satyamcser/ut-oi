// Daily question, streak, points and special dates. Pure (unit-tested).
import type { CoupleDates, DailyAnswer } from '../models/types'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/**
 * A game day starts at 8:00 in Korea (6:00 in Vietnam), when the daily update
 * runs. That is 23:00 UTC, so both people always share the same day.
 * firestore.rules checks the same thing.
 */
export const gameDay = (now = Date.now()) => new Date(now + HOUR).toISOString().slice(0, 10)
export const dayNumber = (day: string) => Math.floor(Date.parse(day) / DAY)
export const shiftDay = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)

const byDay = (answers: DailyAnswer[]) => {
  const m = new Map<string, DailyAnswer[]>()
  for (const a of answers) m.set(a.day, [...(m.get(a.day) ?? []), a])
  return m
}

/** Days in a row that BOTH answered. Today only counts once it is complete, but never breaks the streak early. */
export function streak(answers: DailyAnswer[], today: string): { now: number; best: number } {
  const both = new Set([...byDay(answers)].filter(([, l]) => new Set(l.map((a) => a.uid)).size >= 2).map(([d]) => d))
  let now = 0
  for (let d = both.has(today) ? today : shiftDay(today, -1); both.has(d); d = shiftDay(d, -1)) now++
  let best = 0
  let run = 0
  let prev = ''
  for (const d of [...both].sort()) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  return { now, best }
}

export const guessedRight = (a: DailyAnswer, other: DailyAnswer | undefined) => a.kind === 'guess' && other?.question === a.question && other.answer === a.guess

export const DAILY_POINTS = { answer: 10, both: 5, right: 5, photo: 5 }

export function dailyPoints(answers: DailyAnswer[], uid: string): number {
  let n = 0
  for (const list of byDay(answers).values()) {
    const a = list.find((x) => x.uid === uid)
    if (!a) continue
    const other = list.find((x) => x.uid !== uid)
    n += DAILY_POINTS.answer + (other ? DAILY_POINTS.both : 0) + (a.correct || guessedRight(a, other) ? DAILY_POINTS.right : 0) + (a.photo ? DAILY_POINTS.photo : 0)
  }
  return n
}

export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a)

/** The first day together is day 1. */
export const togetherDay = (since: string, today: string) => daysBetween(since, today) + 1

/** The next time this date comes round: today counts. `years` is 0 the first time. */
export function nextYearly(date: string, today: string): { date: string; in: number; years: number } {
  if (date >= today) return { date, in: daysBetween(today, date), years: 0 }
  const [y, m, d] = date.split('-').map(Number)
  const on = (year: number) => new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10)
  let year = Number(today.slice(0, 4))
  if (on(year) < today) year++
  return { date: on(year), in: daysBetween(today, on(year)), years: year - y }
}

/** What to celebrate today, if anything. */
export function specialToday(c: CoupleDates | null, today: string): string | null {
  if (!c) return null
  if (c.since && c.since < today) {
    const y = nextYearly(c.since, today)
    if (y.in === 0) return `${y.years} ${y.years === 1 ? 'year' : 'years'} together`
    const n = togetherDay(c.since, today)
    if (n % 100 === 0) return `Day ${n} together`
  }
  return c.dates.find((d) => nextYearly(d.date, today).in === 0)?.name ?? null
}
