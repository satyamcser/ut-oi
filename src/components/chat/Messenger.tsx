// The private chat between the two of them: text, photos, voice notes, videos,
// GIFs, stickers, replies and reactions.
import { memo, useEffect, useRef, useState } from 'react'
import { CHAT_STICKERS, EMOJIS, QUICK_REACTIONS } from '../../content/stickers'
import { friendlyError } from '../../data/backend'
import { useChat } from '../../hooks/useChat'
import { useSettings } from '../../hooks/useSettings'
import { nameOf, useWorld } from '../../hooks/useWorld'
import type { ChatMessage, MessageInput, MessageKind } from '../../models/types'
import { isBigEmoji, KIND_LABEL, needsTime, snippet, splitLinks } from '../../utils/chatText'
import { audioSecs, clockOf, gifBlob, mb, MEDIA_MAX, openVideo, photoBlob, shrinkVideo, VIDEO_SECS, VOICE_SECS, voiceType } from '../../utils/media'
import { downloadDataUrl } from '../Extras'
import { AvatarPreview, timeAgo } from '../ui'
import { GifTray } from './GifTray'
import { MediaView } from './MediaView'
import { Sticker } from './Sticker'
import '../../styles/chat.css'

const SPACE = 700_000_000 // same as CHAT_SPACE in firebaseBackend
const ACTIVE = 75_000
const TYPING = 6_000

type Draft = { kind: 'photo' | 'gif' | 'video' | 'voice'; file: File; url: string; video?: HTMLVideoElement }
type Tray = 'emoji' | 'sticker' | 'gif'

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
const dayOf = (at: number) => {
  const d = new Date(at)
  return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

// ------------------------------------------------------------------ one message

const Bubble = memo(function Bubble({
  m,
  mine,
  quote,
  picked,
  onPick,
  onReact,
  onReply,
  onDelete,
  onZoom,
}: {
  m: ChatMessage
  mine: boolean
  quote: string | null
  picked: boolean
  onPick: (id: string | null) => void
  onReact: (m: ChatMessage, emoji: string) => void
  onReply: (m: ChatMessage) => void
  onDelete: (m: ChatMessage) => void
  onZoom: (url: string, name: string) => void
}) {
  const big = m.kind === 'text' && isBigEmoji(m.text)
  const bare = big || m.kind === 'sticker' || ((m.kind === 'photo' || m.kind === 'gif') && !m.text)
  const reactions = Object.values(m.reactions)
  return (
    <div className={`msg ${mine ? 'msg-mine' : ''} ${m.pending ? 'msg-pending' : ''}`}>
      {/* A div, not a button: it can hold links, players and pictures. The ⋯ button does the same for keyboards. */}
      <div className={`bubble ${bare ? 'bubble-bare' : ''}`} onClick={() => onPick(picked ? null : m.id)}>
        {quote && <span className="msg-quote">{quote}</span>}
        {m.kind === 'sticker' && <Sticker id={m.ref} />}
        {m.kind !== 'sticker' && m.kind !== 'text' && <MediaView m={m} onZoom={onZoom} />}
        {m.text && (
          <span className={big ? 'msg-big' : 'msg-text'}>
            {splitLinks(m.text).map((part, i) =>
              i % 2 ? (
                <a key={i} href={part} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                  {part}
                </a>
              ) : (
                part
              ),
            )}
          </span>
        )}
        {reactions.length > 0 && <span className="msg-reacts">{reactions.join('')}</span>}
      </div>
      <button className="msg-more" onClick={() => onPick(picked ? null : m.id)} aria-expanded={picked} aria-label="React, reply or delete">
        ⋯
      </button>
      {picked && (
        <div className="msg-actions">
          {QUICK_REACTIONS.map((e) => (
            <button key={e} className="msg-react" onClick={() => onReact(m, e)} aria-label={`React ${e}`}>
              {e}
            </button>
          ))}
          <button className="btn btn-small" onClick={() => onReply(m)}>
            Reply
          </button>
          {m.kind === 'text' && (
            <button className="btn btn-small" onClick={() => void navigator.clipboard?.writeText(m.text).then(() => onPick(null))}>
              Copy
            </button>
          )}
          {mine && (
            <button className="btn btn-small btn-ghost" onClick={() => onDelete(m)}>
              Delete
            </button>
          )}
          {m.createdAt && <span className="fine">{timeOf(m.createdAt)}</span>}
        </div>
      )}
    </div>
  )
})

// ------------------------------------------------------------------ voice notes

function useRecorder(onDone: (file: File, secs: number) => void, onError: (message: string) => void) {
  const [secs, setSecs] = useState<number | null>(null)
  const live = useRef<{ rec: MediaRecorder; keep: boolean; from: number } | null>(null)
  const stop = (keep: boolean) => {
    if (!live.current) return
    live.current.keep = keep
    if (live.current.rec.state !== 'inactive') live.current.rec.stop()
  }
  useEffect(() => () => stop(false), [])
  const start = async () => {
    const type = voiceType()
    if (!type || !navigator.mediaDevices) return onError('This browser can’t record sound.')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return onError('The microphone is blocked. Allow it for this page in your browser settings, then try again.')
    }
    const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 })
    const pieces: Blob[] = []
    const me = { rec, keep: false, from: Date.now() }
    live.current = me
    setSecs(0)
    const timer = setInterval(() => {
      const n = (Date.now() - me.from) / 1000
      setSecs(n)
      if (n >= VOICE_SECS) stop(true)
    }, 250)
    rec.ondataavailable = (e) => e.data.size && pieces.push(e.data)
    rec.onstop = () => {
      clearInterval(timer)
      stream.getTracks().forEach((t) => t.stop())
      live.current = null
      setSecs(null)
      const mime = type.split(';')[0]
      if (me.keep && pieces.length) onDone(new File(pieces, 'voice', { type: mime }), Math.max(1, Math.round((Date.now() - me.from) / 1000)))
    }
    rec.start(1000)
  }
  return { secs, start, stop }
}

