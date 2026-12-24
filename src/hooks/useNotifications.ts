import { useEffect, useMemo } from 'react'
import type { Backend } from '../data/backend'
import { newsLine, partnerNews } from '../utils/news'
import { useChat } from './useChat'
import { useSettings } from './useSettings'
import { nameOf, useWorld } from './useWorld'

// The open game notices news and tells you. What was already announced is
// remembered on this device only. With the alert helper set up (VITE_PUSH_URL),
// the phone also gets alerts while the game is closed.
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

/** Tells the alert helper where this phone is. Safe to repeat: phones change their address now and then. */
async function joinPush(backend: Backend, uid: string) {
  if (!backend.pushUrl || !('PushManager' in window)) return
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (await (await fetch(backend.pushUrl)).text()).trim() }))
  const { endpoint, keys } = sub.toJSON()
  await backend.savePush(uid, { endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth }, true)
}

export async function leavePush(backend: Backend, uid: string) {
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription()
    if (!sub) return
    await backend.savePush(uid, { endpoint: sub.endpoint, p256dh: '', auth: '' }, false)
    await sub.unsubscribe()
  } catch {
    /* nothing to leave */
  }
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
  const { messages, mine, open } = useChat()
  const { backend, user, role, partner, postcards, replies, moments, langs, friendly, stories, scores, cafe, daily } = useWorld()
  const on = settings.notify
  const uid = user?.uid
  const who = partner?.displayName ?? nameOf(role === 'ut' ? 'satyam' : 'ut')
  const unseen = useMemo(() => (open ? [] : (messages ?? []).filter((m) => m.uid !== uid && (m.createdAt ?? 0) > mine.readAt)), [messages, mine.readAt, open, uid])
  const items = useMemo(
    () => (uid ? partnerNews({ postcards, replies, moments, langs, friendly, stories, scores, cafe, daily, unseen }, uid, who) : []),
    [uid, who, postcards, replies, moments, langs, friendly, stories, scores, cafe, daily, unseen],
  )

  const tell = useMemo(
    () => (text: string) => {
      if (document.visibilityState === 'visible') toast(`🔔 ${text}`, 'good')
      // with the alert helper, the phone has already been told
      else if (!backend.pushUrl) show(text).catch(() => toast(`🔔 ${text}`, 'good'))
    },
    [toast, backend],
  )

  useEffect(() => {
    if (on && uid) joinPush(backend, uid).catch(() => undefined)
  }, [on, uid, backend])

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
