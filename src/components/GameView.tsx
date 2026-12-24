import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type Phaser from 'phaser'
import { dailyFrom, dailyNews, todaysSurprise } from '../content/daily'
import { CAT_LINES, FIRST_CAFE, MISC, STALL, TITLE, ZONE_INTRO, type Line } from '../content/dialogue'
import { PIECE_IDS, type GameId, type PieceId, type ZoneId } from '../content/ids'
import type { Direction } from '../content/phrases'
import { friendlyError } from '../data/backend'
import { bus } from '../game/bus'
import { pawprintScore } from '../game/map/courtyardMaze'
import { ChatProvider, useChat } from '../hooks/useChat'
import { useGameDay } from '../hooks/useGameDay'
import { useNotifications } from '../hooks/useNotifications'
import { useSettings, type CameraView } from '../hooks/useSettings'
import { nameOf, useWorld } from '../hooks/useWorld'
import { dailyPoints, specialToday, streak } from '../utils/couple'
import { coffeePoints } from '../utils/games'
import { CHAPTERS, chapterFor, nextChapter, sharedMemories } from '../content/chapters'
import type { SceneId } from '../content/moments'
import type { Presence } from '../models/types'
import { AvatarEditor } from './AvatarEditor'
import { LanguageAcademy } from './games/LanguageAcademy'
import { MatchaMission } from './games/MatchaMission'
import { PresentationRescue } from './games/PresentationRescue'
import { SaveLine, useScoreSave } from './games/GameFrame'
import { downloadDataUrl, LANTERN_MARK, LanternSheet, polaroid, SimbaCorner } from './Extras'
import { districtAt } from '../game/map/hanoiMap'
import { EndingView, LetterView, NoticeBoard, QuestMap, SettingsPanel, ZonePanel } from './Panels'
import { Passport } from './Passport'
import { Messenger } from './chat/Messenger'
import { LittleWorld, useMomentNews } from './LittleWorld'
import { PostcardStudio } from './PostcardStudio'
import type { Extra } from './Together'
import { Sheet, Stamp, timeAgo } from './ui'

type Overlay =
  | { k: 'zone'; zone: ZoneId }
  | { k: 'game'; game: Exclude<GameId, 'language' | 'pawprints'> }
  | { k: 'academy' }
  | { k: 'studio'; tab: 'compose' | 'album' | 'moments' }
  | { k: 'world'; scene?: SceneId; extra?: Extra }
  | { k: 'chat' }
  | { k: 'passport' }
  | { k: 'settings' }
  | { k: 'map' }
  | { k: 'letter' }
  | { k: 'ending' }
  | { k: 'avatar' }
  | { k: 'notice' }
  | { k: 'paw' }
  | { k: 'lantern' }
  | { k: 'simba' }
  | null

type GameModule = typeof import('../game/createGame')
const CAMERAS: Record<CameraView, { name: string; next: CameraView; hint: string }> = {
  behind: { name: 'Behind you', next: 'eyes', hint: 'Behind you. Drag the picture to look around.' },
  eyes: { name: 'Your eyes', next: 'top', hint: 'Through your eyes. Drag to look, ◀ ▶ to turn.' },
  top: { name: 'From above', next: 'behind', hint: 'From above, like a little map.' },
}

type Mounted = { kind: '2d'; g: Phaser.Game; mod: GameModule } | { kind: '3d'; h: import('../game3d/createGame3d').Game3D }

export function GameView() {
  return (
    <ChatProvider>
      <Street />
    </ChatProvider>
  )
}

