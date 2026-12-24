import type { BackgroundId, BadgeId, EggId, GameId, PieceId, Reaction, Role, StickerId, ZoneId } from '../content/ids'
import type { CafeColor, MomentType, SceneId, StoryMode } from '../content/moments'
import type { AskKind } from '../content/questions'

export interface AvatarConfig {
  hair: number // 0..3 style
  hairColor: number // 0..3
  skin: number // 0..3
  outfit: 'casual' | 'aodai'
  accessory: number // 0 none, 1 nón lá, 2 paw pin, 3 flower clip
}

export interface PlayerDoc {
  uid: string
  role: Role
  displayName: string
  avatar: AvatarConfig
  badges: BadgeId[]
  eggs: EggId[]
  pieces: PieceId[]
  visited: ZoneId[]
  letterSeen: boolean
  /** Romantic gestures (hand, hug, dance, kiss) switched off by this player. */
  romanceOff: boolean
}

export type PlayerPatch = Partial<Omit<PlayerDoc, 'uid' | 'role'>>

export interface ScoreDoc {
  uid: string
  gameId: GameId
  bestScore: number
  lastScore: number
  totalPlays: number
}

export interface Postcard {
  id: string
  authorUid: string
  kind: 'postcard' | 'phrase' | 'echo'
  backgroundId: BackgroundId
  text: string
  stickerIds: StickerId[]
  reactions: Record<string, Reaction>
  createdAt: number | null // ms; null while the server timestamp is pending
  updatedAt: number | null
  pending: boolean // true until the server has it
}

export interface PostcardInput {
  kind: Postcard['kind']
  backgroundId: BackgroundId
  text: string
  stickerIds: StickerId[]
}

export interface LanguageChallenge {
  id: string
  authorUid: string
  targetUid: string
  prompt: string
  options: string[]
  correctIndex: number
  status: 'open' | 'answered' | 'skipped'
  answerIndex: number
  createdAt: number | null
}

export interface ChallengeInput {
  prompt: string
  options: string[]
  correctIndex: number
}

export interface FriendlyChallenge {
  id: string
  creatorUid: string
  targetUid: string
  gameId: GameId
  scoreToBeat: number
  status: 'open' | 'completed' | 'dismissed'
  createdAt: number | null
}

export interface SharedWorld {
  petArtifacts: Record<string, string>
}

/** An invitation to share a little moment. Nothing happens unless the other person says yes. */
export interface Moment {
  id: string
  fromUid: string
  toUid: string
  type: MomentType
  scene: SceneId
  line: string
  status: 'pending' | 'accepted' | 'declined'
  variant: string
  reply: string
  /** Each person decides for themselves whether to keep it in the album. */
  saved: Record<string, boolean>
  createdAt: number | null
  updatedAt: number | null
}

export interface MomentInput {
  type: MomentType
  scene: SceneId
  line: string
}

export interface MomentAnswer {
  status: 'accepted' | 'declined'
  variant: string
  reply: string
}

/** A short reply pinned beneath a postcard. */
export interface Reply {
  id: string
  postId: string
  authorUid: string
  text: string
  createdAt: number | null
  pending: boolean
}

/** A two-player story: people take turns adding one line. */
export interface Story {
  id: string
  creatorUid: string
  mode: StoryMode
  lines: { uid: string; text: string }[]
  status: 'open' | 'finished'
  createdAt: number | null
  updatedAt: number | null
}

/** The imaginary café both people design together. Just for fun. */
export interface CafeBoard {
  name: string
  tagline: string
  color: CafeColor
  dishes: string[]
  updatedBy: string | null
  updatedAt: number | null
}

/** A photo with a few sentences. Visible only to the two players. */
export interface PhotoStory {
  id: string
  authorUid: string
  data: string // JPEG data URL, resized and re-encoded on the device (no location data)
  caption: string
  createdAt: number | null
  pending: boolean
}

/**
 * Live walking together. Opt-in and reciprocal: you can only see the other
 * person while you are sharing too (enforced in firestore.rules).
 */
export interface Presence {
  share: boolean
  here: boolean
  x: number
  y: number
  dir: number
  emote: string
  emoteAt: number
  updatedAt: number | null
}

export interface AuthUser {
  uid: string
  email: string | null
}

export interface ScoreResult {
  bestScore: number
  totalPlays: number
  isNewBest: boolean
}

export type SyncState = { kind: 'demo' } | { kind: 'online'; lastSynced: number | null } | { kind: 'offline'; lastSynced: number | null }

/** One person's answer to one day's question. It keeps the question's own words, so old days still read well. */
export interface DailyAnswer {
  uid: string
  day: string // YYYY-MM-DD, a game day (see utils/couple.ts)
  kind: AskKind
  question: string
  answer: string
  guess: string // what they think the other person picked; '' unless kind is 'guess'
  correct: boolean // quiz only
  photo: boolean // shared a photo of the day too
}

/** The dates that matter to the two of them. They live only in the private database. */
export interface CoupleDates {
  since: string // YYYY-MM-DD or ''
  dates: { name: string; date: string }[]
}

export type MessageKind = 'text' | 'photo' | 'gif' | 'sticker' | 'voice' | 'video'
export interface MessageInput {
  kind: MessageKind
  text: string
  /** A sticker id or a GIPHY address. */
  ref: string
  w: number
  h: number
  secs: number
  replyTo: string
}
export interface ChatMessage extends MessageInput {
  id: string
  uid: string
  mime: string
  size: number
  /** How many media/{id}_n pieces the file was split into. */
  parts: number
  reactions: Record<string, string>
  createdAt: number | null
  pending: boolean
}
/** Read, active and typing times of one person, in ms (0 = never). */
export interface ChatState {
  readAt: number
  activeAt: number
  typingAt: number
}
export interface PushSub {
  endpoint: string
  p256dh: string
  auth: string
}
export interface SimbaTurn {
  who: 'me' | 'simba'
  text: string
}
