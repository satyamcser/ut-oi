// Little festivals: the world dresses up on its own around these dates.
// Pure data + date maths (unit-tested). Lunar dates are listed per year.

export type FestivalId = 'tet' | 'midautumn' | 'teachers' | 'womens' | 'christmas' | 'newyear'

export interface Festival {
  id: FestivalId
  name: string
  vi: string
  greeting: string
  decor: string
}

export const FESTIVALS: Record<FestivalId, Festival> = {
  tet: {
    id: 'tet',
    name: 'Lunar New Year',
    vi: 'Tết Nguyên Đán',
    greeting: 'Chúc mừng năm mới! Peach blossoms on the street and red envelopes floating by.',
    decor: 'Peach blossoms, red lanterns, red envelopes',
  },
  midautumn: {
    id: 'midautumn',
    name: 'Mid-Autumn Festival',
    vi: 'Tết Trung Thu',
    greeting: 'A full moon, star lanterns and (imaginary) mooncakes for everyone.',
    decor: 'Star lanterns and a big round moon',
  },
  teachers: {
    id: 'teachers',
    name: 'Vietnamese Teachers’ Day',
    vi: 'Ngày Nhà giáo Việt Nam',
    greeting: 'Flowers for every teacher — including the strict presentation examiner and the English tutor (under investigation).',
    decor: 'Flowers at the academy and a little banner',
  },
  womens: {
    id: 'womens',
    name: 'Women’s Day',
    vi: 'Ngày Phụ nữ',
    greeting: 'Flowers on every doorstep today.',
    decor: 'Flower bouquets along the street',
  },
  christmas: {
    id: 'christmas',
    name: 'Christmas',
    vi: 'Giáng sinh',
    greeting: 'Snow in Hanoi (only here, unfortunately) and a little tree in the park.',
    decor: 'Snow, lights and a tree in the park',
  },
  newyear: {
    id: 'newyear',
    name: 'New Year',
    vi: 'Năm mới',
    greeting: 'Fireworks over the river at night.',
    decor: 'Fireworks',
  },
}

/** First day of the lunar new year and the Mid-Autumn full moon, per year. */
const LUNAR_NEW_YEAR: Record<number, string> = { 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03' }
const MID_AUTUMN: Record<number, string> = { 2026: '2026-09-25', 2027: '2027-09-15', 2028: '2028-10-03', 2029: '2029-09-22', 2030: '2030-09-12' }

const DAY = 24 * 60 * 60 * 1000
const dayNumber = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
const parse = (s: string) => {
  const [y, m, dd] = s.split('-').map(Number)
  return new Date(y, m - 1, dd)
}

interface Window {
  id: FestivalId
  start: Date
  end: Date // inclusive
  main: Date // the day itself
}

/** All festival windows that touch the given year. */
function windows(year: number): Window[] {
  const out: Window[] = []
  const span = (id: FestivalId, main: Date, before: number, after: number) =>
    out.push({ id, main, start: new Date(main.getTime() - before * DAY), end: new Date(main.getTime() + after * DAY) })
  for (const y of [year - 1, year, year + 1]) {
    if (LUNAR_NEW_YEAR[y]) span('tet', parse(LUNAR_NEW_YEAR[y]), 7, 5)
    if (MID_AUTUMN[y]) span('midautumn', parse(MID_AUTUMN[y]), 5, 1)
    span('womens', new Date(y, 2, 8), 1, 1)
    span('womens', new Date(y, 9, 20), 1, 1)
    span('teachers', new Date(y, 10, 20), 2, 1)
    span('christmas', new Date(y, 11, 25), 5, 1)
    span('newyear', new Date(y, 11, 31), 0, 1)
  }
  return out
}

// When two overlap, the bigger celebration wins.
const PRIORITY: FestivalId[] = ['tet', 'newyear', 'christmas', 'midautumn', 'teachers', 'womens']

/** The festival happening on this date, if any. */
export function festivalAt(date: Date): Festival | null {
  const n = dayNumber(date)
  const active = windows(date.getFullYear()).filter((w) => dayNumber(w.start) <= n && n <= dayNumber(w.end))
  if (!active.length) return null
  active.sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id))
  return FESTIVALS[active[0].id]
}

/** Is the street dressed up for Christmas right now? */
export const isChristmas = () => festivalAt(new Date())?.id === 'christmas'

/** The next few festival days after `date` (for the noticeboard). */
export function upcomingFestivals(date: Date, count = 4): { festival: Festival; date: Date }[] {
  const n = dayNumber(date)
  const seen = new Set<string>()
  return windows(date.getFullYear())
    .concat(windows(date.getFullYear() + 1))
    .filter((w) => dayNumber(w.main) > n)
    .sort((a, b) => a.main.getTime() - b.main.getTime())
    .filter((w) => {
      const k = `${w.id}-${dayNumber(w.main)}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, count)
    .map((w) => ({ festival: FESTIVALS[w.id], date: w.main }))
}