function Street() {
  const world = useWorld()
  const { me, partner, role, user, scores, sync, backend, unlock, updateMe } = world
  const { play, reduced, toast, settings, setSettings } = useSettings()
  const view = settings.view
  const host = useRef<HTMLDivElement>(null)
  const game = useRef<Mounted | null>(null)
  const [ready, setReady] = useState(false)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [dialogue, setDialogue] = useState<{ lines: Line[]; i: number; then?: () => void } | null>(null)
  const [near, setNear] = useState<{ id: string; label: string } | null>(null)
  const [paw, setPaw] = useState<{ found: number; seconds: number; artifact: boolean; ended: boolean; quit: boolean }>({ found: 0, seconds: 75, artifact: false, ended: false, quit: false })
  const [avatarBusy, setAvatarBusy] = useState(false)
  const pawSave = useScoreSave('pawprints')
  const news = useMomentNews()
  const { unread } = useChat()
  const today = useGameDay()

  // ---- chapters: grow with shared memories, never go back down (per device floor) ----
  const memories = sharedMemories({ postcards: world.postcards, replies: world.replies, moments: world.moments, stories: world.stories })
  const floorKey = user ? `ut-oi.chapter.${user.uid}` : ''
  const [floor, setFloor] = useState(() => {
    try {
      return Number(localStorage.getItem(floorKey)) || 1
    } catch {
      return 1
    }
  })
  const chapter = chapterFor(memories, floor)
  const readyAt = useRef(0)
  useEffect(() => {
    if (ready && !readyAt.current) readyAt.current = Date.now()
  }, [ready])
  useEffect(() => {
    if (chapter <= floor) return
    setFloor(chapter)
    try {
      localStorage.setItem(floorKey, String(chapter))
    } catch {
      /* fine */
    }
    const c = CHAPTERS.find((x) => x.n === chapter)
    if (c && readyAt.current && Date.now() - readyAt.current > 5000) {
      play('win')
      toast(`Chapter ${c.n}: ${c.title} — a lantern gate opened on the map ✨`, 'good')
    }
  }, [chapter, floor, floorKey, play, toast])
  useEffect(() => {
    if (ready) bus.emit('chapter', chapter)
  }, [ready, chapter])
  useEffect(() => {
    if (ready) bus.emit('quality', settings.quality)
  }, [ready, settings.quality])
  useEffect(() => {
    if (ready) bus.emit('camera', settings.camera)
  }, [ready, settings.camera])
  // wishes on the river: the newest lantern postcards
  const lanternKey = world.postcards
    .filter((p) => p.text.startsWith(LANTERN_MARK))
    .slice(0, 14)
    .map((p) => p.id)
    .join(',')
  useEffect(() => {
    if (!ready) return
    bus.emit(
      'lanterns',
      world.postcards.filter((p) => p.text.startsWith(LANTERN_MARK)).slice(0, 14).map((p) => ({ id: p.id, text: p.text.slice(LANTERN_MARK.length) })),
    )
  }, [ready, lanternKey])

  // ---- live walking together: opt-in, reciprocal ----
  const [myPresence, setMyPresence] = useState<Presence | null>(null)
  const [theirPresence, setTheirPresence] = useState<Presence | null>(null)
  const sharing = myPresence?.share === true
  const pos = useRef({ x: 0, y: 0, dir: 0 })
  const sent = useRef({ x: -1, y: -1, dir: -1, at: 0, emote: '', emoteAt: 0 })
  const [clock, setClock] = useState(() => Date.now())
  const partnerUid = world.partnerUid
  useEffect(() => {
    if (!user || !partnerUid) return
    return backend.watchPresence(user.uid, partnerUid, sharing, setMyPresence, setTheirPresence)
  }, [backend, user, partnerUid, sharing])
  useEffect(() => bus.on('myPos', (p) => (pos.current = p)), [])
  const pushPresence = useCallback(
    (extra: Partial<Omit<Presence, 'updatedAt'>> = {}) => {
      if (!user) return Promise.resolve()
      const s = sent.current
      const body = { share: true, here: true, x: pos.current.x, y: pos.current.y, dir: pos.current.dir, emote: s.emote, emoteAt: s.emoteAt, ...extra }
      sent.current = { ...s, x: body.x, y: body.y, dir: body.dir, at: Date.now(), emote: body.emote, emoteAt: body.emoteAt }
      return backend.setPresence(user.uid, body)
    },
    [backend, user],
  )
  useEffect(() => {
    if (!sharing) return
    const t = setInterval(() => {
      setClock(Date.now())
      if (document.visibilityState !== 'visible') return
      const s = sent.current
      const moved = pos.current.x !== s.x || pos.current.y !== s.y || pos.current.dir !== s.dir
      if (moved || Date.now() - s.at > 20000) pushPresence().catch(() => undefined)
    }, 1000)
    const away = () => {
      if (document.visibilityState === 'hidden') pushPresence({ here: false }).catch(() => undefined)
    }
    document.addEventListener('visibilitychange', away)
    window.addEventListener('pagehide', away)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('pagehide', away)
    }
  }, [sharing, pushPresence])
  const theyAreHere = Boolean(sharing && theirPresence?.share && theirPresence.here && theirPresence.updatedAt && clock - theirPresence.updatedAt < 45000)
  useNotifications(theyAreHere)
  useEffect(() => {
    if (ready) bus.emit('presence', theyAreHere && theirPresence ? { x: theirPresence.x, y: theirPresence.y, dir: theirPresence.dir, emote: theirPresence.emote, emoteAt: theirPresence.emoteAt } : null)
  }, [ready, theyAreHere, theirPresence])
  const sendEmote = useCallback(
    (e: string) => {
      if (!sharing) return
      bus.emit('emote', e)
      play('tap')
      pushPresence({ emote: e, emoteAt: Date.now() }).catch((err) => toast(friendlyError(err), 'error'))
    },
    [sharing, pushPresence, play, toast],
  )
  // ---- photo booth: a framed picture of the street, saved on this device only
  const takePhoto = async () => {
    const g = game.current
    if (!g) return
    play('paper')
    try {
      const raw =
        g.kind === '3d'
          ? g.h.snapshot()
          : await new Promise<string>((res) => g.g.renderer.snapshot((img) => res((img as HTMLImageElement).src)))
      const where = districtAt(Math.floor(pos.current.x / 16), Math.floor((pos.current.y - 3) / 16))
      const when = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      const framed = await polaroid(raw, `Út ơi! · ${where} · ${when}`)
      downloadDataUrl(framed, `ut-oi-${new Date().toISOString().slice(0, 10)}.png`)
      toast('Photo saved to your device. 📸', 'good')
    } catch {
      toast('The camera jammed. Try again in a moment.', 'error')
    }
  }

  const toggleLive = async () => {
    if (!user) return
    if (!sharing) {
      const ok = window.confirm(
        'Walk together live?\n\nWhile this is on, you and your partner can see each other’s characters move on the street when you’re both here — but only if you BOTH turn it on. You can switch it off anytime.',
      )
      if (!ok) return
      try {
        await pushPresence({ share: true, here: true })
        toast('Walking together live is on. If you’re both here, you’ll see each other.', 'good')
      } catch (e) {
        toast(`Couldn’t turn it on: ${friendlyError(e)}`, 'error')
      }
    } else {
      try {
        await pushPresence({ share: false, here: false })
        toast('Live walking is off. Your character is private again.')
      } catch (e) {
        toast(friendlyError(e), 'error')
      }
    }
  }
  const bellCount = useRef(0)
  const catLine = useRef(0)
  const stallVisit = useRef(0)
  const newsShown = useRef(false)
  const firstVisit = useRef(Boolean(me && me.visited.length === 0))
  const [showTutorial, setShowTutorial] = useState(firstVisit.current)
  useEffect(() => {
    const today = todaysSurprise()
    if (!ready || !today || firstVisit.current || newsShown.current) return
    newsShown.current = true
    toast(`✨ ${dailyNews(today)}`)
  }, [ready, toast])

  const special = specialToday(world.couple, today)
  const specialShown = useRef('')
  useEffect(() => {
    if (!ready || !special || specialShown.current === special) return
    specialShown.current = special
    play('win')
    toast(`🎉 Today: ${special}!`, 'good')
  }, [ready, special, play, toast])

  // A tapped message alert opens the chat straight away.
  useEffect(() => {
    const open = () => {
      if (location.hash !== '#chat') return
      history.replaceState(null, '', location.pathname + location.search)
      setOverlay({ k: 'chat' })
    }
    const onAlert = (e: MessageEvent) => e.data === '#chat' && setOverlay({ k: 'chat' })
    open()
    window.addEventListener('hashchange', open)
    navigator.serviceWorker?.addEventListener('message', onAlert)
    return () => {
      window.removeEventListener('hashchange', open)
      navigator.serviceWorker?.removeEventListener('message', onAlert)
    }
  }, [])

  const say = useCallback((lines: Line[], then?: () => void) => setDialogue({ lines, i: 0, then }), [])

  // ---- mount Phaser (lazy) ----
  useEffect(() => {
    let cancelled = false
    let created: Phaser.Game | null = null
    let created3d: import('../game3d/createGame3d').Game3D | null = null
    setReady(false)
    void (async () => {
      try {
        await Promise.race([document.fonts.load('16px "Tiny5"'), new Promise((r) => setTimeout(r, 1500))])
      } catch {
        /* fonts are optional */
      }
      if (!me || !role) return
      const data = {
        avatar: me.avatar,
        role,
        other: partner ? { cfg: partner.avatar, role: partner.role } : null,
        pieces: me.pieces,
        reduced,
        firstVisit: firstVisit.current,
        chapter,
        quality: settings.quality,
        camera: settings.camera,
      }
      if (view === '3d') {
        try {
          const [mod3, { loadModels }] = await Promise.all([import('../game3d/createGame3d'), import('../game3d/models')])
          await loadModels()
          if (cancelled || !host.current) return
          created3d = mod3.createGame3d(host.current, data)
          game.current = { kind: '3d', h: created3d }
          return
        } catch {
          // No WebGL (or it failed): quietly fall back to the 2D street.
          if (cancelled) return
          toast('3D isn’t available on this device — showing the 2D street.', 'info')
          setSettings({ view: '2d' })
          return
        }
      }
      const mod = await import('../game/createGame')
      if (cancelled || !host.current) return
      created = mod.createGame(host.current, data)
      game.current = { kind: '2d', g: created, mod }
    })()
    const off = bus.on('ready', () => setReady(true))
    // Resize the canvas the moment the screen changes (rotation, window resize).
    const ro = new ResizeObserver(() => {
      const el = host.current
      if (el && el.clientWidth > 0) {
        created?.scale.resize(el.clientWidth, el.clientHeight)
        created3d?.resize(el.clientWidth, el.clientHeight)
      }
    })
    if (host.current) ro.observe(host.current)
    return () => {
      cancelled = true
      off()
      ro.disconnect()
      created?.destroy(true)
      created3d?.destroy()
      game.current = null
    }
    // Created once per view (2D/3D); later changes are pushed through the bus below.
  }, [view])

  useEffect(() => {
    if (ready && me && role) bus.emit('avatar', { cfg: me.avatar, role })
  }, [ready, me?.avatar, role])
  useEffect(() => {
    if (ready) bus.emit('other', partner ? { cfg: partner.avatar, role: partner.role } : null)
  }, [ready, partner?.avatar, partner?.role])
  useEffect(() => {
    if (ready && me) bus.emit('pieces', me.pieces)
  }, [ready, me?.pieces])
  useEffect(() => {
    if (ready) bus.emit('reduced', reduced)
  }, [ready, reduced])

  const paused = overlay !== null || dialogue !== null
  useEffect(() => {
    bus.emit('pause', paused && overlay?.k !== 'paw')
  }, [paused, overlay])

  // ---- interactions from the canvas ----
  const openZone = useCallback(
    async (zone: ZoneId) => {
      const firstTime = me ? !me.visited.includes(zone) : false
      void unlock({ zone })
      if (zone === 'cafe') setShowTutorial(false)
      if (firstTime) say(zone === 'cafe' ? [...FIRST_CAFE, ...ZONE_INTRO.cafe] : ZONE_INTRO[zone], () => setOverlay({ k: 'zone', zone }))
      else setOverlay({ k: 'zone', zone })
    },
    [me, unlock, say],
  )

  useEffect(() => {
    const offs = [
      bus.on('near', setNear),
      bus.on('interact', ({ id }) => {
        play('tap')
        if (id.startsWith('zone:')) return void openZone(id.slice(5) as ZoneId)
        if (id.startsWith('place:')) return void setOverlay({ k: 'world', scene: id.slice(6) as SceneId })
        if (id.startsWith('gate:')) {
          const c = CHAPTERS.find((x) => x.n === Number(id.slice(5)))
          if (c)
            say([
              { who: 'SYSTEM', text: `A lantern gate. A little sign says: “Chapter ${c.n}: ${c.title}.”` },
              { who: 'SYSTEM', text: `It opens when you two have shared ${c.needs} little memories — postcards, replies, moments and story lines all count.` },
            ])
          return
        }
        if (id === 'postbox') return void setOverlay({ k: 'studio', tab: 'compose' })
        if (id === 'other') return void sendEmote('👋')
        if (id.startsWith('piece:')) {
          const piece = `piece_${id.slice(6)}` as PieceId
          play('good')
          void unlock({ piece }).then((isNew) => {
            if (!isNew) return
            const count = (me?.pieces.filter((p) => p !== piece).length ?? 0) + 1
            toast(`${MISC.piece} (${count}/5)`, 'good')
            if (count >= 5) {
              void unlock({ badge: 'postcard_collector' })
              setOverlay({ k: 'ending' })
            }
          })
          return
        }
        switch (id) {
          case 'bell': {
            play('bell')
            bellCount.current = (bellCount.current + 1) % 3
            if (bellCount.current === 0) {
              say([{ who: 'SYSTEM', text: 'A receipt prints itself, very slowly.' }, { who: 'SYSTEM', text: MISC.bellReceipt }])
              void unlock({ egg: 'bell_receipt' })
            }
            return
          }
          case 'chalkboard':
            say([
              ...(dailyFrom('chalkboard')[0]?.lines ?? []),
              { who: 'Chalkboard', text: 'COFFEE FEES: one lesson = one iced coffee. Lessons given: many. Coffees paid: 0.' },
              { who: 'SYSTEM', text: MISC.coffeeFees },
            ])
            void unlock({ egg: 'coffee_fees' })
            return
          case 'cat': {
            play('meow')
            const cat = [...dailyFrom('cat').map((d) => d.lines), ...CAT_LINES]
            say(cat[catLine.current++ % cat.length])
            void unlock({ egg: 'sleepy_cat' }).then(() => unlock({ badge: 'certified_cat_inspector' }))
            return
          }
          case 'simba':
            play('woof')
            setOverlay({ k: 'simba' })
            void unlock({ egg: 'simba_spins' })
            return
          case 'lantern':
            setOverlay({ k: 'lantern' })
            return
          case 'koi':
            toast(MISC.koi)
            void unlock({ egg: 'koi_follow' })
            return
          case 'stall': {
            const stall = [...dailyFrom('seller'), ...STALL]
            const { item, lines } = stall[stallVisit.current++ % stall.length]
            say(lines, () => {
              play('good')
              bus.emit('emote', item)
            })
            return
          }
          case 'notice':
            setOverlay({ k: 'notice' })
            return
          case 'questmap':
            setOverlay({ k: 'map' })
            return
        }
      }),
      bus.on('pawProgress', (p) => setPaw((s) => ({ ...s, ...p }))),
      bus.on('pawCat', () => {
        play('meow')
        say(CAT_LINES[catLine.current++ % CAT_LINES.length])
      }),
      bus.on('pawEnd', ({ found, artifact, quit }) => {
        setPaw((s) => ({ ...s, found, artifact, ended: true, quit }))
        if (quit) return
        play('win')
        void pawSave.save(pawprintScore(found))
        void unlock({ badge: 'cat_union_rep' })
        if (artifact && user && role) backend.contributeArtifact(user.uid, role).catch((e) => toast(friendlyError(e), 'error'))
      }),
    ]
    return () => offs.forEach((o) => o())
  }, [play, openZone, unlock, me, say, toast, backend, user, role, pawSave, sendEmote])

  const startPawprints = () => {
    if (!game.current || !role) return
    setPaw({ found: 0, seconds: 75, artifact: false, ended: false, quit: false })
    pawSave.reset()
    setOverlay({ k: 'paw' })
    if (game.current.kind === '3d') game.current.h.startPawprints({ role, reduced })
    else game.current.mod.startPawprints(game.current.g, { role, reduced })
  }
  const endPawprints = () => {
    if (game.current?.kind === '2d') game.current.mod.endPawprints(game.current.g)
    else game.current?.h.endPawprints()
    setOverlay(null)
  }

  // ---- D-pad ----
  const dpad = (dx: number, dy: number) => (e: RPointerEvent) => {
    e.preventDefault()
    bus.emit('dpad', { dx, dy })
    try {
      ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    } catch {
      /* some browsers refuse capture; movement still works */
    }
  }
  const dpadUp = () => bus.emit('dpad', { dx: 0, dy: 0 })
  const cam = CAMERAS[settings.camera]
  const nextCamera = () => {
    play('tap')
    setSettings({ camera: cam.next })
    toast(CAMERAS[cam.next].hint)
  }

  if (!me || !role || !user) return null
  const points = coffeePoints(scores, user.uid, me.pieces.length) + dailyPoints(world.daily, user.uid)
  const inARow = streak(world.daily, today).now
  const askWaiting = !world.coupleOff && Boolean(partnerUid) && !world.daily.some((a) => a.uid === user.uid && a.day === today)
  const letterReady = me.visited.length >= 5 && !me.letterSeen
  const advance = () => {
    if (!dialogue) return
    play('tap')
    if (dialogue.i + 1 < dialogue.lines.length) setDialogue({ ...dialogue, i: dialogue.i + 1 })
    else {
      const then = dialogue.then
      setDialogue(null)
      then?.()
    }
  }

  return (
    <div className="world">
      <div ref={host} className="canvas-host" aria-label="The little Hanoi street. Use arrow keys or WASD to walk, E to interact." />
      {!ready && (
        <div className="loading-world" role="status">
          Sweeping the street and waking (gently) the cat…
        </div>
      )}

      <header className="hud">
        <span className="hud-title">{TITLE}</span>
        <button className="hud-points" onClick={() => setOverlay({ k: 'world', extra: 'today' })} title="Coffee points and streak" aria-label={`${points} coffee points, ${inARow} days in a row. Open today’s question.`}>
          ☕ {points}
          {inARow > 0 && ` · 🔥 ${inARow}`}
        </button>
        <span className={`sync sync-${sync.kind}`} role="status">
          {sync.kind === 'demo' ? 'DEMO · not saved' : sync.kind === 'offline' ? 'Offline · not syncing' : `Synced ${timeAgo(sync.lastSynced)}`}
        </span>
        <span className="hud-actions" hidden={overlay?.k === 'paw'}>
          <button className="hud-btn hud-world" onClick={() => setOverlay({ k: 'chat' })} aria-label={unread ? `Chat, ${unread} new` : 'Chat'} title="Chat">
            💬{unread > 0 && <span className="hud-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <button className="hud-btn" onClick={() => void takePhoto()} aria-label="Photo booth: save a picture" title="Photo booth">
            📸
          </button>
          <button
            className="hud-btn hud-view"
            onClick={() => setSettings({ view: view === '3d' ? '2d' : '3d' })}
            aria-label={view === '3d' ? 'Switch to the 2D street' : 'Switch to the 3D street'}
            title={view === '3d' ? '2D view' : '3D view'}
          >
            {view === '3d' ? '2D' : '3D'}
          </button>
          <button className={`hud-btn ${sharing ? 'hud-live-on' : ''}`} onClick={() => void toggleLive()} aria-pressed={sharing} aria-label={sharing ? 'Walking together live: on' : 'Walk together live: off'} title="Walk together live">
            👣
          </button>
          <button className="hud-btn hud-world" onClick={() => setOverlay({ k: 'world' })} aria-label={news.count ? 'Our little world — something is waiting for you' : 'Our little world'}>
            💞{news.count > 0 && <span className="hud-dot" aria-hidden="true" />}
          </button>
          <button className="hud-btn" onClick={() => setOverlay({ k: 'map' })} aria-label="Side quest map">
            🗺
          </button>
          <button className="hud-btn" onClick={() => setOverlay({ k: 'passport' })} aria-label="Passport and scorebook">
            📒
          </button>
          <button className="hud-btn" onClick={() => setOverlay({ k: 'settings' })} aria-label="Settings">
            ⚙
          </button>
        </span>
      </header>

      {letterReady && !paused && (
        <button className="letter-flag" onClick={() => void updateMe({ letterSeen: true }).finally(() => setOverlay({ k: 'letter' }))}>
          ✉ A folded letter appeared
        </button>
      )}
      {!letterReady && news.count > 0 && !paused && (
        <button className="letter-flag note-flag" onClick={() => setOverlay({ k: 'world' })}>
          💌 There’s something for you in Our Little World
        </button>
      )}
      {!letterReady && news.count === 0 && askWaiting && !showTutorial && !paused && (
        <button className="letter-flag note-flag" onClick={() => setOverlay({ k: 'world', extra: 'today' })}>
          🔥 Today’s question is waiting
        </button>
      )}
      {showTutorial && !paused && ready && (
        <p className="tutorial" role="status">
          Walk to the glowing café sign and press <kbd>Enter</kbd> — or just tap it.
        </p>
      )}

      {sharing && !paused && (
        <div className="live-bar" role="status">
          <span>{theyAreHere ? `✨ ${partner?.displayName ?? 'They'} is here` : 'Live · waiting for company'}</span>
          {theyAreHere &&
            ['👋', '😂', '☕', '🌸', '💛', '🐾'].map((e) => (
              <button key={e} className="live-emote" onClick={() => sendEmote(e)} aria-label={`Send ${e}`}>
                {e}
              </button>
            ))}
        </div>
      )}
      {overlay?.k !== 'paw' && (
        <div className="controls" aria-hidden={paused}>
          <div className="dpad" aria-label="Movement pad">
            <button className="d up" onPointerDown={dpad(0, -1)} onPointerUp={dpadUp} onPointerCancel={dpadUp} aria-label="Walk up">
              ▲
            </button>
            <button className="d left" onPointerDown={dpad(-1, 0)} onPointerUp={dpadUp} onPointerCancel={dpadUp} aria-label="Walk left">
              ◀
            </button>
            <button className="d right" onPointerDown={dpad(1, 0)} onPointerUp={dpadUp} onPointerCancel={dpadUp} aria-label="Walk right">
              ▶
            </button>
            <button className="d down" onPointerDown={dpad(0, 1)} onPointerUp={dpadUp} onPointerCancel={dpadUp} aria-label="Walk down">
              ▼
            </button>
          </div>
          <div className="act">
            {view === '3d' && (
              <button className="cam-btn" onClick={nextCamera} aria-label={`Camera: ${cam.name}. Tap to change.`}>
                🎥 {cam.name}
              </button>
            )}
            <button className={`interact ${near ? 'on' : ''}`} disabled={!near} onClick={() => bus.emit('press')}>
              {near ? near.label : 'Walk closer to something'}
            </button>
          </div>
        </div>
      )}

      {overlay?.k === 'paw' && (
        <div className="paw-hud" role="status">
          <span>⏱ {paw.seconds}s</span>
          <span>🐾 {paw.found}/4</span>
          <span>{paw.artifact ? (role === 'satyam' ? '🎾 found!' : '🔔 found!') : role === 'satyam' ? '🎾 ?' : '🔔 ?'}</span>
          {!paw.ended && (
            <>
              <button className="btn btn-small" onClick={() => bus.emit('press')}>
                Nudge the cat
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => bus.emit('pawQuit')}>
                Stop
              </button>
            </>
          )}
        </div>
      )}
      {overlay?.k === 'paw' && paw.ended && (
        <Sheet title={paw.quit ? 'Investigation paused' : 'Case closed'} onClose={endPawprints}>
          {paw.quit ? (
            <p>The investigation is suspended until after nap time. Nothing was lost — come back whenever.</p>
          ) : (
            <div className="result-card">
              <Stamp text={`${pawprintScore(paw.found)}/60`} tone="jasmine" />
              <p>
                {paw.found} of 4 pawprints found{paw.found === 4 ? ' (+20 completion bonus)' : ''}.
              </p>
              {paw.artifact && <p>{role === 'satyam' ? 'You found Simba’s lost ball for the shared portrait!' : 'You found the cat’s tiny bell for the shared portrait!'}</p>}
              <p className="npc">Simba has been formally accused of excessive enthusiasm. Sleepy Cat declines to comment.</p>
              <SaveLine state={pawSave.state} onRetry={() => void pawSave.retry()} demo={pawSave.demo} />
            </div>
          )}
          <div className="row">
            <button className="btn btn-primary" onClick={startPawprints}>
              Investigate again
            </button>
            <button className="btn" onClick={endPawprints}>
              Back to the street
            </button>
          </div>
        </Sheet>
      )}

      {dialogue && (
        <div className="dialogue" role="dialog" aria-live="polite" onClick={advance}>
          <p className="speaker">{dialogue.lines[dialogue.i].who}</p>
          <p className="line">{dialogue.lines[dialogue.i].text}</p>
          <button className="btn btn-small" onClick={(e) => (e.stopPropagation(), advance())} autoFocus>
            {dialogue.i + 1 < dialogue.lines.length ? 'Next ▸' : 'OK'}
          </button>
        </div>
      )}

      {overlay?.k === 'zone' && (
        <ZonePanel
          zone={overlay.zone}
          onClose={() => setOverlay(null)}
          onPlay={(g) => setOverlay({ k: 'game', game: g as 'matcha' | 'presentation' })}
          onStudio={() => setOverlay({ k: 'studio', tab: 'compose' })}
          onAlbum={() => setOverlay({ k: 'studio', tab: 'album' })}
          onWorld={() => setOverlay({ k: 'world' })}
          onAcademy={() => setOverlay({ k: 'academy' })}
          onPawprints={startPawprints}
          onLetter={() => void updateMe({ letterSeen: true }).finally(() => setOverlay({ k: 'letter' }))}
        />
      )}
      {overlay?.k === 'game' && overlay.game === 'matcha' && (
        <MatchaMission
          onExit={() => setOverlay(null)}
          onFinished={(score) => {
            if (score >= 80) void unlock({ badge: 'chief_coffee_inspector' })
          }}
        />
      )}
      {overlay?.k === 'game' && overlay.game === 'presentation' && (
        <PresentationRescue onExit={() => setOverlay(null)} onFinished={() => void unlock({ badge: 'survived_the_cat' })} />
      )}
      {overlay?.k === 'academy' && (
        <LanguageAcademy
          onExit={() => setOverlay(null)}
          onQuizDone={(score: number, dir: Direction) => {
            void unlock({ badge: dir === 'vi-en' ? 'professor_of_oi' : 'tutor_under_investigation' }).then(() => (score >= 80 ? unlock({ badge: 'coffee_funded_diploma' }) : false))
          }}
        />
      )}
      {overlay?.k === 'studio' && <PostcardStudio startTab={overlay.tab} onClose={() => setOverlay(null)} />}
      {overlay?.k === 'world' && <LittleWorld initialScene={overlay.scene} initialExtra={overlay.extra} onClose={() => setOverlay(null)} onSettings={() => setOverlay({ k: 'settings' })} />}
      {overlay?.k === 'chat' && <Messenger onClose={() => setOverlay(null)} />}
      {overlay?.k === 'passport' && (
        <Passport
          onClose={() => setOverlay(null)}
          onOpenEnding={() => setOverlay({ k: 'ending' })}
          onPlay={(g) => {
            if (g === 'language') setOverlay({ k: 'academy' })
            else if (g === 'pawprints') startPawprints()
            else setOverlay({ k: 'game', game: g })
          }}
        />
      )}
      {overlay?.k === 'settings' && <SettingsPanel onClose={() => setOverlay(null)} onAvatar={() => setOverlay({ k: 'avatar' })} onLetter={() => setOverlay({ k: 'letter' })} />}
      {overlay?.k === 'map' && (
        <QuestMap
          chapter={chapter}
          memories={memories}
          next={nextChapter(chapter)}
          onPlace={(id) => {
            setOverlay(null)
            setTimeout(() => bus.emit('gotoSpot', id), 50)
          }}
          onClose={() => setOverlay(null)}
          onGo={(z) => {
            setOverlay(null)
            setTimeout(() => bus.emit('goto', z), 50)
          }}
        />
      )}
      {overlay?.k === 'letter' && <LetterView onClose={() => setOverlay(null)} />}
      {overlay?.k === 'ending' && <EndingView onClose={() => setOverlay(null)} />}
      {overlay?.k === 'notice' && <NoticeBoard onClose={() => setOverlay(null)} />}
      {overlay?.k === 'lantern' && <LanternSheet onClose={() => setOverlay(null)} />}
      {overlay?.k === 'simba' && (
        <SimbaCorner
          onClose={() => setOverlay(null)}
          onChat={() => setOverlay({ k: 'world', extra: 'simba' })}
          onTrick={(t, reply) => {
            setOverlay(null)
            play('woof')
            toast(reply, 'good')
            // let the panel close first so the trick is visible
            setTimeout(() => bus.emit('simbaAction', t), 120)
          }}
        />
      )}
      {overlay?.k === 'avatar' && (
        <Sheet title="Wardrobe" onClose={() => setOverlay(null)}>
          <AvatarEditor
            role={role}
            initial={me.avatar}
            initialName={me.displayName}
            busy={avatarBusy}
            unlocked={{ aodai: scores.some((s) => s.uid === user.uid), pawPin: me.badges.includes('cat_union_rep') }}
            onCancel={() => setOverlay(null)}
            onSave={async (cfg, name) => {
              setAvatarBusy(true)
              try {
                await updateMe({ avatar: cfg, displayName: name })
                if (cfg.outfit === 'aodai') {
                  say([
                    { who: 'SYSTEM', text: MISC.aodai },
                    { who: 'SYSTEM', text: MISC.aodaiOutfit },
                  ])
                  void unlock({ egg: 'aodai_inspection' }).then(() => unlock({ badge: 'wardrobe_inspection' }))
                }
                setOverlay(null)
              } catch (e) {
                toast(friendlyError(e), 'error')
              } finally {
                setAvatarBusy(false)
              }
            }}
          />
        </Sheet>
      )}
      <p className="sr-only" aria-live="polite">
        {near ? `Near: ${near.label}. Press E to interact.` : ''}
      </p>
      <span className="sr-only">{`Playing as ${nameOf(role)}. Pieces found: ${me.pieces.length} of ${PIECE_IDS.length}.`}</span>
    </div>
  )
}
