import Phaser from 'phaser'
import { dailyProps } from '../../content/daily'
import { isChristmas } from '../../content/festivals'
import type { PieceId, Role, ZoneId } from '../../content/ids'
import type { AvatarConfig } from '../../models/types'
import { BLOCKING, makeProp, T } from '../art/pixels'
import { bus } from '../bus'
import { buildHanoiMap, DAILY_SPOTS, type HanoiMap, type SpotDef } from '../map/hanoiMap'
import { nearestSpot, type Pt } from '../systems/movement'
import { Walker, zoomFor } from '../systems/walker'
import { ensureBaseTextures, IDLE_FRAME, setAvatarTexture, WALK_ANIM } from '../textures'

export interface OverworldData {
  avatar: AvatarConfig
  role: Role
  other: { cfg: AvatarConfig; role: Role } | null
  pieces: PieceId[]
  reduced: boolean
  firstVisit: boolean
  chapter: number
}

interface LiveSpot {
  id: string
  label: string
  x: number
  y: number
  r: number
}

const REACH = 22
const XMAS_TREE = { x: 24, y: 24 }

/** The walkable Hanoi street with five zones and lots of small discoveries. */
export class HanoiOverworld extends Phaser.Scene {
  private map!: HanoiMap
  private walker!: Walker
  private spots: (SpotDef & { x: number; y: number })[] = []
  private sparkles = new Map<PieceId, Phaser.GameObjects.Sprite>()
  private cat!: Phaser.GameObjects.Sprite
  private simba!: Phaser.GameObjects.Sprite
  private koi: Phaser.GameObjects.Image[] = []
  private koiFollowUntil = 0
  private other: Phaser.GameObjects.Sprite | null = null
  private paused = false
  private reduced = false
  private nearId: string | null = null
  private bellRings = 0
  private guide: Phaser.GameObjects.Container | null = null
  private offs: (() => void)[] = []
  private initData!: OverworldData
  private layer!: Phaser.Tilemaps.TilemapLayer
  private openChapters = new Set<number>()
  private shadows = new Map<Phaser.GameObjects.Sprite, Phaser.GameObjects.Ellipse>()
  private otherRole: Role | null = null
  private live = false
  private lastEmoteAt = 0
  private lastPos = { x: 0, y: 0, dir: -1, at: 0 }
  private snow: Phaser.GameObjects.Rectangle[] = []

  constructor() {
    super('overworld')
  }

  init(data: OverworldData) {
    this.initData = data
    this.reduced = data.reduced
  }

