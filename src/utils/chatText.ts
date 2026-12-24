// Small text helpers for the chat. Pure (unit-tested).
import type { MessageKind } from '../models/types'

/** Up to six emoji and nothing else: shown big. */
export const isBigEmoji = (text: string) => /^(?:\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F\u200D]*\s*){1,6}$/u.test(text)

/** Splits text into plain parts and web addresses (odd positions). */
export const splitLinks = (text: string) => text.split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,!?;:)\]])/)

export const KIND_LABEL: Record<Exclude<MessageKind, 'text'>, string> = {
  photo: '📷 Photo',
  gif: 'GIF',
  sticker: 'Sticker',
  voice: '🎤 Voice message',
  video: '🎬 Video',
}
export const snippet = (m: { kind: MessageKind; text: string }) => (m.kind === 'text' ? m.text.slice(0, 80) : KIND_LABEL[m.kind])

/** A small heading goes above a message when the day changes or after a quiet hour. */
export const needsTime = (prev: number | null | undefined, at: number) => !prev || at - prev > 3_600_000 || new Date(prev).toDateString() !== new Date(at).toDateString()
