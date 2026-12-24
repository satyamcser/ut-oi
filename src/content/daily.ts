// A small new surprise each day. The entries live in daily.json (plain data, one
// per date), so adding one never touches the game's code. Nothing here is saved.
import data from './daily.json'
import type { Line, Speaker } from './dialogue'
import { dayNumber, shiftDay } from '../utils/couple'
import { QUESTIONS, type Ask } from './questions'

export type DailyFrom = 'seller' | 'cat' | 'simba' | 'chalkboard'
export type DailySpot = 'benches' | 'fence' | 'trees' | 'cafe' | 'pavement'

/** A tiny object drawn as pixels: '.' is empty, every other letter is a colour. */
export interface DailyProp {
  spot: DailySpot
  name: string // “a paper star”
  colors: Record<string, string>
  rows: string[]
}
export interface DailyDay {
  date: string // YYYY-MM-DD
  from: DailyFrom
  item?: string // the seller’s gift, an emoji
  lines: string[]
  note?: string // a closing line from SYSTEM
  prop?: DailyProp
  ask?: Ask // the question for the NEXT game day, so a day’s question never changes once it has begun
}

const DAYS = data.days as unknown as DailyDay[]

const SPEAKER: Record<DailyFrom, Speaker> = { seller: 'Corner seller', cat: 'Sleepy Cat', simba: 'Simba', chalkboard: 'Chalkboard' }
const NEWS: Record<DailyFrom, string> = {
  seller: 'The corner seller has something new today.',
  cat: 'The café cat has something to say today. This is rare.',
  simba: 'Simba has news today.',
  chalkboard: 'There’s something new on the café chalkboard.',
}
const PLACE: Record<DailySpot, string> = {
  benches: 'beside the benches',
  fence: 'by the park fence',
  trees: 'under the park trees',
  cafe: 'next to the café',
  pavement: 'on the pavement by the Pet Bureau',
}

export const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Everything up to today, newest first. */
const shown = (now: Date, days: DailyDay[]) => days.filter((d) => d.date <= dateKey(now)).reverse()

export const todaysSurprise = (now = new Date(), days = DAYS) => shown(now, days).find((d) => d.date === dateKey(now))

export const dailyNews = (d: DailyDay) => NEWS[d.from] + (d.prop ? ` And look: ${d.prop.name} ${PLACE[d.prop.spot]}.` : '')

/** The last week or so of surprises from one character, newest first. */
export const dailyFrom = (from: DailyFrom, now = new Date(), days = DAYS): { item: string; lines: Line[] }[] =>
  shown(now, days)
    .filter((d) => d.from === from)
    .slice(0, 7)
    .map((d) => ({
      item: d.item ?? '✨',
      lines: [...d.lines.map((text) => ({ who: SPEAKER[from], text })), ...(d.note ? [{ who: 'SYSTEM' as const, text: d.note }] : [])],
    }))

/** One small object per place: the newest one stays until another takes its spot. */
export const dailyProps = (now = new Date(), days = DAYS): DailyProp[] => {
  const bySpot = new Map<DailySpot, DailyProp>()
  for (const d of shown(now, days)) if (d.prop && !bySpot.has(d.prop.spot)) bySpot.set(d.prop.spot, d.prop)
  return [...bySpot.values()]
}

/** The question for one game day. */
export const askFor = (day: string, days = DAYS): Ask => days.find((d) => d.ask && shiftDay(d.date, 1) === day)?.ask ?? QUESTIONS[dayNumber(day) % QUESTIONS.length]
