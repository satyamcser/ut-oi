// Low-poly 3D characters built from the same avatar choices as the pixel art:
// skin, hair style + colour, outfit (casual / áo dài) and accessory. Blocky on
// purpose, so they sit nicely in the cozy diorama.
import * as THREE from 'three'
import type { Role } from '../content/ids'
import type { AvatarConfig } from '../models/types'
import { HAIRS, OUTFIT, PAL, SKINS } from '../game/art/pixels'

const unit = new THREE.BoxGeometry(1, 1, 1)
const mats = new Map<string, THREE.MeshStandardMaterial>()
const mat = (c: string) => {
  let m = mats.get(c)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true })
    mats.set(c, m)
  }
  return m
}
/** A box centred at (x, y, z) in its parent's space. */
function block(parent: THREE.Object3D, w: number, h: number, d: number, c: string, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(unit, mat(c))
  m.scale.set(w, h, d)
  m.position.set(x, y, z)
  m.castShadow = true
  parent.add(m)
  return m
}
const FACING_ANGLE = [0, Math.PI, Math.PI / 2, -Math.PI / 2] // down(+z), up(-z), right(+x), left(-x)
const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

export function disposeFigureMaterials() {
  mats.forEach((m) => m.dispose())
  mats.clear()
}

/** One of the two players. */
export class Person {
  group = new THREE.Group()
  x = 0
  z = 0
  facing = 0
  walking = false
  /** Poses for little scenes (all optional; 0 = neutral). */
  faceAngle: number | null = null // overrides facing (radians)
  armsForward = 0 // raise both arms forward (hug)
  armsUp = 0 // raise both arms out to the sides (silly dance)
  lean = 0 // lean forward (kiss)
  sway = 0 // tilt side to side (slow dance)
  lift = 0 // hop off the ground
  seated = false // sitting on a bench
  private emote = ''
  private emoteT = 0
  private body = new THREE.Group()
  private legL = new THREE.Group()
  private legR = new THREE.Group()
  private armL = new THREE.Group()
  private armR = new THREE.Group()
  private phase = 0

  constructor(scene: THREE.Scene, cfg: AvatarConfig, role: Role) {
    this.build(cfg, role)
    scene.add(this.group)
  }

  setAvatar(cfg: AvatarConfig, role: Role) {
    this.group.clear()
    this.body = new THREE.Group()
    this.legL = new THREE.Group()
    this.legR = new THREE.Group()
    this.armL = new THREE.Group()
    this.armR = new THREE.Group()
    this.build(cfg, role)
  }

