import { useEffect, useState } from 'react'
import { gameDay } from '../utils/couple'

/** Today's game day; moves on by itself at 8:00 in Korea. */
export function useGameDay(): string {
  const [day, setDay] = useState(() => gameDay())
  useEffect(() => {
    const t = setInterval(() => setDay(gameDay()), 30_000)
    return () => clearInterval(t)
  }, [])
  return day
}
