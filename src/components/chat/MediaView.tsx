import { useEffect, useRef, useState } from 'react'
import { useWorld } from '../../hooks/useWorld'
import type { ChatMessage } from '../../models/types'
import { clockOf, mb } from '../../utils/media'

// Opened files stay in memory for this visit, so scrolling never downloads them twice.
const opened = new Map<string, Promise<string>>()

function useMedia(m: ChatMessage, auto: boolean) {
  const { backend } = useWorld()
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  const open = () => {
    setState('loading')
    let p = opened.get(m.id)
    if (!p) {
      p = backend.loadMedia(m).then((b) => URL.createObjectURL(b))
      opened.set(m.id, p)
      p.catch(() => opened.delete(m.id))
    }
    p.then(
      (u) => alive.current && setUrl(u),
      () => alive.current && setState('failed'),
    )
  }
  useEffect(() => {
    if (auto || opened.has(m.id)) open()
  }, [m.id])
  return { url, state, open }
}

const nameFor = (m: ChatMessage) => `ut-oi-${new Date(m.createdAt ?? Date.now()).toISOString().slice(0, 10)}.${(m.mime.split('/')[1] ?? 'bin').split(';')[0].replace('jpeg', 'jpg')}`

export function MediaView({ m, onZoom }: { m: ChatMessage; onZoom: (url: string, name: string) => void }) {
  const stored = m.parts > 0
  const picture = m.kind === 'photo' || m.kind === 'gif'
  const { url, state, open } = useMedia(m, stored && picture)
  const [cantPlay, setCantPlay] = useState(false)
  const [tapped, setTapped] = useState(false) // only a tap starts it, not reopening the chat
  const shape = m.w && m.h ? { aspectRatio: `${m.w} / ${m.h}`, width: `min(100%, ${Math.min(280, Math.round((m.w / m.h) * 320))}px)` } : undefined
  const src = stored ? url : m.ref

  if (state === 'failed')
    return (
      <button className="btn btn-small" onClick={open}>
        Couldn’t open it. Try again
      </button>
    )
  if (cantPlay && url)
    return (
      <a className="btn btn-small" href={url} download={nameFor(m)}>
        This phone can’t play it here. Save it instead
      </a>
    )
  if (picture)
    return src ? (
      <button className="chat-pic" style={shape} onClick={(e) => (e.stopPropagation(), onZoom(src, nameFor(m)))} aria-label={m.kind === 'gif' ? 'Open GIF' : 'Open photo'}>
        <img src={src} alt="" />
      </button>
    ) : (
      <span className="chat-pic chat-wait" style={shape} role="status" aria-label="Loading the picture" />
    )
  if (!url)
    return (
      <button className={m.kind === 'video' ? 'chat-pic chat-wait' : 'chat-play'} style={m.kind === 'video' ? shape : undefined} disabled={state === 'loading'} onClick={(e) => (e.stopPropagation(), setTapped(true), open())}>
        {state === 'loading' ? 'Loading…' : `▶ ${m.kind === 'video' ? 'Video' : 'Voice'} ${m.secs ? clockOf(m.secs) : ''}${m.kind === 'video' ? ` · ${mb(m.size)}` : ''}`}
      </button>
    )
  if (m.kind === 'video') return <video className="chat-pic" style={shape} src={url} controls playsInline autoPlay={tapped} onError={() => setCantPlay(true)} />
  return <audio className="chat-audio" src={url} controls autoPlay={tapped} onError={() => setCantPlay(true)} />
}