  private build(cfg: AvatarConfig, role: Role) {
    const skin = SKINS[cfg.skin] ?? SKINS[0]
    const hair = HAIRS[cfg.hairColor] ?? HAIRS[0]
    const o = OUTFIT[role]
    const aodai = cfg.outfit === 'aodai'
    const top = aodai ? o.aodai : o.top
    const legs = aodai ? '#F4EFE6' : o.bottom
    this.group.add(this.body)

    // legs swing from the hip
    for (const [leg, x] of [[this.legL, -0.1], [this.legR, 0.1]] as [THREE.Group, number][]) {
      leg.position.set(x, 0.5, 0)
      block(leg, 0.16, 0.46, 0.18, legs, 0, -0.25, 0)
      block(leg, 0.17, 0.06, 0.22, PAL.ink, 0, -0.47, 0.02)
      this.body.add(leg)
    }
    // torso
    block(this.body, 0.46, 0.5, 0.3, top, 0, 0.75, 0)
    if (aodai) {
      block(this.body, 0.42, 0.36, 0.05, top, 0, 0.36, 0.14) // front panel
      block(this.body, 0.42, 0.36, 0.05, top, 0, 0.36, -0.14) // back panel
    }
    // arms swing from the shoulder
    for (const [arm, x] of [[this.armL, -0.3], [this.armR, 0.3]] as [THREE.Group, number][]) {
      arm.position.set(x, 0.97, 0)
      block(arm, 0.12, 0.38, 0.14, top, 0, -0.19, 0)
      block(arm, 0.11, 0.1, 0.12, skin, 0, -0.42, 0)
      this.body.add(arm)
    }
    // head + face
    block(this.body, 0.42, 0.42, 0.42, skin, 0, 1.23, 0)
    block(this.body, 0.06, 0.08, 0.02, PAL.ink, -0.09, 1.24, 0.215)
    block(this.body, 0.06, 0.08, 0.02, PAL.ink, 0.09, 1.24, 0.215)
    block(this.body, 0.07, 0.04, 0.02, '#F2A9A0', -0.15, 1.16, 0.215)
    block(this.body, 0.07, 0.04, 0.02, '#F2A9A0', 0.15, 1.16, 0.215)
    // hair
    block(this.body, 0.46, 0.13, 0.46, hair, 0, 1.47, 0)
    block(this.body, 0.46, 0.08, 0.06, hair, 0, 1.39, 0.21) // fringe
    if (cfg.hair === 1) {
      // long: falls down the back past the shoulders, and frames the face from the front too
      block(this.body, 0.48, 0.74, 0.1, hair, 0, 1.08, -0.22)
      block(this.body, 0.07, 0.62, 0.38, hair, -0.24, 1.15, -0.02)
      block(this.body, 0.07, 0.62, 0.38, hair, 0.24, 1.15, -0.02)
      block(this.body, 0.1, 0.32, 0.1, hair, -0.19, 0.86, 0.13) // strands over the shoulders
      block(this.body, 0.1, 0.32, 0.1, hair, 0.19, 0.86, 0.13)
    }
    else block(this.body, 0.46, 0.3, 0.08, hair, 0, 1.3, -0.22)
    if (cfg.hair === 2) {
      // bob
      block(this.body, 0.06, 0.32, 0.44, hair, -0.235, 1.28, 0)
      block(this.body, 0.06, 0.32, 0.44, hair, 0.235, 1.28, 0)
    }
    if (cfg.hair === 3) block(this.body, 0.2, 0.2, 0.2, hair, 0, 1.6, -0.12) // bun
    // accessory
    if (cfg.accessory === 1) {
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.3, 12), mat(PAL.straw))
      hat.position.set(0, 1.68, 0)
      hat.castShadow = true
      this.body.add(hat)
    } else if (cfg.accessory === 2) block(this.body, 0.09, 0.09, 0.03, PAL.coral, 0.12, 0.85, 0.16) // paw pin
    else if (cfg.accessory === 3) block(this.body, 0.12, 0.12, 0.08, '#F2B8C6', 0.24, 1.42, 0.05) // flower clip
  }

  place(x: number, z: number) {
    this.x = x
    this.z = z
    this.group.position.set(x, this.group.position.y, z)
  }

  /** A short body-language animation for an emote (👋 😂 ☕ 🌸 💛 🐾). */
  playEmote(e: string) {
    this.emote = e
    this.emoteT = 1.6
  }

  animate(dt: number, reduced: boolean) {
    // turn smoothly toward the facing direction
    const target = this.faceAngle ?? FACING_ANGLE[this.facing] ?? 0
    this.group.rotation.y += shortest(this.group.rotation.y, target) * Math.min(1, dt * 12)
    const ease = Math.min(1, dt * 10)
    const towards = (cur: number, to: number) => cur + (to - cur) * ease
    const armX = -this.armsForward
    if (this.walking && !reduced) {
      this.phase += dt * 11
      const s = Math.sin(this.phase)
      this.legL.rotation.x = s * 0.6
      this.legR.rotation.x = -s * 0.6
      this.armL.rotation.x = armX - s * 0.5
      this.armR.rotation.x = armX + s * 0.5
      this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.04
    } else {
      this.phase += dt * 2
      const legTo = this.seated ? -1.45 : 0
      this.legL.rotation.x = towards(this.legL.rotation.x, legTo)
      this.legR.rotation.x = towards(this.legR.rotation.x, legTo)
      this.armL.rotation.x = towards(this.armL.rotation.x, armX)
      this.armR.rotation.x = towards(this.armR.rotation.x, armX)
      this.body.position.y = reduced ? 0 : Math.sin(this.phase) * 0.012
    }
    let armLz = -this.armsUp
    let armRz = this.armsUp
    let lean = this.lean
    let sway = this.sway
    let lift = this.lift
    if (this.seated) this.body.position.y = -0.04
    if (this.emoteT > 0 && !reduced) {
      this.emoteT -= dt
      const k = Math.sin((1.6 - this.emoteT) * 14)
      switch (this.emote) {
        case '👋':
          armRz = 2.4 + k * 0.35 // wave
          break
        case '😂':
          lift += Math.abs(k) * 0.08
          lean = -0.15
          break
        case '☕':
          this.armR.rotation.x = towards(this.armR.rotation.x, -1.9)
          break
        case '🌸':
          this.group.rotation.y += dt * 9
          break
        case '💛':
          armLz = -2.2
          armRz = 2.2
          break
        case '🐾':
          lean = 0.35
          break
      }
    }
    this.armL.rotation.z = towards(this.armL.rotation.z, armLz)
    this.armR.rotation.z = towards(this.armR.rotation.z, armRz)
    this.body.rotation.x = towards(this.body.rotation.x, lean)
    this.body.rotation.z = towards(this.body.rotation.z, sway)
    this.group.position.y = lift
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.group)
  }
}

/** Simba: a small grey-and-white husky with a curly tail. */
export class Husky {
  group = new THREE.Group()
  x = 0
  z = 0
  moving = false
  private legs: THREE.Group[] = []
  private tail: THREE.Mesh
  private phase = 0
  private spin = 0

