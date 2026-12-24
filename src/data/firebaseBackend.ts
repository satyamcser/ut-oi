// The real two-player world: Firebase Auth (email/password, accounts created by
// the owner in the console) + Cloud Firestore with real-time listeners.
// Security is enforced by firestore.rules, not by anything in this file.
import { initializeApp } from 'firebase/app'
import { getAuth, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  addDoc,
  Bytes,
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getAggregateFromServer,
  getDoc,
  getDocFromCache,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  sum,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore'
import { ARTIFACT_FOR, type BackgroundId, type BadgeId, type EggId, type GameId, type PieceId, type Reaction, type StickerId, type ZoneId } from '../content/ids'
import type { CafeColor, MomentType, SceneId, StoryMode } from '../content/moments'
import type { ChatMessage, DailyAnswer, FriendlyChallenge, LanguageChallenge, Moment, Postcard, Presence, PushSub, Reply, ScoreDoc, Story } from '../models/types'
import { friendlyError, type Backend } from './backend'
import { firebaseConfig, PLAYER_UIDS, PUSH_URL, RECAPTCHA_KEY, roleFromUid } from './config'

const ms = (v: unknown): number | null => (v instanceof Timestamp ? v.toMillis() : null)
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

const PART = 900_000 // a Firestore document holds at most 1 MiB
/** Free space for chat photos, voice notes and videos: leaves room for everything else in the 1 GB. */
export const CHAT_SPACE = 700_000_000
/** What the other phone hears about, and the word public/sw.js turns into a sentence. */
const ALERTS: Partial<Record<keyof Backend, string>> = {
  addPostcard: 'postcard',
  addReply: 'reply',
  addLanguageChallenge: 'question',
  addFriendlyChallenge: 'challenge',
  inviteMoment: 'moment',
  answerMoment: 'answer',
  startStory: 'story',
  addStoryLine: 'story',
  saveCafe: 'cafe',
  answerDaily: 'daily',
  addPhoto: 'dayphoto',
}

export function createFirebaseBackend(): Backend {
  const app = initializeApp(firebaseConfig)
  const auth = getAuth(app)
  // Local cache keeps the world on refresh and while briefly offline.
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })

  /** Asks the little alert helper (tools/push/worker.js) to buzz the other phone. Never blocks or fails the action itself. */
  const alertOther = async (what: string) => {
    const u = auth.currentUser
    if (!PUSH_URL || !u) return
    const mine = roleFromUid(u.uid)
    if (!mine) return
    try {
      await fetch(PUSH_URL, {
        method: 'POST',
        keepalive: true,
        headers: { authorization: `Bearer ${await u.getIdToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ to: PLAYER_UIDS[mine === 'ut' ? 'satyam' : 'ut'], who: mine === 'ut' ? 'Út' : 'Satyam', what }),
      })
    } catch {
      /* the message itself is already saved */
    }
  }
  let used: number | null = null
  const mediaUsed = async () => (used ??= Number((await getAggregateFromServer(collection(db, 'messages'), { total: sum('size') })).data().total) || 0)

  const api: Backend = {
    mode: 'firebase',

    onAuth(cb) {
      return onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null))
    },
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    },
    async sendReset(email) {
      await sendPasswordResetEmail(auth, email.trim())
    },
    async signOut() {
      await signOut(auth)
    },
    roleOf: roleFromUid,

    watch(_uid, h) {
      let lastSynced: number | null = null
      const touch = (snap: { metadata: { fromCache: boolean } }) => {
        if (!snap.metadata.fromCache) lastSynced = Date.now()
        h.sync({ kind: navigator.onLine ? 'online' : 'offline', lastSynced })
      }
      const fail = (e: unknown) => h.error(friendlyError(e))
      const list = (snap: QuerySnapshot<DocumentData>) => snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }), pending: d.metadata.hasPendingWrites }))

      const unsubs = [
        onSnapshot(collection(db, 'players'), { includeMetadataChanges: true }, (snap) => {
          touch(snap)
          h.players(
            list(snap).map(({ id, data }) => ({
              uid: id,
              role: data.role,
              displayName: String(data.displayName ?? ''),
              avatar: data.avatar,
              badges: arr<BadgeId>(data.badges),
              eggs: arr<EggId>(data.eggs),
              pieces: arr<PieceId>(data.pieces),
              visited: arr<ZoneId>(data.visited),
              letterSeen: Boolean(data.letterSeen),
              romanceOff: data.romanceOff === true,
            })),
          )
        }, fail),
        onSnapshot(collection(db, 'scores'), (snap) => {
          touch(snap)
          h.scores(list(snap).map(({ data }) => ({ uid: data.uid, gameId: data.gameId, bestScore: data.bestScore, lastScore: data.lastScore, totalPlays: data.totalPlays }) as ScoreDoc))
        }, fail),
        onSnapshot(query(collection(db, 'postcards'), orderBy('createdAt', 'desc'), limit(200)), { includeMetadataChanges: true }, (snap) => {
          touch(snap)
          h.postcards(
            list(snap).map(({ id, data, pending }) => ({
              id,
              authorUid: data.authorUid,
              kind: data.kind,
              backgroundId: data.backgroundId as BackgroundId,
              text: String(data.text ?? ''),
              stickerIds: arr<StickerId>(data.stickerIds),
              reactions: (data.reactions ?? {}) as Record<string, Reaction>,
              createdAt: ms(data.createdAt),
              updatedAt: ms(data.updatedAt),
              pending,
            }) as Postcard),
          )
        }, fail),
        onSnapshot(query(collection(db, 'languageChallenges'), orderBy('createdAt', 'desc'), limit(100)), (snap) => {
          touch(snap)
          h.languageChallenges(
            list(snap).map(({ id, data }) => ({
              id,
              authorUid: data.authorUid,
              targetUid: data.targetUid,
              prompt: String(data.prompt ?? ''),
              options: arr<string>(data.options),
              correctIndex: data.correctIndex,
              status: data.status,
              answerIndex: data.answerIndex,
              createdAt: ms(data.createdAt),
            }) as LanguageChallenge),
          )
        }, fail),
        onSnapshot(query(collection(db, 'friendlyChallenges'), orderBy('createdAt', 'desc'), limit(100)), (snap) => {
          touch(snap)
          h.friendlyChallenges(
            list(snap).map(({ id, data }) => ({
              id,
              creatorUid: data.creatorUid,
              targetUid: data.targetUid,
              gameId: data.gameId,
              scoreToBeat: data.scoreToBeat,
              status: data.status,
              createdAt: ms(data.createdAt),
            }) as FriendlyChallenge),
          )
        }, fail),
        onSnapshot(doc(db, 'sharedWorld', 'main'), (snap) => {
          touch(snap)
          h.world({ petArtifacts: (snap.data()?.petArtifacts ?? {}) as Record<string, string> })
        }, fail),
        // Newer collections: if the published rules don't know them yet, only these features pause.
        onSnapshot(query(collection(db, 'moments'), orderBy('createdAt', 'desc'), limit(100)), (snap) => {
          h.moments(
            list(snap).map(({ id, data }) => ({
              id,
              fromUid: data.fromUid,
              toUid: data.toUid,
              type: data.type as MomentType,
              scene: data.scene as SceneId,
              line: String(data.line ?? ''),
              status: data.status,
              variant: String(data.variant ?? ''),
              reply: String(data.reply ?? ''),
              saved: (data.saved ?? {}) as Record<string, boolean>,
              createdAt: ms(data.createdAt),
              updatedAt: ms(data.updatedAt),
            }) as Moment),
          )
        }, (e) => h.extrasError(friendlyError(e))),
        onSnapshot(query(collection(db, 'replies'), orderBy('createdAt', 'asc'), limit(500)), { includeMetadataChanges: true }, (snap) => {
          h.replies(
            list(snap).map(({ id, data, pending }) => ({
              id,
              postId: String(data.postId ?? ''),
              authorUid: data.authorUid,
              text: String(data.text ?? ''),
              createdAt: ms(data.createdAt),
              pending,
            }) as Reply),
          )
        }, (e) => h.extrasError(friendlyError(e))),
        onSnapshot(query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(50)), (snap) => {
          h.stories(
            list(snap).map(({ id, data }) => ({
              id,
              creatorUid: data.creatorUid,
              mode: data.mode as StoryMode,
              lines: arr<{ uid: string; text: string }>(data.lines),
              status: data.status,
              createdAt: ms(data.createdAt),
              updatedAt: ms(data.updatedAt),
            }) as Story),
          )
        }, (e) => h.extrasError(friendlyError(e))),
        onSnapshot(doc(db, 'cafeBoard', 'main'), (snap) => {
          const d = snap.data()
          h.cafe(
            d
              ? {
                  name: String(d.name ?? ''),
                  tagline: String(d.tagline ?? ''),
                  color: d.color as CafeColor,
                  dishes: arr<string>(d.dishes),
                  updatedBy: d.updatedBy ?? null,
                  updatedAt: ms(d.updatedAt),
                }
              : null,
          )
        }, (e) => h.extrasError(friendlyError(e))),
        // Two small entries a day; 2000 covers almost three years of streaks.
        onSnapshot(query(collection(db, 'daily'), orderBy('day', 'desc'), limit(2000)), (snap) => {
          h.daily(
            list(snap).map(({ data }) => ({
              uid: data.uid,
              day: String(data.day ?? ''),
              kind: data.kind,
              question: String(data.question ?? ''),
              answer: String(data.answer ?? ''),
              guess: String(data.guess ?? ''),
              correct: data.correct === true,
              photo: data.photo === true,
            }) as DailyAnswer),
          )
        }, (e) => h.coupleError(friendlyError(e))),
        onSnapshot(doc(db, 'couple', 'main'), (snap) => {
          const d = snap.data()
          h.couple(d ? { since: String(d.since ?? ''), dates: arr<{ name: string; date: string }>(d.dates) } : null)
        }, (e) => h.coupleError(friendlyError(e))),
      ]
      const onLine = () => h.sync({ kind: navigator.onLine ? 'online' : 'offline', lastSynced })
      window.addEventListener('online', onLine)
      window.addEventListener('offline', onLine)
      return () => {
        unsubs.forEach((u) => u())
        window.removeEventListener('online', onLine)
        window.removeEventListener('offline', onLine)
      }
    },

    async savePlayer(uid, role, patch, existing) {
      const ref = doc(db, 'players', uid)
      if (!existing) {
        await setDoc(ref, {
          role,
          displayName: patch.displayName ?? (role === 'ut' ? 'Út' : 'Satyam'),
          avatar: patch.avatar,
          badges: patch.badges ?? [],
          eggs: patch.eggs ?? [],
          pieces: patch.pieces ?? [],
          visited: patch.visited ?? [],
          letterSeen: patch.letterSeen ?? false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      } else {
        await updateDoc(ref, { ...patch, updatedAt: serverTimestamp() })
      }
    },

    async recordScore(uid, gameId: GameId, score) {
      const ref = doc(db, 'scores', `${uid}_${gameId}`)
      return runTransaction(db, async (tx) => {
        const snap = await tx.get(ref)
        if (!snap.exists()) {
          tx.set(ref, { uid, gameId, bestScore: score, lastScore: score, totalPlays: 1, updatedAt: serverTimestamp() })
          return { bestScore: score, totalPlays: 1, isNewBest: true }
        }
        const d = snap.data()
        const bestScore = Math.max(d.bestScore, score)
        tx.update(ref, { lastScore: score, bestScore, totalPlays: d.totalPlays + 1, updatedAt: serverTimestamp() })
        return { bestScore, totalPlays: d.totalPlays + 1, isNewBest: score > d.bestScore }
      })
    },

    async addPostcard(uid, input) {
      await addDoc(collection(db, 'postcards'), {
        authorUid: uid,
        kind: input.kind,
        backgroundId: input.backgroundId,
        text: input.text,
        stickerIds: input.stickerIds,
        visibility: 'shared',
        reactions: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    },
    async editPostcard(id, input) {
      await updateDoc(doc(db, 'postcards', id), { ...input, updatedAt: serverTimestamp() })
    },
    async deletePostcard(id) {
      await deleteDoc(doc(db, 'postcards', id))
    },
    async deleteMyPostcards(uid) {
      const snap = await getDocs(query(collection(db, 'postcards'), where('authorUid', '==', uid)))
      const batch = writeBatch(db)
      snap.docs.forEach((d) => batch.delete(d.ref))
      await batch.commit()
      return snap.size
    },
    async setReaction(uid, postId, emoji) {
      await updateDoc(doc(db, 'postcards', postId), new FieldPath('reactions', uid), emoji ?? deleteField())
    },

    async addLanguageChallenge(uid, targetUid, input) {
      await addDoc(collection(db, 'languageChallenges'), {
        authorUid: uid,
        targetUid,
        prompt: input.prompt,
        options: input.options,
        correctIndex: input.correctIndex,
        status: 'open',
        answerIndex: -1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    },
    async editLanguageChallenge(id, input) {
      await updateDoc(doc(db, 'languageChallenges', id), { ...input, updatedAt: serverTimestamp() })
    },
    async answerLanguageChallenge(id, answerIndex) {
      await updateDoc(doc(db, 'languageChallenges', id), {
        status: answerIndex === null ? 'skipped' : 'answered',
        answerIndex: answerIndex ?? -1,
        updatedAt: serverTimestamp(),
      })
    },
    async deleteLanguageChallenge(id) {
      await deleteDoc(doc(db, 'languageChallenges', id))
    },

    async addFriendlyChallenge(uid, targetUid, gameId, scoreToBeat) {
      await addDoc(collection(db, 'friendlyChallenges'), {
        creatorUid: uid,
        targetUid,
        gameId,
        scoreToBeat,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    },
    async resolveFriendlyChallenge(id, status) {
      await updateDoc(doc(db, 'friendlyChallenges', id), { status, updatedAt: serverTimestamp() })
    },
    async deleteFriendlyChallenge(id) {
      await deleteDoc(doc(db, 'friendlyChallenges', id))
    },

    async contributeArtifact(uid, role) {
      await setDoc(doc(db, 'sharedWorld', 'main'), { petArtifacts: { [uid]: ARTIFACT_FOR[role] }, updatedAt: serverTimestamp() }, { merge: true })
    },

    async inviteMoment(uid, toUid, input) {
      await addDoc(collection(db, 'moments'), {
        fromUid: uid,
        toUid,
        type: input.type,
        scene: input.scene,
        line: input.line,
        status: 'pending',
        variant: '',
        reply: '',
        saved: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    },
    async answerMoment(id, answer) {
      await updateDoc(doc(db, 'moments', id), { status: answer.status, variant: answer.variant, reply: answer.reply, updatedAt: serverTimestamp() })
    },
    async keepMoment(uid, id, keep) {
      await updateDoc(doc(db, 'moments', id), new FieldPath('saved', uid), keep)
    },
    async deleteMoment(id) {
      await deleteDoc(doc(db, 'moments', id))
    },

    async addReply(uid, postId, text) {
      await addDoc(collection(db, 'replies'), { postId, authorUid: uid, text, createdAt: serverTimestamp() })
    },
    async deleteReply(id) {
      await deleteDoc(doc(db, 'replies', id))
    },

    async startStory(uid, mode, firstLine) {
      await addDoc(collection(db, 'stories'), {
        creatorUid: uid,
        mode,
        lines: [{ uid, text: firstLine }],
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    },
    async addStoryLine(uid, storyId, text) {
      const ref = doc(db, 'stories', storyId)
      // A transaction keeps earlier lines exactly as they are, even if both write at once.
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref)
        const lines = arr<{ uid: string; text: string }>(snap.data()?.lines)
        if (lines.length && lines[lines.length - 1].uid === uid) throw new Error('It’s the other person’s turn.')
        tx.update(ref, { lines: [...lines, { uid, text }], updatedAt: serverTimestamp() })
      })
    },
    async finishStory(storyId) {
      await updateDoc(doc(db, 'stories', storyId), { status: 'finished', updatedAt: serverTimestamp() })
    },
    async deleteStory(storyId) {
      await deleteDoc(doc(db, 'stories', storyId))
    },

    async saveCafe(uid, board) {
      await setDoc(doc(db, 'cafeBoard', 'main'), { ...board, updatedBy: uid, updatedAt: serverTimestamp() })
    },

    async answerDaily(uid, a) {
      await setDoc(doc(db, 'daily', `${a.day}_${uid}`), { uid, ...a, photo: false, createdAt: serverTimestamp() })
    },
    async markDailyPhoto(uid, day) {
      await updateDoc(doc(db, 'daily', `${day}_${uid}`), { photo: true })
    },
    async saveCouple(uid, dates) {
      await setDoc(doc(db, 'couple', 'main'), { ...dates, updatedBy: uid, updatedAt: serverTimestamp() })
    },

    watchPhotos(cb, onError, count = 30) {
      return onSnapshot(
        query(collection(db, 'photos'), orderBy('createdAt', 'desc'), limit(count)),
        { includeMetadataChanges: true },
        (snap) =>
          cb(
            snap.docs.map((d) => {
              const data = d.data({ serverTimestamps: 'estimate' })
              return {
                id: d.id,
                authorUid: data.authorUid,
                data: String(data.data ?? ''),
                caption: String(data.caption ?? ''),
                createdAt: ms(data.createdAt),
                pending: d.metadata.hasPendingWrites,
              }
            }),
          ),
        (e) => onError(friendlyError(e)),
      )
    },
    async addPhoto(uid, data, caption) {
      await addDoc(collection(db, 'photos'), { authorUid: uid, data, caption, createdAt: serverTimestamp() })
    },
    async deletePhoto(id) {
      await deleteDoc(doc(db, 'photos', id))
    },

    watchPresence(uid, partnerUid, sharing, onMine, onPartner) {
      const toPresence = (d: DocumentData | undefined): Presence | null =>
        d
          ? {
              share: d.share === true,
              here: d.here === true,
              x: Number(d.x ?? 0),
              y: Number(d.y ?? 0),
              dir: Number(d.dir ?? 0),
              emote: String(d.emote ?? ''),
              emoteAt: Number(d.emoteAt ?? 0),
              updatedAt: ms(d.updatedAt),
            }
          : null
      const offMine = onSnapshot(
        doc(db, 'presence', uid),
        (snap) => onMine(toPresence(snap.data({ serverTimestamps: 'estimate' }))),
        () => onMine(null),
      )
      // The other person's position is only readable while BOTH share; retry quietly until then.
      let offPartner: (() => void) | null = null
      let retry: ReturnType<typeof setTimeout> | null = null
      let alive = true
      const listen = () => {
        if (!alive || !sharing) return
        offPartner = onSnapshot(
          doc(db, 'presence', partnerUid),
          (snap) => onPartner(toPresence(snap.data({ serverTimestamps: 'estimate' }))),
          () => {
            onPartner(null)
            offPartner = null
            retry = setTimeout(listen, 15000)
          },
        )
      }
      if (sharing) listen()
      else onPartner(null)
      return () => {
        alive = false
        offMine()
        offPartner?.()
        if (retry) clearTimeout(retry)
      }
    },
    async setPresence(uid, p) {
      await setDoc(doc(db, 'presence', uid), { ...p, updatedAt: serverTimestamp() })
    },

    // ------------------------------------------------------------ private chat
    watchMessages(count, cb, onError) {
      return onSnapshot(
        query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(count)),
        { includeMetadataChanges: true },
        (snap) =>
          cb(
            snap.docs
              .map((d) => {
                const data = d.data({ serverTimestamps: 'estimate' })
                return {
                  id: d.id,
                  uid: data.uid,
                  kind: data.kind,
                  text: String(data.text ?? ''),
                  ref: String(data.ref ?? ''),
                  mime: String(data.mime ?? ''),
                  size: Number(data.size ?? 0),
                  parts: Number(data.parts ?? 0),
                  w: Number(data.w ?? 0),
                  h: Number(data.h ?? 0),
                  secs: Number(data.secs ?? 0),
                  replyTo: String(data.replyTo ?? ''),
                  reactions: (data.reactions ?? {}) as Record<string, string>,
                  createdAt: ms(data.createdAt),
                  pending: d.metadata.hasPendingWrites,
                } as ChatMessage
              })
              .reverse(),
          ),
        (e) => onError(friendlyError(e)),
      )
    },
    async sendMessage(uid, input, media, quiet) {
      const ref = doc(collection(db, 'messages'))
      const bytes = media ? new Uint8Array(await media.arrayBuffer()) : null
      const parts = bytes ? Math.ceil(bytes.length / PART) : 0
      if (bytes) {
        if ((await mediaUsed()) + bytes.length > CHAT_SPACE) throw new Error('The space for photos and videos is full. Delete some old ones first (ⓘ at the top of the chat).')
        // The pieces go first, so the other person never sees a message that can't open yet.
        for (let i = 0; i < parts; i++)
          await setDoc(doc(db, 'media', `${ref.id}_${i}`), { uid, data: Bytes.fromUint8Array(bytes.slice(i * PART, (i + 1) * PART)), createdAt: serverTimestamp() })
      }
      await setDoc(ref, { uid, ...input, mime: (media?.type ?? '').slice(0, 60), size: bytes?.length ?? 0, parts, reactions: {}, createdAt: serverTimestamp() })
      if (bytes && used !== null) used += bytes.length
      if (!quiet) void alertOther(input.kind)
    },
    async reactMessage(uid, id, emoji) {
      await updateDoc(doc(db, 'messages', id), new FieldPath('reactions', uid), emoji ?? deleteField())
    },
    async deleteMessage(m) {
      const batch = writeBatch(db)
      batch.delete(doc(db, 'messages', m.id))
      for (let i = 0; i < m.parts; i++) batch.delete(doc(db, 'media', `${m.id}_${i}`))
      await batch.commit()
      if (used !== null) used -= m.size
    },
    async loadMedia(m) {
      const pieces = await Promise.all(
        Array.from({ length: m.parts }, async (_, i) => {
          const ref = doc(db, 'media', `${m.id}_${i}`)
          // Already on this device? Then don't download it again.
          const snap = await getDocFromCache(ref).catch(() => getDoc(ref))
          const data = snap.data()?.data as Bytes | undefined
          if (!data) throw new Error('This file is no longer there.')
          return data.toUint8Array() as Uint8Array<ArrayBuffer>
        }),
      )
      return new Blob(pieces, { type: m.mime })
    },
    mediaUsed,
    watchChatState(uid, cb) {
      return onSnapshot(
        doc(db, 'chatState', uid),
        (snap) => {
          const d = snap.data({ serverTimestamps: 'estimate' })
          cb({ readAt: ms(d?.readAt) ?? 0, activeAt: ms(d?.activeAt) ?? 0, typingAt: ms(d?.typingAt) ?? 0 })
        },
        () => undefined,
      )
    },
    async touchChat(uid, what) {
      const now = serverTimestamp()
      const never = Timestamp.fromMillis(0)
      const patch = { read: { readAt: now, activeAt: now }, active: { activeAt: now }, typing: { typingAt: now, activeAt: now }, away: { activeAt: never, typingAt: never } }[what]
      await setDoc(doc(db, 'chatState', uid), patch, { merge: true })
    },

    pushUrl: PUSH_URL || null,
    async savePush(uid, sub, on) {
      const ref = doc(db, 'push', uid)
      await runTransaction(db, async (tx) => {
        const others = arr<PushSub>((await tx.get(ref)).data()?.subs).filter((s) => s.endpoint !== sub.endpoint)
        tx.set(ref, { subs: on ? [sub, ...others].slice(0, 5) : others })
      })
    },

    askSimba: RECAPTCHA_KEY ? async (turns, text) => (await import('./simbaChat')).askSimba(turns, text) : null,
  }

  for (const [name, what] of Object.entries(ALERTS)) {
    const act = api[name as 'addPostcard'] as (...args: unknown[]) => Promise<unknown>
    Object.assign(api, {
      [name]: async (...args: unknown[]) => {
        const r = await act(...args)
        void alertOther(what)
        return r
      },
    })
  }
  return api
}
