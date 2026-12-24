/** The real database code of the couple features, run against the real rules (emulator). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Backend, WatchHandlers } from '../../src/data/backend'
import type { ChatMessage, ChatState, CoupleDates, DailyAnswer } from '../../src/models/types'
import { gameDay } from '../../src/utils/couple'

const now = vi.hoisted(() => ({ db: null as unknown, user: null as unknown }))
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }))
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: now.user }), onAuthStateChanged: () => () => {}, signOut: () => {}, signInWithEmailAndPassword: () => {}, sendPasswordResetEmail: () => {} }))
vi.mock('firebase/firestore', async (original) => ({ ...(await original<object>()), initializeFirestore: () => now.db, persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}) }))
vi.mock('../../src/data/config', () => {
  const PLAYER_UIDS = { satyam: 'satyam-uid', ut: 'ut-uid' }
  return { firebaseConfig: {}, PLAYER_UIDS, PUSH_URL: 'https://alerts.test/', RECAPTCHA_KEY: '', roleFromUid: (u: string) => (u === 'ut-uid' ? 'ut' : u === 'satyam-uid' ? 'satyam' : null) }
})

let env: RulesTestEnvironment
let ut: Backend
let satyam: Backend
const alerts: { to: string; who: string; what: string }[] = []

beforeAll(async () => {
  const rules = readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8')
    .replace(/function satyamUid\(\) \{ return '[^']*'; \}/, `function satyamUid() { return 'satyam-uid'; }`)
    .replace(/function utUid\(\) \{ return '[^']*'; \}/, `function utUid() { return 'ut-uid'; }`)
  env = await initializeTestEnvironment({ projectId: 'demo-ut-oi-backend', firestore: { rules, host: '127.0.0.1', port: 8080 } })
  await env.clearFirestore()
  vi.stubGlobal('window', new EventTarget())
  const real = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (String(url) !== 'https://alerts.test/') return real(url, init)
    alerts.push(JSON.parse(String(init!.body)))
    return new Response('[]')
  })
  const { createFirebaseBackend } = await import('../../src/data/firebaseBackend')
  const as = (uid: string) => {
    now.db = env.authenticatedContext(uid).firestore()
    now.user = { uid, getIdToken: async () => 'token' }
    return createFirebaseBackend()
  }
  ut = as('ut-uid')
  satyam = as('satyam-uid')
})
afterAll(() => env?.cleanup())

const until = <T>(get: () => T | undefined | false) => vi.waitFor(() => { const v = get(); if (!v) throw new Error('not yet'); return v }, { timeout: 10_000, interval: 50 })

describe('live database code', () => {
  it('chat: a file in several pieces arrives whole, counts towards the space, and can be deleted', async () => {
    let list: ChatMessage[] = []
    const off = satyam.watchMessages(40, (l) => (list = l), (e) => { throw new Error(e) })
    const base = { text: '', ref: '', w: 0, h: 0, secs: 0, replyTo: '' }
    await ut.sendMessage('ut-uid', { ...base, kind: 'text', text: 'chào' }, undefined, true)
    const bytes = Uint8Array.from({ length: 2_000_000 }, (_, i) => (i * 7) % 251)
    await ut.sendMessage('ut-uid', { ...base, kind: 'video', w: 640, h: 360, secs: 12 }, new Blob([bytes], { type: 'video/mp4' }))
    const video = await until(() => list.find((m) => m.kind === 'video' && !m.pending))
    expect(list.map((m) => m.kind)).toEqual(['text', 'video'])
    expect(video).toMatchObject({ uid: 'ut-uid', size: 2_000_000, parts: 3, mime: 'video/mp4', secs: 12 })
    const back = await satyam.loadMedia(video)
    expect(back.type).toBe('video/mp4')
    expect(Buffer.compare(Buffer.from(await back.arrayBuffer()), Buffer.from(bytes))).toBe(0)
    expect(await satyam.mediaUsed()).toBe(2_000_000)
    expect(alerts).toEqual([{ to: 'satyam-uid', who: 'Út', what: 'video' }]) // the quiet text made no alert

    await satyam.reactMessage('satyam-uid', video.id, '🔥')
    await until(() => list.find((m) => m.id === video.id)?.reactions['satyam-uid'] === '🔥')
    await satyam.reactMessage('satyam-uid', video.id, null)
    await until(() => list.find((m) => m.id === video.id && Object.keys(m.reactions).length === 0))
    await ut.deleteMessage(video)
    await until(() => list.length === 1)
    await expect(satyam.loadMedia(video)).resolves.toBeInstanceOf(Blob) // already opened on this device
    await expect(ut.loadMedia(video)).rejects.toThrow()
    off()
  })

  it('seen, typing and leaving', async () => {
    let s: ChatState = { readAt: 0, activeAt: 0, typingAt: 0 }
    const off = ut.watchChatState('satyam-uid', (x) => (s = x))
    await satyam.touchChat('satyam-uid', 'read')
    await until(() => s.readAt > 0 && s.activeAt > 0 && s.typingAt === 0)
    await satyam.touchChat('satyam-uid', 'typing')
    await until(() => s.typingAt > 0)
    await satyam.touchChat('satyam-uid', 'away')
    await until(() => s.activeAt === 0 && s.typingAt === 0 && s.readAt > 0)
    off()
  })

  it('daily answers, dates and phone addresses', async () => {
    let daily: DailyAnswer[] = []
    let couple: CoupleDates | null = null
    const nothing = () => {}
    const h = new Proxy({ daily: (l: DailyAnswer[]) => (daily = l), couple: (c: CoupleDates | null) => (couple = c), coupleError: (e: string) => { throw new Error(e) } }, { get: (t, k) => t[k as keyof typeof t] ?? nothing }) as unknown as WatchHandlers
    const off = satyam.watch('satyam-uid', h)
    const a = { day: gameDay(), kind: 'guess' as const, question: 'Sea?', answer: 'Yes', guess: 'No', correct: false }
    await ut.answerDaily('ut-uid', a)
    await ut.markDailyPhoto('ut-uid', a.day)
    await until(() => daily[0]?.photo)
    expect(daily).toEqual([{ uid: 'ut-uid', ...a, photo: true }])
    await ut.saveCouple('ut-uid', { since: '2026-01-01', dates: [{ name: 'Trip', date: '2026-05-05' }] })
    await until(() => couple)
    expect(couple).toEqual({ since: '2026-01-01', dates: [{ name: 'Trip', date: '2026-05-05' }] })
    const phone = (n: number) => ({ endpoint: `https://push.test/${n}`, p256dh: 'k', auth: 'a' })
    for (let i = 0; i < 6; i++) await ut.savePush('ut-uid', phone(i), true)
    await ut.savePush('ut-uid', phone(5), false)
    expect(alerts.at(-1)).toMatchObject({ what: 'daily' })
    off()
  })
})