  constructor(scene: THREE.Scene) {
    const grey = '#8E97A8'
    const white = '#FFFFFF'
    const g = this.group
    block(g, 0.36, 0.26, 0.62, grey, 0, 0.38, 0)
    block(g, 0.3, 0.1, 0.5, white, 0, 0.27, 0.02)
    block(g, 0.32, 0.3, 0.3, grey, 0, 0.6, 0.38) // head
    block(g, 0.22, 0.14, 0.16, white, 0, 0.53, 0.58) // snout
    block(g, 0.07, 0.06, 0.04, PAL.ink, 0, 0.58, 0.67) // nose
    block(g, 0.05, 0.05, 0.02, PAL.ink, -0.08, 0.66, 0.54)
    block(g, 0.05, 0.05, 0.02, PAL.ink, 0.08, 0.66, 0.54)
    block(g, 0.08, 0.14, 0.05, grey, -0.11, 0.8, 0.36) // ears
    block(g, 0.08, 0.14, 0.05, grey, 0.11, 0.8, 0.36)
    block(g, 0.06, 0.05, 0.06, '#F28CA5', 0, 0.46, 0.64) // happy tongue
    this.tail = block(g, 0.1, 0.24, 0.1, white, 0, 0.6, -0.33)
    this.tail.rotation.x = -0.6
    for (const [x, z] of [[-0.12, 0.22], [0.12, 0.22], [-0.12, -0.22], [0.12, -0.22]]) {
      const leg = new THREE.Group()
      leg.position.set(x, 0.3, z)
      block(leg, 0.09, 0.3, 0.09, white, 0, -0.15, 0)
      g.add(leg)
      this.legs.push(leg)
    }
    scene.add(g)
  }

  place(x: number, z: number, faceX = 0, faceZ = 0) {
    if (faceX || faceZ) this.group.rotation.y = Math.atan2(faceX, faceZ)
    this.x = x
    this.z = z
    this.group.position.set(x, 0, z)
  }

  setVisible(v: boolean) {
    this.group.visible = v
  }

  doSpin() {
    this.spin = 0.9
  }

  /** Little tricks: sit, high five (rears up), happy hop. */
  trick: '' | 'sit' | 'highfive' | 'hop' = ''
  trickT = 0
  doTrick(t: 'sit' | 'highfive' | 'hop') {
    this.trick = t
    this.trickT = t === 'sit' ? 2.2 : 1.4
  }
  get spinning() {
    return this.spin > 0
  }

  animate(dt: number, reduced: boolean) {
    this.phase += dt * (this.moving ? 14 : 4)
    if (this.spin > 0) {
      this.spin -= dt
      this.group.rotation.y += dt * 14
      this.group.position.y = Math.abs(Math.sin(this.spin * 10)) * 0.12
    } else this.group.position.y = 0
    this.group.rotation.x = 0
    this.group.scale.y = 1
    if (this.trickT > 0) {
      this.trickT -= dt
      if (this.trick === 'sit') this.group.scale.y = 0.82
      if (this.trick === 'highfive') this.group.rotation.x = -0.65
      if (this.trick === 'hop') this.group.position.y = Math.abs(Math.sin(this.trickT * 9)) * 0.25
    }
    const s = reduced ? 0 : Math.sin(this.phase)
    this.legs.forEach((l, i) => (l.rotation.x = this.moving ? (i === 0 || i === 3 ? s : -s) * 0.6 : 0))
    this.tail.rotation.z = reduced ? 0 : Math.sin(this.phase * 1.5) * 0.4
  }
}

/** Sleepy Cat: a white loaf on the café counter. One eye opens when disturbed. */
export class Cat {
  group = new THREE.Group()
  private open: THREE.Mesh
  private closed: THREE.Mesh
  private body: THREE.Mesh
  private t = 0

  constructor(scene: THREE.Scene) {
    const white = '#FFFFFF'
    const g = this.group
    this.body = block(g, 0.5, 0.26, 0.34, white, 0, 0.13, 0)
    block(g, 0.26, 0.22, 0.24, white, 0.2, 0.3, 0.02) // head
    block(g, 0.06, 0.08, 0.05, white, 0.13, 0.44, 0.02)
    block(g, 0.06, 0.08, 0.05, white, 0.27, 0.44, 0.02)
    block(g, 0.04, 0.04, 0.02, '#F2B8C6', 0.2, 0.27, 0.15) // nose
    block(g, 0.06, 0.015, 0.02, '#9C95A3', 0.14, 0.32, 0.15) // left eye, always asleep
    this.closed = block(g, 0.06, 0.015, 0.02, '#9C95A3', 0.26, 0.32, 0.15)
    this.open = block(g, 0.05, 0.06, 0.02, PAL.ink, 0.26, 0.32, 0.15)
    this.open.visible = false
    block(g, 0.3, 0.08, 0.08, white, -0.18, 0.06, 0.15) // tail wrapped in front
    scene.add(g)
  }

  place(x: number, z: number) {
    this.group.position.set(x, 0, z)
  }

  get position() {
    return this.group.position
  }

  animate(dt: number, eyeOpen: boolean, reduced: boolean) {
    this.t += dt
    this.open.visible = eyeOpen
    this.closed.visible = !eyeOpen
    this.body.scale.y = 0.26 * (1 + (reduced ? 0 : Math.sin(this.t * 2) * 0.05))
  }
}