  create() {
    const d = this.initData
    ensureBaseTextures(this)
    setAvatarTexture(this, 'player', d.avatar, d.role)
    this.map = buildHanoiMap()
    const m = this.map

    const tilemap = this.make.tilemap({ data: m.tiles, tileWidth: 16, tileHeight: 16 })
    const tileset = tilemap.addTilesetImage('tiles', 'tiles', 16, 16, 0, 0)!
    const layer = tilemap.createLayer(0, tileset, 0, 0)!
    layer.setCollision(BLOCKING)
    this.layer = layer
    const W = m.tiles[0].length * 16
    const H = m.tiles.length * 16
    this.physics.world.setBounds(0, 0, W, H)

    // Signs
    for (const l of m.labels) {
      const t = this.add.text(l.tx * 16, l.ty * 16, l.text, { fontFamily: 'Tiny5, monospace', fontSize: '16px', color: '#FFF8E8', stroke: '#2B2230', strokeThickness: 4 })
      t.setOrigin(0.5).setScale(0.5).setResolution(3).setDepth(5000)
    }

    // Warm lantern light
    for (const p of m.lanternPosts) {
      const g = this.add.image(p.x * 16 + 8, p.y * 16 + 4, 'glow').setDepth(4000).setBlendMode(Phaser.BlendModes.ADD)
      if (!this.reduced) this.tweens.add({ targets: g, alpha: { from: 0.65, to: 1 }, duration: 1400 + Math.random() * 800, yoyo: true, repeat: -1 })
    }
    for (const p of m.hangingLanterns) {
      const lan = this.add.image(p.x * 16, p.y * 16, 'hlantern').setDepth(4100)
      if (!this.reduced) this.tweens.add({ targets: lan, angle: { from: -6, to: 6 }, duration: 1800 + Math.random() * 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
    }
    // string between lanterns
    const g = this.add.graphics().setDepth(4050)
    g.lineStyle(1, 0x2b2230, 0.6)
    g.beginPath()
    g.moveTo(m.hangingLanterns[0].x * 16 - 8, 6.6 * 16)
    m.hangingLanterns.forEach((p) => g.lineTo(p.x * 16, p.y * 16 - 3))
    g.strokePath()
    // garden lanterns on their own string
    for (const p of m.gardenLanterns) {
      const lan = this.add.image(p.x * 16, p.y * 16, 'hlantern').setDepth(4100)
      const glow = this.add.image(p.x * 16, p.y * 16 + 6, 'glow').setDepth(4000).setScale(0.8).setBlendMode(Phaser.BlendModes.ADD)
      if (!this.reduced) {
        this.tweens.add({ targets: lan, angle: { from: -6, to: 6 }, duration: 1800 + Math.random() * 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
        this.tweens.add({ targets: glow, alpha: { from: 0.5, to: 1 }, duration: 1600 + Math.random() * 900, yoyo: true, repeat: -1 })
      }
    }
    const g2 = this.add.graphics().setDepth(4050)
    g2.lineStyle(1, 0x2b2230, 0.6)
    g2.beginPath()
    g2.moveTo(m.gardenLanterns[0].x * 16 - 8, m.gardenLanterns[0].y * 16 - 3)
    m.gardenLanterns.forEach((p) => g2.lineTo(p.x * 16, p.y * 16 - 3))
    g2.strokePath()
    // a soft evening wash over the river district for depth
    const W0 = m.tiles[0].length * 16
    this.add.rectangle(W0 / 2, 33.5 * 16 + 8, W0, 4 * 16, 0xf6d49a, 0.12).setDepth(6).setBlendMode(Phaser.BlendModes.ADD)

    // the fruit and flower corner
    for (const dx of [-1, 0, 1]) layer.getTileAt(m.stall.x + dx, m.stall.y).setCollision(true)
    this.add.image(m.stall.x * 16 + 8, m.stall.y * 16 + 15, 'stall').setOrigin(0.5, 1).setDepth(m.stall.y * 16 + 14)

    // the small daily objects
    for (const p of dailyProps()) {
      const { x, y } = DAILY_SPOTS[p.spot]
      const key = `daily-${p.spot}`
      if (this.textures.exists(key)) this.textures.remove(key)
      this.textures.addCanvas(key, makeProp(p))
      m.walk[y][x] = false
      layer.getTileAt(x, y).setCollision(true)
      this.add.image(x * 16 + 8, y * 16 + 15, key).setOrigin(0.5, 1).setDepth(y * 16 + 14)
    }

    if (isChristmas()) this.addChristmas()

    // Spots
    this.spots = m.spots.map((s) => ({ ...s, x: s.tx * 16 + 8, y: s.ty * 16 + 8 }))
    for (const s of this.spots) {
      if (s.kind === 'piece') {
        const sp = this.add.sprite(s.x, s.y - 2, 'sparkle', 0).setDepth(4500)
        if (!this.reduced) sp.play('sparkle')
        this.sparkles.set(s.piece!, sp)
      }
    }
    this.add.image(8 * 16 + 8, 6 * 16 + 9, 'bell').setDepth(10)

    // Sleepy Cat, breathing
    this.cat = this.add.sprite(m.catSpot.x * 16 + 8, m.catSpot.y * 16 + 10, 'cat', 0).setDepth(m.catSpot.y * 16 + 10)
    if (!this.reduced) this.tweens.add({ targets: this.cat, scaleY: { from: 1, to: 1.07 }, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })

    // Simba, wandering the park
    this.simba = this.add.sprite(23 * 16, 22 * 16, 'simba', 0).setOrigin(0.5, 1)
    this.wanderSimba()

    // Koi
    for (let i = 0; i < 2; i++) {
      const k = this.add.image(12 * 16 + 10 + i * 18, 23 * 16 + 10 + i * 10, 'koi').setDepth(5)
      this.koi.push(k)
      if (!this.reduced) this.tweens.add({ targets: k, x: k.x + 12 - i * 20, duration: 2600 + i * 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', onYoyo: () => k.toggleFlipX(), onRepeat: () => k.toggleFlipX() })
    }

    // The other player stands near "their" building
    if (d.other) this.placeOther(d.other.cfg, d.other.role)

    // Player
    this.walker = new Walker(this, 'player', m.start, m.walk)
    this.physics.add.collider(this.walker.sprite, layer)
    this.walker.facing = 1
    this.hideFoundPieces(d.pieces)
    this.openGates(d.chapter, false)
    this.addShadow(this.walker.sprite)
    this.addShadow(this.simba)
    if (this.other) this.addShadow(this.other)

    // Camera
    const cam = this.cameras.main
    cam.setBounds(0, 0, W, H)
    cam.setRoundPixels(true)
    cam.startFollow(this.walker.sprite, true, 0.14, 0.14)
    cam.setBackgroundColor('#2B2230')
    const fit = () => cam.setZoom(zoomFor(this.scale.width, this.scale.height))
    fit()
    this.scale.on('resize', fit)

    // Ambient life
    this.time.addEvent({ delay: 4200, loop: true, callback: () => this.spawnScooter() })
    this.time.addEvent({ delay: 19000, loop: true, callback: () => this.flyPlane() })
    this.spawnScooter()

    // Tutorial guide arrow over the café door on first visit
    if (d.firstVisit) this.showGuide({ x: 7, y: 6 })

    // Input: tap to move / tap an object to walk to it and interact
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused) return
      const wp = cam.getWorldPoint(p.x, p.y)
      if (this.time.now < this.koiFollowUntil) return
      const hit = nearestSpot(this.liveSpots(), wp.x, wp.y, 14)
      const tx = Math.floor(wp.x / 16)
      const ty = Math.floor(wp.y / 16)
      if (hit) this.walker.walkTo(this.standTileFor(hit), () => this.interact(hit.id))
      else this.walker.walkTo({ x: tx, y: ty })
    })
    const keys = this.input.keyboard!.addKeys('E,ENTER,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>
    for (const k of Object.values(keys)) k.on('down', () => this.pressInteract())

    this.offs.push(
      bus.on('press', () => this.pressInteract()),
      bus.on('pause', (v) => {
        this.paused = v
        if (v) this.walker.stop()
      }),
      bus.on('reduced', (v) => (this.reduced = v)),
      bus.on('avatar', ({ cfg, role }) => {
        setAvatarTexture(this, 'player', cfg, role)
        this.walker.sprite.setTexture('player', 0)
      }),
      bus.on('other', (o) => {
        this.other?.destroy()
        this.other = null
        if (o) this.placeOther(o.cfg, o.role)
      }),
      bus.on('pieces', (p) => this.hideFoundPieces(p)),
      bus.on('simbaAction', (a) => {
        this.spinSimba()
        this.floatText(this.simba.x, this.simba.y - 18, a === 'treat' ? '🦴' : a === 'fetch' ? '🎾' : a === 'highfive' ? '✋' : '🐾')
      }),
      bus.on('chapter', (n) => this.openGates(n, true)),
      bus.on('presence', (p) => this.showPresence(p)),
      bus.on('emote', (e) => this.floatText(this.walker.sprite.x, this.walker.sprite.y - 30, e)),
      bus.on('gotoSpot', (id) => {
        const s = this.spots.find((x) => x.id === id)
        if (s) this.walker.walkTo({ x: s.tx, y: s.ty }, () => this.interact(s.id))
      }),
      bus.on('goto', (zone: ZoneId) => {
        const s = this.spots.find((x) => x.zone === zone)
        if (s) this.walker.walkTo({ x: s.tx, y: s.ty }, () => this.interact(s.id))
      }),
    )
    this.events.once('shutdown', () => this.cleanup())
    this.events.once('destroy', () => this.cleanup())
    bus.emit('ready')
  }

  private cleanup() {
    this.offs.forEach((o) => o())
    this.offs = []
    this.walker?.destroy()
  }

  update(_t: number, dt: number) {
    this.walker.update(dt, this.paused)
    const p = this.walker.sprite
    const near = this.paused ? null : nearestSpot(this.liveSpots(), p.x, p.y - 4, REACH)
    const id = near?.id ?? null
    if (id !== this.nearId) {
      this.nearId = id
      bus.emit('near', near ? { id: near.id, label: near.label } : null)
    }
    if (this.guide && Math.hypot(p.x - (7 * 16 + 8), p.y - 7 * 16) < 26) {
      this.guide.destroy()
      this.guide = null
    }
    if (this.time.now < this.koiFollowUntil) {
      const ptr = this.input.activePointer
      const wp = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
      const k = this.koi[0]
      const px = Phaser.Math.Clamp(wp.x, 12 * 16 + 2, 15 * 16 - 4)
      const py = Phaser.Math.Clamp(wp.y, 23 * 16 + 2, 25 * 16 - 3)
      k.setFlipX(px > k.x)
      k.x += (px - k.x) * 0.12
      k.y += (py - k.y) * 0.12
    }
    this.simba.setDepth(this.simba.y)
    if (this.other) this.other.setDepth(this.other.y)
    this.updateSnow(dt)
    // share my position (the React side decides whether it's actually sent)
    if (this.time.now - this.lastPos.at > 300) {
      const x = Math.round(p.x)
      const y = Math.round(p.y)
      if (x !== this.lastPos.x || y !== this.lastPos.y || this.walker.facing !== this.lastPos.dir) {
        this.lastPos = { x, y, dir: this.walker.facing, at: this.time.now }
        bus.emit('myPos', { x, y, dir: this.walker.facing })
      }
    }
    for (const [sp, sh] of this.shadows) {
      if (!sp.active) continue
      sh.setPosition(sp.x, sp.y - 1).setVisible(sp.visible)
    }
  }

  /** Christmas: a tree in the park (same spot as in 3D), lights along the lantern string, falling snow. */
  private addChristmas() {
    const { x, y } = XMAS_TREE
    this.map.walk[y][x] = false
    this.layer.getTileAt(x, y).setCollision(true)
    const px = x * 16 + 8
    const py = y * 16 + 14
    const tree = this.add.sprite(px, py, 'xmastree', 0).setOrigin(0.5, 1).setDepth(py)
    const glow = this.add.image(px, py - 18, 'glow').setScale(2.6).setDepth(6).setAlpha(0.35)

    const string = this.map.hangingLanterns
    const bulbs: Phaser.GameObjects.Rectangle[] = []
    const colors = [0xda887c, 0xffd27a, 0x9cc7d6, 0x9cd9a0]
    for (let i = 1; i < string.length; i++)
      for (const k of [0.25, 0.5, 0.75])
        bulbs.push(this.add.rectangle((string[i - 1].x + (string[i].x - string[i - 1].x) * k) * 16, string[i].y * 16 - 2, 2, 2, colors[bulbs.length % 4]).setDepth(4060))

    if (this.reduced) return
    this.tweens.add({ targets: glow, alpha: 0.7, duration: 1500, yoyo: true, repeat: -1 })
    let on = 0
    this.time.addEvent({
      delay: 700,
      loop: true,
      callback: () => {
        on = 1 - on
        tree.setFrame(on)
        bulbs.forEach((b, i) => b.setAlpha(i % 2 === on ? 1 : 0.45))
      },
    })
    for (let i = 0; i < 90; i++) this.snow.push(this.add.rectangle(Math.random() * 400, Math.random() * 400, i % 4 ? 1 : 2, i % 4 ? 1 : 2, 0xffffff, 0.9).setDepth(6800))
  }

  /** Flakes wrap around the camera's view, so it snows wherever you walk. */
  private updateSnow(dt: number) {
    const v = this.cameras.main.worldView
    if (!v.width) return
    this.snow.forEach((f, i) => {
      f.y += (dt / 1000) * (14 + (i % 5) * 4)
      f.x += Math.sin(this.time.now / 900 + i) * 0.12
      f.x = Phaser.Math.Wrap(f.x, v.x - 4, v.right + 4)
      f.y = Phaser.Math.Wrap(f.y, v.y - 4, v.bottom + 4)
    })
  }

  /** Soft ground shadow: a little depth under everything that walks. */
  private addShadow(sp: Phaser.GameObjects.Sprite) {
    const sh = this.add.ellipse(sp.x, sp.y, 12, 4, 0x2b2230, 0.28).setDepth(4)
    this.shadows.set(sp, sh)
    sp.once('destroy', () => {
      sh.destroy()
      this.shadows.delete(sp)
    })
  }

  /** Opens every lantern gate up to chapter n. Gates never close again. */
  private openGates(n: number, celebrate: boolean) {
    for (const gd of this.map.gates) {
      if (gd.chapter > n || this.openChapters.has(gd.chapter)) continue
      this.openChapters.add(gd.chapter)
      this.layer.putTileAt(T.PAVE, gd.x, gd.y)
      this.map.walk[gd.y][gd.x] = true
      if (celebrate) {
        const x = gd.x * 16 + 8
        const y = gd.y * 16 + 8
        const glow = this.add.image(x, y, 'glow').setDepth(6000).setScale(2).setBlendMode(Phaser.BlendModes.ADD)
        this.tweens.add({ targets: glow, alpha: 0, scale: 3, duration: this.reduced ? 400 : 1800, onComplete: () => glow.destroy() })
        for (let i = 0; i < 6 && !this.reduced; i++) {
          const sp = this.add.sprite(x, y, 'sparkle', 0).setDepth(6001)
          this.tweens.add({ targets: sp, x: x + Phaser.Math.Between(-24, 24), y: y - Phaser.Math.Between(8, 30), alpha: 0, duration: 1400, onComplete: () => sp.destroy() })
        }
        this.floatText(x, y - 8, 'A gate opened!')
      }
    }
  }

  // ---------------------------------------------------------------- helpers

  private liveSpots(): LiveSpot[] {
    const list: LiveSpot[] = this.spots
      .filter((s) => s.kind !== 'piece' || this.sparkles.get(s.piece!)?.visible)
      .filter((s) => s.kind !== 'gate' || !this.openChapters.has(s.chapter!))
      .map((s) => ({ id: s.id, label: s.label, x: s.x, y: s.y, r: REACH }))
    list.push({ id: 'simba', label: 'Pet Simba', x: this.simba.x, y: this.simba.y - 6, r: REACH })
    if (this.live && this.other) list.push({ id: 'other', label: 'Wave 👋', x: this.other.x, y: this.other.y - 8, r: REACH })
    return list
  }

  private standTileFor(s: LiveSpot): Pt {
    return { x: Math.floor(s.x / 16), y: Math.floor(s.y / 16) }
  }

  private pressInteract() {
    if (this.paused || !this.nearId) return
    this.interact(this.nearId)
  }

  private interact(id: string) {
    if (this.paused) return
    if (id === 'cat') {
      this.cat.setFrame(1)
      this.time.delayedCall(1300, () => this.cat.setFrame(0))
    } else if (id === 'simba') {
      this.spinSimba()
    } else if (id === 'koi') {
      this.koiFollowUntil = this.time.now + 3000
    } else if (id === 'bell') {
      this.bellRings = (this.bellRings + 1) % 3
      this.floatText(8 * 16 + 8, 6 * 16, this.bellRings === 0 ? 'DING DING DING!' : 'Ding!')
    }
    bus.emit('interact', { id })
  }

  private floatText(x: number, y: number, text: string) {
    const t = this.add
      .text(x, y, text, { fontFamily: /^[ -~]+$/.test(text) ? 'Tiny5, monospace' : 'system-ui, sans-serif', fontSize: '16px', color: '#EAA84C', stroke: '#2B2230', strokeThickness: 4 })
      .setOrigin(0.5)
      .setScale(0.5)
      .setResolution(3)
      .setDepth(6000)
    this.tweens.add({ targets: t, y: y - 14, alpha: 0, duration: this.reduced ? 600 : 1100, onComplete: () => t.destroy() })
  }

  /** The other player, walking live (when you both share) or resting near their building. */
  private showPresence(p: { x: number; y: number; dir: number; emote: string; emoteAt: number } | null) {
    const o = this.other
    if (!o || !this.otherRole) return
    if (!p) {
      if (this.live) {
        this.live = false
        this.tweens.killTweensOf(o)
        o.anims.stop()
        const s = this.map.npcSpot[this.otherRole]
        o.setPosition(s.x * 16 + 8, s.y * 16 + 12).setFrame(0).setFlipX(false)
        if (!this.reduced) this.tweens.add({ targets: o, y: o.y - 1, duration: 900, yoyo: true, repeat: -1 })
      }
      return
    }
    if (!this.live) {
      this.live = true
      this.tweens.killTweensOf(o)
      o.setPosition(p.x, p.y)
    }
    const dir = Math.max(0, Math.min(3, p.dir))
    const dist = Phaser.Math.Distance.Between(o.x, o.y, p.x, p.y)
    o.setFlipX(dir === 3)
    if (dist > 1.5) {
      this.tweens.killTweensOf(o)
      o.play(`other-${WALK_ANIM[dir]}`, true)
      this.tweens.add({
        targets: o,
        x: p.x,
        y: p.y,
        duration: Math.min(900, dist * 14),
        onComplete: () => {
          o.anims.stop()
          o.setFrame(IDLE_FRAME[dir])
        },
      })
    } else o.setFrame(IDLE_FRAME[dir])
    if (p.emote && p.emoteAt !== this.lastEmoteAt) {
      const fresh = Date.now() - p.emoteAt < 20000
      this.lastEmoteAt = p.emoteAt
      if (fresh) this.floatText(o.x, o.y - 30, p.emote)
    }
  }

  private placeOther(cfg: AvatarConfig, role: Role) {
    this.otherRole = role
    this.live = false
    setAvatarTexture(this, 'other', cfg, role)
    const s = this.map.npcSpot[role]
    this.other = this.add.sprite(s.x * 16 + 8, s.y * 16 + 12, 'other', 0).setOrigin(0.5, 1).setDepth(s.y * 16 + 12)
    if (!this.reduced) this.tweens.add({ targets: this.other, y: this.other.y - 1, duration: 900, yoyo: true, repeat: -1 })
    if (this.walker) this.addShadow(this.other)
  }

  private hideFoundPieces(found: PieceId[]) {
    for (const [piece, sp] of this.sparkles) sp.setVisible(!found.includes(piece))
  }

  private wanderSimba() {
    const a = this.map.simbaArea
    const walk = this.map.walk
    let tx = 0
    let ty = 0
    for (let tries = 0; tries < 20; tries++) {
      tx = Phaser.Math.Between(a.x0, a.x1)
      ty = Phaser.Math.Between(a.y0, a.y1)
      if (walk[ty]?.[tx]) break
    }
    const x = tx * 16 + 8
    const y = ty * 16 + 12
    this.simba.setFlipX(x < this.simba.x)
    this.simba.play('simba-run')
    this.tweens.add({
      targets: this.simba,
      x,
      y,
      duration: Math.max(600, Phaser.Math.Distance.Between(this.simba.x, this.simba.y, x, y) * 22),
      onComplete: () => {
        this.simba.anims.stop()
        this.simba.setFrame(0)
        this.time.delayedCall(Phaser.Math.Between(1200, 3200), () => this.wanderSimba())
      },
    })
  }

  private spinSimba() {
    this.tweens.killTweensOf(this.simba)
    this.simba.anims.stop()
    let flips = 0
    this.time.addEvent({
      delay: this.reduced ? 1 : 120,
      repeat: 5,
      callback: () => {
        this.simba.toggleFlipX()
        if (++flips === 6) {
          const toy = this.add.image(this.simba.x + (this.simba.flipX ? -10 : 10), this.simba.y - 2, 'toy').setDepth(this.simba.y + 1)
          this.tweens.add({ targets: toy, alpha: 0, delay: 2500, duration: 600, onComplete: () => toy.destroy() })
          this.time.delayedCall(900, () => this.wanderSimba())
        }
      },
    })
  }

  private spawnScooter() {
    if (this.reduced && Math.random() < 0.5) return
    const ltr = Math.random() < 0.5
    const y = (ltr ? 10 : 12) * 16 + 10
    const W = this.map.tiles[0].length * 16
    const s = this.add.image(ltr ? -24 : W + 24, y, 'scooter').setFlipX(!ltr).setDepth(y)
    this.tweens.add({ targets: s, x: ltr ? W + 24 : -24, duration: 9000 + Math.random() * 3000, onComplete: () => s.destroy() })
  }

  private flyPlane() {
    if (this.reduced) return
    const W = this.map.tiles[0].length * 16
    const p = this.add.image(-12, 20 + Math.random() * 30, 'plane').setDepth(7000)
    this.tweens.add({ targets: p, x: W + 12, y: p.y + 40, duration: 12000, ease: 'Sine.easeInOut', onComplete: () => p.destroy() })
  }

  private showGuide(tile: Pt) {
    const c = this.add.container(tile.x * 16 + 8, tile.y * 16 - 10).setDepth(6500)
    const arrow = this.add.triangle(0, 0, -5, -6, 5, -6, 0, 2, 0xeaa84c).setStrokeStyle(1, 0x2b2230)
    const glow = this.add.image(0, 12, 'glow').setScale(1.4).setBlendMode(Phaser.BlendModes.ADD)
    c.add([glow, arrow])
    if (!this.reduced) this.tweens.add({ targets: arrow, y: -4, duration: 500, yoyo: true, repeat: -1 })
    this.guide = c
  }
}
