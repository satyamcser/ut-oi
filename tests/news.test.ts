import { describe, expect, it } from 'vitest'
import { newsLine, partnerNews, type NewsSource } from '../src/utils/news'

const empty: NewsSource = { postcards: [], replies: [], moments: [], langs: [], friendly: [], stories: [], scores: [], cafe: null, daily: [], unseen: [] }
const now = Date.now()
const card = (id: string, authorUid: string, text = 'secret words', reactions = {}) =>
  ({ id, authorUid, kind: 'postcard', backgroundId: 'cafe', text, stickerIds: [], reactions, createdAt: now, updatedAt: now, pending: false }) as unknown as NewsSource['postcards'][number]
const texts = (w: Partial<NewsSource>) => partnerNews({ ...empty, ...w }, 'me', 'Satyam').map((n) => n.text)

describe('notifications', () => {
  it('announce what the other person did, never your own things', () => {
    expect(texts({ postcards: [card('1', 'them'), card('2', 'me')] })).toEqual(['Satyam left a postcard'])
    expect(texts({ postcards: [card('1', 'them', '🏮 a wish')] })).toEqual(['Satyam released a lantern'])
    expect(texts({ postcards: [card('1', 'me', 'x', { them: '💛', me: '😂' })] })).toEqual(['Satyam reacted to your postcard'])
    expect(texts({ replies: [{ id: 'r', postId: '1', authorUid: 'them', text: 'x', createdAt: now, pending: false }] })).toEqual(['Satyam wrote a reply'])
    const moment = { id: 'm', fromUid: 'them', toUid: 'me', status: 'pending', createdAt: now, updatedAt: now } as unknown as NewsSource['moments'][number]
    expect(texts({ moments: [moment] })).toEqual(['Satyam invited you to a little moment'])
    expect(texts({ moments: [{ ...moment, status: 'accepted' }] })).toEqual([])
    expect(texts({ moments: [{ ...moment, fromUid: 'me', toUid: 'them', status: 'accepted' }] })).toEqual(['Satyam answered your invitation'])
    const story = { id: 's', creatorUid: 'me', mode: 'x', lines: [{ uid: 'me', text: 'a' }, { uid: 'them', text: 'b' }], status: 'open', createdAt: now, updatedAt: now } as unknown as NewsSource['stories'][number]
    expect(texts({ stories: [story] })).toEqual(['Satyam added a line to a story'])
    expect(texts({ scores: [{ uid: 'me', gameId: 'matcha', bestScore: 9, lastScore: 9, totalPlays: 1 }, { uid: 'them', gameId: 'matcha', bestScore: 50, lastScore: 50, totalPlays: 1 }] })).toEqual(['Satyam has a new best score'])
  })

  it('never put private words on a locked screen', () => {
    expect(texts({ postcards: [card('1', 'them'), card('2', 'them', '🏮 secret words')] }).join()).not.toContain('secret')
  })

  it('say each thing once, and keep a pile of news short', () => {
    const items = partnerNews({ ...empty, postcards: [card('1', 'them'), card('2', 'them')] }, 'me', 'Satyam')
    expect(newsLine(items, new Set(), 'Satyam')).toBe('Satyam left a postcard.')
    expect(newsLine(items, new Set(['post:1', 'post:2']), 'Satyam')).toBeNull()
    expect(newsLine(['a', 'b', 'c'].map((t) => ({ id: t, text: t })), new Set(), 'Satyam')).toBe('Satyam left you 3 kinds of news. Come and see.')
  })
})