// ------------------------------------------------------------------ space

function SpaceInfo({ messages, uid, onDelete }: { messages: ChatMessage[]; uid: string; onDelete: (m: ChatMessage) => void }) {
  const { backend } = useWorld()
  const [used, setUsed] = useState<number | null>(null)
  useEffect(() => {
    let on = true
    backend.mediaUsed().then(
      (n) => on && setUsed(n),
      () => undefined,
    )
    return () => void (on = false)
  }, [backend, messages.length])
  const files = messages.filter((m) => m.uid === uid && m.size > 0).sort((a, b) => b.size - a.size)
  return (
    <div className="chat-info">
      <p>
        <strong>Space for photos, voice and videos</strong>
      </p>
      <meter min={0} max={SPACE} high={SPACE * 0.85} value={used ?? 0} />
      <p className="fine">{used === null ? 'Counting…' : `${mb(used)} of ${mb(SPACE)} used. Deleting an old video frees the most.`}</p>
      {files.slice(0, 20).map((m) => (
        <div key={m.id} className="lw-row">
          <span>
            {KIND_LABEL[m.kind as Exclude<MessageKind, 'text'>]} · {mb(m.size)} · {timeAgo(m.createdAt)}
          </span>
          <button className="btn btn-small btn-ghost" onClick={() => onDelete(m)}>
            Delete
          </button>
        </div>
      ))}
      <p className="fine">Your own files from the part of the chat that is loaded, biggest first. Only the two of you can open this chat. It shows “typing”, “active” and “seen” while it is open.</p>
    </div>
  )
}

// ------------------------------------------------------------------ the chat

