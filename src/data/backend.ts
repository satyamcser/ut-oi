import type { GameId, Reaction, Role } from '../content/ids'
import type { StoryMode } from '../content/moments'
import type {
  AuthUser,
  ChallengeInput,
  ChatMessage,
  ChatState,
  CoupleDates,
  DailyAnswer,
  FriendlyChallenge,
  LanguageChallenge,
  CafeBoard,
  Moment,
  MomentAnswer,
  PhotoStory,
  Presence,
  Story,
  MomentInput,
  MessageInput,
  PlayerDoc,
  PlayerPatch,
  Postcard,
  PostcardInput,
  PushSub,
  Reply,
  ScoreDoc,
  ScoreResult,
  SharedWorld,
  SimbaTurn,
  SyncState,
} from '../models/types'

export interface WatchHandlers {
  players(list: PlayerDoc[]): void
  scores(list: ScoreDoc[]): void
  postcards(list: Postcard[]): void
  languageChallenges(list: LanguageChallenge[]): void
  friendlyChallenges(list: FriendlyChallenge[]): void
  world(w: SharedWorld): void
  moments(list: Moment[]): void
  replies(list: Reply[]): void
  stories(list: Story[]): void
  cafe(board: CafeBoard | null): void
  daily(list: DailyAnswer[]): void
  couple(dates: CoupleDates | null): void
  /** The daily question and special dates need the newest rules; until then only they pause. */
  coupleError(message: string): void
  sync(s: SyncState): void
  error(message: string): void
  /**
   * Errors from the newer collections (moments, replies). Kept separate so a
   * database that hasn't got the updated rules yet only disables those
   * features instead of locking the whole world.
   */
  extrasError(message: string): void
}

/**
 * Everything the game needs from storage. Two implementations:
 *  - firebaseBackend: the real private two-player world (Auth + Firestore).
 *  - demoBackend: "Try demo" — in memory only, never saved or shared.
 */
export interface Backend {
  readonly mode: 'firebase' | 'demo'
  onAuth(cb: (user: AuthUser | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  sendReset(email: string): Promise<void>
  signOut(): Promise<void>
  /** Role comes from the account's UID, never from anything the user picks. */
  roleOf(uid: string): Role | null
  watch(uid: string, h: WatchHandlers): () => void

  savePlayer(uid: string, role: Role, patch: PlayerPatch, existing: PlayerDoc | null): Promise<void>
  recordScore(uid: string, gameId: GameId, score: number): Promise<ScoreResult>

  addPostcard(uid: string, input: PostcardInput): Promise<void>
  editPostcard(id: string, input: Omit<PostcardInput, 'kind'>): Promise<void>
  deletePostcard(id: string): Promise<void>
  deleteMyPostcards(uid: string): Promise<number>
  setReaction(uid: string, postId: string, emoji: Reaction | null): Promise<void>

  addLanguageChallenge(uid: string, targetUid: string, input: ChallengeInput): Promise<void>
  editLanguageChallenge(id: string, input: ChallengeInput): Promise<void>
  answerLanguageChallenge(id: string, answerIndex: number | null): Promise<void>
  deleteLanguageChallenge(id: string): Promise<void>

  addFriendlyChallenge(uid: string, targetUid: string, gameId: GameId, scoreToBeat: number): Promise<void>
  resolveFriendlyChallenge(id: string, status: 'completed' | 'dismissed'): Promise<void>
  deleteFriendlyChallenge(id: string): Promise<void>

  contributeArtifact(uid: string, role: Role): Promise<void>

  inviteMoment(uid: string, toUid: string, input: MomentInput): Promise<void>
  answerMoment(id: string, answer: MomentAnswer): Promise<void>
  keepMoment(uid: string, id: string, keep: boolean): Promise<void>
  deleteMoment(id: string): Promise<void>

  addReply(uid: string, postId: string, text: string): Promise<void>
  deleteReply(id: string): Promise<void>

  startStory(uid: string, mode: StoryMode, firstLine: string): Promise<void>
  addStoryLine(uid: string, storyId: string, text: string): Promise<void>
  finishStory(storyId: string): Promise<void>
  deleteStory(storyId: string): Promise<void>

  saveCafe(uid: string, board: Omit<CafeBoard, 'updatedBy' | 'updatedAt'>): Promise<void>

  answerDaily(uid: string, a: Omit<DailyAnswer, 'uid' | 'photo'>): Promise<void>
  /** Marks today's answer as having a photo of the day too (for points). */
  markDailyPhoto(uid: string, day: string): Promise<void>
  saveCouple(uid: string, dates: CoupleDates): Promise<void>

  /** Photos are only loaded while the photo corner is open. */
  watchPhotos(cb: (list: PhotoStory[]) => void, onError: (message: string) => void, count?: number): () => void
  addPhoto(uid: string, data: string, caption: string): Promise<void>
  deletePhoto(id: string): Promise<void>

  /** Live walking together: my own sharing state, and the other person's position while we both share. */
  watchPresence(uid: string, partnerUid: string, sharing: boolean, onMine: (p: Presence | null) => void, onPartner: (p: Presence | null) => void): () => void
  setPresence(uid: string, p: Omit<Presence, 'updatedAt'>): Promise<void>

  /** The private chat: the newest messages, oldest first. */
  watchMessages(count: number, cb: (list: ChatMessage[]) => void, onError: (message: string) => void): () => void
  /** Resolves when it has really been sent. `quiet` skips the phone alert (they are looking at the chat). */
  sendMessage(uid: string, input: MessageInput, media?: Blob, quiet?: boolean): Promise<void>
  reactMessage(uid: string, id: string, emoji: string | null): Promise<void>
  deleteMessage(m: ChatMessage): Promise<void>
  loadMedia(m: ChatMessage): Promise<Blob>
  /** Bytes used by photos, voice notes and videos in the chat. */
  mediaUsed(): Promise<number>
  watchChatState(uid: string, cb: (s: ChatState) => void): () => void
  touchChat(uid: string, what: 'read' | 'active' | 'typing' | 'away'): Promise<void>

  /** Phone alerts with the game closed; null when that isn't set up. */
  readonly pushUrl: string | null
  savePush(uid: string, sub: PushSub, on: boolean): Promise<void>

  /** Simba's AI chat; null when it isn't set up. */
  askSimba: ((turns: SimbaTurn[], text: string) => Promise<string>) | null

  /** Demo only. */
  demoSignIn?(role: Role): void
}

/** Short, honest, non-technical messages. Auth errors stay generic on purpose. */
export function friendlyError(err: unknown): string {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : ''
  const msg = err instanceof Error ? err.message : String(err ?? '')
  if (code.startsWith('auth/')) {
    if (code === 'auth/too-many-requests') return 'Too many attempts. Take a short break and try again.'
    if (code === 'auth/network-request-failed') return 'No connection. Check your internet and try again.'
    return 'That email and password didn’t work. Check both and try again.'
  }
  if (code === 'permission-denied' || /permission/i.test(msg)) {
    return 'The little world said no to that change. If you just saved, wait a few seconds and retry.'
  }
  if (code === 'unavailable' || /offline|network|unavailable/i.test(msg)) {
    return 'You seem to be offline. Nothing new was saved — try again when you’re connected.'
  }
  if (code === 'failed-precondition') return 'Something got out of sync. Refresh the page and try again.'
  return msg.length > 140 ? msg.slice(0, 137) + '…' : msg || 'Something went wrong.'
}
