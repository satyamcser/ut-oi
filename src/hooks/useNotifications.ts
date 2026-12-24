import { useEffect, useMemo } from 'react'
import { newsLine, partnerNews } from '../utils/news'
import { useSettings } from './useSettings'
import { nameOf, useWorld } from './useWorld'

// Notifications without a server: the open game (also in the background, for as
// long as the phone lets it run) notices news and tells you. What was already
// announced is remembered on this device only.
const BASE = import.meta.env.BASE_URL
const key = (uid: string) => `ut-oi.news.v1.${uid}`

function readKnown(uid: string): Set<string> | null {
  try {
    const raw = localStorage.getItem(key(uid))
    return raw ? new Set(JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}
function saveKnown(uid: string, ids: string[]) {
  try {
    localStorage.setItem(key(uid), JSON.stringify([...new Set(ids)].slice(-1500)))
  } catch {
    /* private mode */
  }
}

async function show(text: string) {
  const reg = await navigator.serviceWorker.ready
  await reg.showNotification('Út ơi!', { body: text, icon: `${BASE}apple-touch-icon.png` })
}

/** Ask for permission (must follow a tap). Returns what to tell the person, or null when it worked. */
export async function turnOnNotifications(): Promise<string | null> {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'On iPhone, add the game to your Home Screen first (Share → Add to Home Screen), then turn this on from there.'
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked for this game. Allow them in your phone or browser settings, then try again.'
  try {
    await navigator.serviceWorker.register(`${BASE}sw.js`)
    await show('Notifications are on. The cat has been informed.')
    return null
  } catch {
    return 'This browser couldn’t turn notifications on.'
  }
}

export function useNotifications(theyAreHere: boolean) {
  const { settings, toast } = useSettings()
  const { user, role, partner, postcards, replies, moments, langs, friendly, stories, scores, cafe } = useWorld()
  const on = settings.notify
  const uid = user?.uid
  const who = partner?.displayName ?? nameOf(role === 'ut' ? 'satyam' : 'ut')
  const items = useMemo(
    () => (uid ? partnerNews({ postcards, replies, moments, langs, friendly, stories, scores, cafe }, uid, who) : []),
    [uid, who, postcards, replies, moments, langs, friendly, stories, scores, cafe],
  )

  const tell = useMemo(
    () => (text: string) => {
      if (document.visibilityState === 'visible') toast(`🔔 ${text}`, 'good')
      else show(text).catch(() => toast(`🔔 ${text}`, 'good'))
    },
    [toast],
  )

  useEffect(() => {
    if (!uid) return
    if (!on) {
      try {
        localStorage.removeItem(key(uid))
      } catch {
        /* private mode */
      }
      return
    }
    // Wait a moment so several changes become one message. The first time, everything
    // already here counts as seen.
    const first = !readKnown(uid)
    const t = setTimeout(
      () => {
        const known = readKnown(uid)
        const line = known && newsLine(items, known, who)
        saveKnown(uid, [...(known ?? []), ...items.map((i) => i.id)])
        if (line) tell(line)
      },
      first ? 4000 : 1500,
    )
    return () => clearTimeout(t)
  }, [on, uid, items, who, tell])

  useEffect(() => {
    if (on && theyAreHere) tell(`${who} is on the street with you.`)
  }, [on, theyAreHere, who, tell])
}
