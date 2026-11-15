// Time of day and weather for the 3D street. Pure functions (unit-tested).
// The light follows the viewer's own clock, so each of you sees your own
// morning or night. Rain is picked by the calendar date, so on a given day
// it's the same weather for both of you (time zones aside).

export interface SkyKey {
  h: number
  sky: string
  sun: string
  sunI: number
  hemiSky: string
  hemiGround: string
  hemi: number
  night: number // 0 = full day, 1 = deep night (lanterns + stars)
}

const KEYS: SkyKey[] = [
  { h: 0, sky: '#18203A', sun: '#8FA6D8', sunI: 0.35, hemiSky: '#4A5A86', hemiGround: '#1F2747', hemi: 0.55, night: 1 },
  { h: 5, sky: '#18203A', sun: '#8FA6D8', sunI: 0.35, hemiSky: '#4A5A86', hemiGround: '#1F2747', hemi: 0.55, night: 1 },
  { h: 6.5, sky: '#E9B9A2', sun: '#FFC9A0', sunI: 0.95, hemiSky: '#FCE3D0', hemiGround: '#3E4A78', hemi: 0.95, night: 0.35 },
  { h: 9, sky: '#BFD8EA', sun: '#FFF4DE', sunI: 1.7, hemiSky: '#F4F1E6', hemiGround: '#6F86B5', hemi: 1.2, night: 0 },
  { h: 16.5, sky: '#BFD8EA', sun: '#FFF4DE', sunI: 1.7, hemiSky: '#F4F1E6', hemiGround: '#6F86B5', hemi: 1.2, night: 0 },
  { h: 18, sky: '#E9B9A2', sun: '#FFD9A8', sunI: 1.6, hemiSky: '#FCE3D0', hemiGround: '#3E4A78', hemi: 1.25, night: 0.12 },
  { h: 19.5, sky: '#8C6E9A', sun: '#F2A08F', sunI: 0.8, hemiSky: '#D9B8C8', hemiGround: '#2C3558', hemi: 0.8, night: 0.6 },
  { h: 21, sky: '#18203A', sun: '#8FA6D8', sunI: 0.35, hemiSky: '#4A5A86', hemiGround: '#1F2747', hemi: 0.55, night: 1 },
  { h: 24, sky: '#18203A', sun: '#8FA6D8', sunI: 0.35, hemiSky: '#4A5A86', hemiGround: '#1F2747', hemi: 0.55, night: 1 },
]

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const mixHex = (a: string, b: string, t: number) =>
  '#' +
  hex(a)
    .map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0'))
    .join('')

/** Light settings for any hour (0–24), smoothly blended between key times. */
export function skyAt(hour: number): Omit<SkyKey, 'h'> {
  const h = ((hour % 24) + 24) % 24
  let i = 0
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++
  const a = KEYS[i]
  const b = KEYS[i + 1]
  const t = b.h === a.h ? 0 : (h - a.h) / (b.h - a.h)
  const n = (x: number, y: number) => x + (y - x) * t
  return {
    sky: mixHex(a.sky, b.sky, t),
    sun: mixHex(a.sun, b.sun, t),
    sunI: n(a.sunI, b.sunI),
    hemiSky: mixHex(a.hemiSky, b.hemiSky, t),
    hemiGround: mixHex(a.hemiGround, b.hemiGround, t),
    hemi: n(a.hemi, b.hemi),
    night: n(a.night, b.night),
  }
}

/** About one day in four is a gentle rainy day. Same answer for the same date. */
export function rainyDay(d: Date): boolean {
  const key = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
  let x = key
  x = ((x >>> 16) ^ x) * 0x45d9f3b
  x = ((x >>> 16) ^ x) * 0x45d9f3b
  x = (x >>> 16) ^ x
  return (x >>> 0) % 4 === 0
}
