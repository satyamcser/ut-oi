// The 3D characters: sculpted parts (see models.ts) put together from the same
// avatar choices as the pixel art, and moved by hand-written animation.
import * as THREE from 'three'
import { isChristmas } from '../content/festivals'
import type { Role } from '../content/ids'
import type { AvatarConfig } from '../models/types'
import { HAIRS, SKINS } from '../game/art/pixels'
import { addPart } from './models'

const FACING_ANGLE = [0, Math.PI, Math.PI / 2, -Math.PI / 2] // down(+z), up(-z), right(+x), left(-x)
const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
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
    const stubble = `#${new THREE.Color(skin).lerp(new THREE.Color(hair), 0.25).getHexString()}`
    const tint = { skin, hair, stubble }
    const outfit = cfg.outfit === 'aodai' ? `aodai_${role}` : role === 'ut' ? 'dress' : 'hoodie'
    const arm = outfit === 'dress' ? 'arm_bare' : `arm_${outfit}`
    const leg = outfit === 'dress' ? 'leg_bare' : outfit === 'hoodie' ? 'leg_pants' : `leg_${outfit}`
    const hairstyle = cfg.hair === 0 && role === 'satyam' ? 'slick' : ['short', 'long', 'bob', 'bun'][cfg.hair]
    const hat = cfg.accessory === 1 ? 'nonla' : isChristmas() ? 'santa' : null
    const extra = cfg.accessory === 2 ? 'pawpin' : cfg.accessory === 3 ? 'flower' : null

    this.group.add(this.body)
    for (const part of ['head', `face_${role}`, `hair_${hairstyle}`, outfit, hat, extra]) if (part) addPart(this.body, `body_${part}`, tint)
    // legs swing from the hip, arms from the shoulder
    for (const [limb, part, x, y] of [[this.legL, leg, -0.085, 0.47], [this.legR, leg, 0.085, 0.47], [this.armL, arm, -0.2, 0.88], [this.armR, arm, 0.2, 0.88]] as [THREE.Group, string, number, number][]) {
      limb.position.set(x, y, 0)
      addPart(limb, part, tint)
      this.body.add(limb)
    }
    if (outfit === 'aodai_ut') addPart(this.armR, 'arm_lotus') // a lotus in hand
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
  private tail = new THREE.Group()
  private phase = 0
  private spin = 0

  constructor(scene: THREE.Scene) {
    const g = this.group
    addPart(g, 'simba_body')
    if (isChristmas()) addPart(g, 'simba_scarf')
    this.tail.position.set(0, 0.5, -0.3)
    addPart(this.tail, 'simba_tail')
    g.add(this.tail)
    for (const [x, z] of [[-0.1, 0.2], [0.1, 0.2], [-0.1, -0.2], [0.1, -0.2]]) {
      const leg = new THREE.Group()
      leg.position.set(x, 0.3, z)
      addPart(leg, 'simba_leg')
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
  private open: THREE.Object3D
  private closed: THREE.Object3D
  private body: THREE.Object3D
  private t = 0

  constructor(scene: THREE.Scene) {
    const g = this.group
    this.body = addPart(g, 'cat_body')
    addPart(g, 'cat_head') // the left eye is always asleep
    this.closed = addPart(g, 'cat_eye_shut')
    this.open = addPart(g, 'cat_eye_open')
    this.open.visible = false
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
    this.body.scale.y = 1 + (reduced ? 0 : Math.sin(this.t * 2) * 0.05)
  }
}