export function Messenger({ onClose }: { onClose: () => void }) {
  const { backend, user, role, partner, partnerUid } = useWorld()
  const { toast, play } = useSettings()
  const { messages, theirs, off, unread, more, older, setOpen } = useChat()
  const uid = user?.uid ?? ''
  const partnerRole = role === 'ut' ? 'satyam' : 'ut'
  const partnerName = partner?.displayName ?? nameOf(partnerRole)

  const [text, setText] = useState('')
  const [tray, setTray] = useState<Tray | null>(null)
  const [info, setInfo] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [reply, setReply] = useState<ChatMessage | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [job, setJob] = useState<string | null>(null)
  const [zoom, setZoom] = useState<{ url: string; name: string } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const box = useRef<HTMLTextAreaElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typed = useRef(0)

  // ---- opening, closing, and fitting above the phone keyboard
  const back = useRef(() => undefined as void)
  back.current = () => (zoom ? setZoom(null) : onClose())
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    setOpen(true)
    if (window.matchMedia('(hover: hover)').matches) box.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && back.current()
    window.addEventListener('keydown', onKey)
    const vv = window.visualViewport
    const fit = () => {
      if (!wrap.current || !vv) return
      wrap.current.style.top = `${vv.offsetTop}px`
      wrap.current.style.height = `${vv.height}px`
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    return () => {
      setOpen(false)
      window.removeEventListener('keydown', onKey)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      prev?.focus?.()
    }
  }, [setOpen])

  // ---- seen / active / typing
  useEffect(() => {
    if (!uid || off) return
    const touch = (what: 'active' | 'away') => backend.touchChat(uid, what).catch(() => undefined)
    const here = () => touch(document.visibilityState === 'visible' ? 'active' : 'away')
    const gone = () => touch('away')
    here()
    const beat = setInterval(() => document.visibilityState === 'visible' && here(), 60_000)
    const tick = setInterval(() => setNow(Date.now()), 2000)
    document.addEventListener('visibilitychange', here)
    window.addEventListener('pagehide', gone)
    return () => {
      clearInterval(beat)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', here)
      window.removeEventListener('pagehide', gone)
      gone()
    }
  }, [backend, uid, off])
  useEffect(() => {
    if (!uid || !unread) return
    const read = () => document.visibilityState === 'visible' && void backend.touchChat(uid, 'read').catch(() => undefined)
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [backend, uid, unread])
  // object addresses of a chosen file are given back when it is sent or dropped
  useEffect(() => () => void (draft && setTimeout(() => URL.revokeObjectURL(draft.url), 60_000)), [draft])

  const typingNow = now - theirs.typingAt < TYPING
  const activeNow = now - theirs.activeAt < ACTIVE
  const status = typingNow ? 'typing…' : activeNow ? 'here now' : theirs.readAt ? `here ${timeAgo(theirs.readAt)}` : ''

  // ---- sending
  const post = async (input: Partial<MessageInput> & { kind: MessageKind }, media?: Blob) => {
    const replyTo = reply?.id ?? ''
    setReply(null)
    setPicked(null)
    if (list.current) list.current.scrollTop = 0
    try {
      await backend.sendMessage(uid, { text: '', ref: '', w: 0, h: 0, secs: 0, replyTo, ...input }, media, activeNow)
      return true
    } catch (e) {
      toast(`Not sent: ${friendlyError(e)}`, 'error')
      return false
    }
  }
  const sendText = async (words = text.trim()) => {
    if (!words) return
    setText('')
    typed.current = 0
    if (!(await post({ kind: 'text', text: words }))) setText((t) => t || words)
  }
  const sendDraft = async () => {
    if (!draft || job) return
    const d = draft
    const caption = text.trim().slice(0, 2000)
    try {
      let ready: { blob: Blob; w?: number; h?: number; secs?: number }
      setJob('Getting it ready…')
      // The video must start in this very tap, so nothing is awaited before it.
      if (d.kind === 'video') ready = await shrinkVideo(d.video!, d.file, (p) => setJob(`Making the video smaller… ${Math.round(p * 100)}%`))
      else if (d.kind === 'photo') ready = await photoBlob(d.file)
      else if (d.kind === 'gif') ready = await gifBlob(d.file)
      else ready = { blob: d.file, secs: await audioSecs(d.file) }
      setJob('Sending…')
      if (await post({ kind: d.kind, text: caption, w: ready.w ?? 0, h: ready.h ?? 0, secs: ready.secs ?? 0 }, ready.blob)) {
        setDraft(null)
        setText('')
      }
    } catch (e) {
      toast(friendlyError(e), 'error')
    } finally {
      setJob(null)
    }
  }
  const recorder = useRecorder(
    (file, secs) => {
      setJob('Sending…')
      void post({ kind: 'voice', secs }, file).finally(() => setJob(null))
    },
    (m) => toast(m, 'error'),
  )
  const choose = async (file: File | undefined) => {
    if (!file) return
    setTray(null)
    const url = URL.createObjectURL(file)
    try {
      if (file.type === 'image/gif') setDraft({ kind: 'gif', file, url })
      else if (file.type.startsWith('image/')) setDraft({ kind: 'photo', file, url })
      else if (file.type.startsWith('audio/')) {
        if (file.size > MEDIA_MAX) throw new Error('That sound is too big. Please pick one under 5 MB.')
        setDraft({ kind: 'voice', file, url })
      } else if (file.type.startsWith('video/')) setDraft({ kind: 'video', file, url, video: await openVideo(file) })
      else throw new Error('Photos, videos, sounds and GIFs can be sent here.')
    } catch (e) {
      URL.revokeObjectURL(url)
      toast(friendlyError(e), 'error')
    }
  }
  const write = (t: string) => {
    setText(t)
    if (t.trim() && Date.now() - typed.current > 3000) {
      typed.current = Date.now()
      backend.touchChat(uid, 'typing').catch(() => undefined)
    }
  }
  const addEmoji = (e: string) => {
    const at = box.current?.selectionStart ?? text.length
    write((text.slice(0, at) + e + text.slice(box.current?.selectionEnd ?? at)).slice(0, 2000))
    requestAnimationFrame(() => box.current?.setSelectionRange(at + e.length, at + e.length))
  }

  // ---- things you can do with a message (kept stable so old bubbles don't redraw while typing)
  const act = useRef({ react: (_m: ChatMessage, _e: string) => {}, reply: (_m: ChatMessage) => {}, remove: (_m: ChatMessage) => {} })
  act.current = {
    react: (m, e) => {
      setPicked(null)
      backend.reactMessage(uid, m.id, m.reactions[uid] === e ? null : e).catch((err) => toast(friendlyError(err), 'error'))
    },
    reply: (m) => {
      setPicked(null)
      setReply(m)
      box.current?.focus()
    },
    remove: (m) => {
      if (!window.confirm('Delete this message for both of you?')) return
      setPicked(null)
      backend.deleteMessage(m).catch((err) => toast(friendlyError(err), 'error'))
    },
  }
  const fixed = useRef({
    react: (m: ChatMessage, e: string) => act.current.react(m, e),
    reply: (m: ChatMessage) => act.current.reply(m),
    remove: (m: ChatMessage) => act.current.remove(m),
    zoom: (url: string, name: string) => setZoom({ url, name }),
  }).current

  if (!user || !role) return null
  const all = messages ?? []
  const lastMine = all.findLast((m) => m.uid === uid)
  const quoteFor = (m: ChatMessage) => {
    if (!m.replyTo) return null
    const q = all.find((x) => x.id === m.replyTo)
    return q ? `${q.uid === uid ? 'You' : partnerName}: ${snippet(q)}` : 'An earlier message'
  }

  return (
    <div ref={wrap} className="chat-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="chat" role="dialog" aria-modal="true" aria-label={`Chat with ${partnerName}`}>
        <header className="chat-head">
          {partner && (
            <span className="chat-face">
              <AvatarPreview cfg={partner.avatar} role={partnerRole} scale={2.5} />
            </span>
          )}
          <span className="chat-who">
            <strong>{partnerName}</strong>
            <span className="fine" role="status">
              {status}
            </span>
          </span>
          <button className="icon-btn" onClick={() => setInfo(!info)} aria-pressed={info} aria-label="Space and privacy">
            ⓘ
          </button>
          <button className="icon-btn" onClick={onClose} aria-label="Close the chat">
            ✕
          </button>
        </header>
        {info && <SpaceInfo messages={all} uid={uid} onDelete={fixed.remove} />}

        <div ref={list} className="chat-list" onScroll={(e) => more && e.currentTarget.scrollHeight + e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60 && older()}>
          <div className="chat-inner" role="log" aria-live="polite">
            {off ? (
              <p className="lw-note">The chat isn’t switched on yet. The database needs its new rules first.</p>
            ) : messages === null ? (
              <p className="fine chat-pad">Opening the chat…</p>
            ) : (
              all.length === 0 && <p className="empty">Nothing here yet. Say hi to {partnerName}!</p>
            )}
            {more && (
              <button className="btn btn-small btn-ghost chat-older" onClick={older}>
                Earlier messages
              </button>
            )}
            {all.map((m, i) => {
              const at = m.createdAt ?? now
              return (
                <div key={m.id}>
                  {needsTime(all[i - 1]?.createdAt, at) && (
                    <p className="chat-time">
                      {dayOf(at)}, {timeOf(at)}
                    </p>
                  )}
                  <Bubble m={m} mine={m.uid === uid} quote={quoteFor(m)} picked={picked === m.id} onPick={setPicked} onReact={fixed.react} onReply={fixed.reply} onDelete={fixed.remove} onZoom={fixed.zoom} />
                  {m === lastMine && <p className="msg-state">{m.pending ? 'Sending…' : theirs.readAt >= at ? 'Seen' : 'Sent'}</p>}
                </div>
              )
            })}
            {typingNow && <p className="chat-typing">{partnerName} is typing…</p>}
          </div>
        </div>

        {!off && partnerUid && (
          <footer className="chat-foot">
            {job && (
              <p className="chat-job" role="status">
                {job}
              </p>
            )}
            {reply && (
              <div className="chat-reply">
                <span>
                  Replying to {reply.uid === uid ? 'yourself' : partnerName}: {snippet(reply)}
                </span>
                <button className="icon-btn" onClick={() => setReply(null)} aria-label="Don’t reply to it">
                  ✕
                </button>
              </div>
            )}
            {draft && (
              <div className="chat-draft">
                {draft.kind === 'video' ? <video src={draft.url} muted playsInline controls /> : draft.kind === 'voice' ? <audio src={draft.url} controls /> : <img src={draft.url} alt="What you are about to send" />}
                {draft.kind === 'video' && draft.video!.duration > VIDEO_SECS + 0.5 && <p className="fine">Only the first {VIDEO_SECS} seconds will be sent.</p>}
                <div className="row">
                  <button className="btn btn-primary btn-small" disabled={job !== null} onClick={() => void sendDraft()}>
                    Send it
                  </button>
                  <button className="btn btn-ghost btn-small" disabled={job !== null} onClick={() => setDraft(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {recorder.secs !== null ? (
              <div className="chat-bar chat-rec">
                <span role="status">
                  <span className="rec-dot" aria-hidden="true" /> {clockOf(recorder.secs)}
                </span>
                <button className="btn btn-ghost btn-small" onClick={() => recorder.stop(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary btn-small" onClick={() => recorder.stop(true)}>
                  Send voice
                </button>
              </div>
            ) : (
              <div className="chat-bar">
                <label className="chat-tool" title="Photo, video, sound or GIF">
                  ＋
                  <input
                    type="file"
                    className="sr-only"
                    accept="image/*,video/*,audio/*"
                    aria-label="Send a photo, video, sound or GIF"
                    disabled={job !== null}
                    onChange={(e) => {
                      void choose(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </label>
                <button className="chat-tool" disabled={job !== null} onClick={() => void recorder.start()} aria-label="Record a voice message">
                  🎤
                </button>
                <textarea
                  ref={box}
                  rows={1}
                  value={text}
                  maxLength={2000}
                  placeholder={draft ? 'Add a few words…' : 'Message'}
                  aria-label="Message"
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    // On a phone, Enter makes a new line and the button sends.
                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || !window.matchMedia('(hover: hover)').matches) return
                    e.preventDefault()
                    void (draft ? sendDraft() : sendText())
                  }}
                />
                <button className="chat-tool" onClick={() => setTray(tray ? null : 'emoji')} aria-expanded={tray !== null} aria-label="Emoji, stickers and GIFs">
                  😊
                </button>
                {text.trim() || draft ? (
                  <button className="chat-tool chat-send" disabled={job !== null} onClick={() => void (draft ? sendDraft() : sendText())} aria-label="Send">
                    ➤
                  </button>
                ) : (
                  <button className="chat-tool" onClick={() => void sendText('💛')} aria-label="Send a yellow heart">
                    💛
                  </button>
                )}
              </div>
            )}
            {tray && (
              <div className="chat-tray">
                <div className="tabs" role="tablist" aria-label="Emoji, stickers and GIFs">
                  {(
                    [
                      ['emoji', 'Emoji'],
                      ['sticker', 'Stickers'],
                      ['gif', 'GIFs'],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={tray === k} className={`tab ${tray === k ? 'on' : ''}`} onClick={() => setTray(k)}>
                      {l}
                    </button>
                  ))}
                </div>
                {tray === 'emoji' && (
                  <div className="emoji-grid">
                    {EMOJIS.map((e) => (
                      <button key={e} onClick={() => addEmoji(e)} aria-label={e}>
                        {e}
                      </button>
                    ))}
                  </div>
                )}
                {tray === 'sticker' && (
                  <div className="stk-grid">
                    {CHAT_STICKERS.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => {
                          play('tap')
                          void post({ kind: 'sticker', ref: s.id })
                        }}
                      >
                        <Sticker id={s.id} />
                      </button>
                    ))}
                  </div>
                )}
                {tray === 'gif' && (
                  <GifTray
                    onPick={(g) => {
                      setTray(null)
                      void post({ kind: 'gif', ref: g.url.length > 500 ? g.url.split('?')[0] : g.url, w: g.w, h: g.h })
                    }}
                  />
                )}
              </div>
            )}
          </footer>
        )}
        {zoom && (
          <div className="chat-zoom" role="dialog" aria-label="Picture" onClick={() => setZoom(null)}>
            <img src={zoom.url} alt="" />
            <div className="row">
              {zoom.url.startsWith('blob:') && (
                <button className="btn btn-small" onClick={(e) => (e.stopPropagation(), downloadDataUrl(zoom.url, zoom.name))}>
                  Save
                </button>
              )}
              <button className="btn btn-small" onClick={() => setZoom(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
