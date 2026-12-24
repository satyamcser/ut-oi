// What the other person did, as short lines for notifications. Pure (unit-tested).
// The lines never quote what was written: they can appear on a locked screen.
import { isExpired } from '../content/moments'
import { gameDay } from './couple'
import type { CafeBoard, ChatMessage, DailyAnswer, FriendlyChallenge, LanguageChallenge, Moment, Postcard, Reply, ScoreDoc, Story } from '../models/types'

export interface NewsItem {
  id: string
  text: string
}

export interface NewsSource {
  postcards: Postcard[]
  replies: Reply[]
  moments: Moment[]
  langs: LanguageChallenge[]
  friendly: FriendlyChallenge[]
  stories: Story[]
  scores: ScoreDoc[]
  cafe: CafeBoard | null
  daily: DailyAnswer[]
  /** Chat messages I haven't seen yet. */
  unseen: ChatMessage[]
}

export function partnerNews(w: NewsSource, uid: string, who: string): NewsItem[] {
  const out: NewsItem[] = []
  const add = (id: string, text: string) => out.push({ id, text: `${who} ${text}` })
  for (const p of w.postcards) {
    if (p.authorUid !== uid) add(`post:${p.id}`, p.text.startsWith('🏮') ? 'released a lantern' : p.kind === 'phrase' ? 'shared a phrase' : p.kind === 'echo' ? 'called out to you' : 'left a postcard')
    else for (const [by, r] of Object.entries(p.reactions)) if (by !== uid) add(`react:${p.id}:${r}`, 'reacted to your postcard')
  }
  for (const r of w.replies) if (r.authorUid !== uid) add(`reply:${r.id}`, 'wrote a reply')
  for (const m of w.moments) {
    if (m.toUid === uid && m.status === 'pending' && !isExpired(m.createdAt)) add(`moment:${m.id}`, 'invited you to a little moment')
    if (m.fromUid === uid && m.status !== 'pending') add(`answer:${m.id}`, 'answered your invitation')
  }
  for (const c of w.langs) {
    if (c.targetUid === uid && c.status === 'open') add(`lang:${c.id}`, 'has a language question for you')
    if (c.authorUid === uid && c.status === 'answered') add(`langdone:${c.id}`, 'answered your language question')
  }
  for (const c of w.friendly) {
    if (c.targetUid === uid && c.status === 'open') add(`duel:${c.id}`, 'challenged you to a game')
    if (c.creatorUid === uid && c.status === 'completed') add(`dueldone:${c.id}`, 'finished your challenge')
  }
  for (const s of w.stories) s.lines.forEach((l, i) => l.uid !== uid && add(`story:${s.id}:${i}`, 'added a line to a story'))
  for (const s of w.scores) if (s.uid !== uid) add(`score:${s.gameId}:${s.bestScore}`, 'has a new best score')
  if (w.cafe?.updatedBy && w.cafe.updatedBy !== uid) add(`cafe:${w.cafe.updatedAt}`, 'changed something at your café')
  // only today's, so years of answers never crowd out the rest
  const theirs = w.daily.find((a) => a.uid !== uid && a.day === gameDay())
  if (theirs) add(`daily:${theirs.day}`, 'answered today’s question')
  if (theirs?.photo) add(`dayphoto:${theirs.day}`, 'added a photo of the day')
  for (const m of w.unseen) add(`msg:${m.id}`, 'sent you a message')
  return out
}

/** One line for whatever is new, or null when nothing is. */
export function newsLine(items: NewsItem[], known: ReadonlySet<string>, who: string): string | null {
  const texts = [...new Set(items.filter((i) => !known.has(i.id)).map((i) => i.text))]
  if (!texts.length) return null
  return texts.length <= 2 ? `${texts.join('. ')}.` : `${who} left you ${texts.length} kinds of news. Come and see.`
}
