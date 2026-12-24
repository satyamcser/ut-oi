// The private chat, kept live for the whole game so the unread bubble is always right.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ChatMessage, ChatState } from '../models/types'
import { useWorld } from './useWorld'

const PAGE = 40
const NEVER: ChatState = { readAt: 0, activeAt: 0, typingAt: 0 }

interface ChatValue {
  /** Oldest first; null while loading. */
  messages: ChatMessage[] | null
  mine: ChatState
  theirs: ChatState
  /** The database doesn't know the chat yet (older rules). */
  off: boolean
  unread: number
  /** There are earlier messages to load. */
  more: boolean
  /** Load an earlier page. */
  older: () => void
  open: boolean
  setOpen: (open: boolean) => void
}
const Ctx = createContext<ChatValue | null>(null)

export function ChatProvider({ children }: { children: ReactNode }) {
  const { backend, user, partnerUid } = useWorld()
  const uid = user?.uid
  const [count, setCount] = useState(PAGE)
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const [off, setOff] = useState(false)
  const [mine, setMine] = useState<ChatState | null>(null)
  const [theirs, setTheirs] = useState<ChatState>(NEVER)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!uid) return
    return backend.watchMessages(
      count,
      (l) => {
        setMessages(l)
        setOff(false)
      },
      () => setOff(true),
    )
  }, [backend, uid, count])
  useEffect(() => (uid ? backend.watchChatState(uid, setMine) : undefined), [backend, uid])
  useEffect(() => (partnerUid ? backend.watchChatState(partnerUid, setTheirs) : undefined), [backend, partnerUid])

  const loaded = messages?.length ?? 0
  const more = loaded >= count
  const older = useCallback(() => {
    if (more) setCount(count + PAGE)
  }, [more, count])
  const unread = mine ? (messages ?? []).filter((m) => m.uid !== uid && (m.createdAt ?? 0) > mine.readAt).length : 0

  const value = useMemo(() => ({ messages, mine: mine ?? NEVER, theirs, off, unread, more, older, open, setOpen }), [messages, mine, theirs, off, unread, more, older, open])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useChat(): ChatValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useChat outside provider')
  return v
}
