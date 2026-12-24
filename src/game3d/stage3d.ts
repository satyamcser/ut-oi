// Our Little World moments as small 3D dioramas: the two 3D characters act
// out an accepted (or previewed) moment in one of the five places. Purely a
// way of drawing — invitations, consent and saving are unchanged.
import * as THREE from 'three'
import type { Role } from '../content/ids'
import type { MomentType, SceneId } from '../content/moments'
import type { AvatarConfig } from '../models/types'
import { Husky, Person } from './figures'

export interface StagePlay {
  type: MomentType
  variant: string
  fromRole: Role
}

export interface Stage3D {
  setPlay(p: StagePlay | null, simba: boolean): void
  resize(w: number, h: number): void
  destroy(): void
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export function createStage3d(host: HTMLElement, opts: { scene: SceneId; avatars: Record<Role, AvatarConfig>; reduced: boolean; light?: boolean }): Stage3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(opts.light ? 1 : Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(host.clientWidth || 320, host.clientHeight || 180)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.className = 'lw-canvas3d'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, (host.clientWidth || 320) / (host.clientHeight || 180), 0.1, 60)
  camera.position.set(0, 1.55, 4.7)
  camera.lookAt(0, 0.85, 0)
  const hemi = new THREE.HemisphereLight('#FCE3D0', '#3E4A78', 1.2)
  const sun = new THREE.DirectionalLight('#FFE2BC', 1.4)
  sun.position.set(-3, 6, 4)
  sun.castShadow = !opts.light
  sun.shadow.mapSize.set(512, 512)
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 20 })
  scene.add(hemi, sun)

  // ---- tiny builders
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const sphere = new THREE.SphereGeometry(1, 12, 10)
  const ico = new THREE.IcosahedronGeometry(1, 0)
  const mats = new Map<string, THREE.Material>()
  const std = (c: string) => {
    const k = 's' + c
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }))
    return mats.get(k)!
  }
  const glow = (c: string) => {
    const k = 'g' + c
    if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color: c }))
    return mats.get(k)!
  }
  const box = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, c: string, shadow = true) => {
    const b = new THREE.Mesh(unit, std(c))
    b.scale.set(w, h, d)
    b.position.set(x, y, z)
    b.castShadow = shadow
    b.receiveShadow = true
    parent.add(b)
    return b
  }
  const ball = (parent: THREE.Object3D, x: number, y: number, z: number, r: number, c: string) => {
    const b = new THREE.Mesh(sphere, glow(c))
    b.scale.setScalar(r)
    b.position.set(x, y, z)
    parent.add(b)
    return b
  }
  const tree = (parent: THREE.Object3D, x: number, z: number, s = 1) => {
    box(parent, x, 0, z, 0.14 * s, 0.8 * s, 0.14 * s, '#5D4235')
    const c = new THREE.Mesh(ico, std(['#5E7D5F', '#6B8F6C', '#55755A'][Math.abs(Math.round(x * 3)) % 3]))
    c.scale.setScalar(0.55 * s)
    c.position.set(x, 1.05 * s, z)
    c.castShadow = true
    parent.add(c)
  }
  const textTexture = (lines: string[], bg: string, fg: string) => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 96
    const g = c.getContext('2d')!
    g.fillStyle = bg
    g.fillRect(0, 0, 256, 96)
    g.fillStyle = fg
    g.font = '22px monospace'
    lines.forEach((l, i) => g.fillText(l, 14, 36 + i * 32))
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }

  // ---- the set for this place
  const world = new THREE.Group()
  const scroll = new THREE.Group() // things that slide by while walking
  world.add(scroll)
  scene.add(world)
  let skyA = new THREE.Color('#F2B8A0')
  let skyB = skyA.clone() // colour at the end of a sunset
  let sunBall: THREE.Mesh | null = null
  let plane: THREE.Group | null = null
  const fireflies: THREE.Mesh[] = []
  let rain: THREE.LineSegments | null = null
  const ground = (c: string) => box(world, 0, -0.2, -2, 16, 0.2, 10, c, false)

  switch (opts.scene) {
    case 'riverside': {
      ground('#8DA67E')
      box(world, 0, -0.01, 0.1, 16, 0.02, 1.6, '#D8C3A0', false)
      box(world, 0, -0.12, -2.6, 16, 0.1, 2.4, '#6F86B5', false)
      box(world, 0, -0.1, -5.2, 16, 0.3, 2.4, '#5B5577', false)
      for (let i = 0; i < 9; i++) box(world, -6 + i * 1.5, 0, -5.4, 0.8, 0.8 + ((i * 7) % 5) * 0.25, 0.6, '#4A4563', false)
      sunBall = ball(world, 2.6, 1.9, -8, 0.7, '#FCE3A8')
      for (let i = 0; i < 12; i++) {
        const x = -8 + i * 1.6
        if (i % 2) tree(scroll, x, -1.1, 0.9)
        else {
          box(scroll, x, 0, -0.9, 0.08, 1.7, 0.08, '#2B2230')
          ball(scroll, x, 1.75, -0.9, 0.1, '#FFD27A')
        }
      }
      box(world, 0, 0.35, -0.75, 1.3, 0.08, 0.4, '#7B5A47') // bench
      box(world, 0, 0.35, -0.95, 1.3, 0.4, 0.06, '#7B5A47')
      skyA = new THREE.Color('#F2B8A0')
      skyB = new THREE.Color('#C8687A')
      break
    }
    case 'cafe': {
      ground('#A06F52')
      box(world, 0, 0, -1.8, 10, 3, 0.2, '#F3E3C7', false)
      box(world, 0, 0, -1.68, 10, 0.7, 0.04, '#C98F6B', false)
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0), glow('#2E3A63'))
      win.position.set(0.9, 1.75, -1.68)
      world.add(win)
      ball(world, 1.25, 2.05, -1.66, 0.11, '#F9F1DF')
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.75), new THREE.MeshBasicMaterial({ map: textTexture(['MENU · chay', 'phở chay', 'cà phê sữa đá'], '#2F3B33', '#F9F1DF') }))
      board.position.set(-1.4, 1.7, -1.68)
      world.add(board)
      for (let i = 0; i < 9; i++) ball(world, -2.4 + i * 0.6, 2.45 - Math.sin((i / 8) * Math.PI) * 0.18, -1.2, 0.06, i % 2 ? '#DA887C' : '#FFD27A')
      box(world, 0, 0, -0.3, 0.1, 0.72, 0.1, '#5D4235')
      box(world, 0, 0.72, -0.3, 0.75, 0.06, 0.55, '#7B5A47')
      box(world, -0.15, 0.78, -0.3, 0.12, 0.16, 0.12, '#F9F1DF')
      box(world, 0.15, 0.78, -0.3, 0.12, 0.16, 0.12, '#779A7A')
      skyA = skyB = new THREE.Color('#3B2E33')
      break
    }
    case 'lanterns': {
      ground('#2F4A3A')
      box(world, 0, -0.01, 0.1, 16, 0.02, 1.4, '#4A4560', false)
      for (let i = 0; i < 11; i++) {
        const x = -5 + i
        ball(world, x, 2.15 - (i % 2) * 0.12, -0.9, 0.15, ['#DA887C', '#FFD27A', '#B7A9CC'][i % 3])
      }
      for (let i = 0; i < 40; i++) box(world, -6 + ((i * 37) % 120) / 10, 0, -1.2 - ((i * 13) % 30) / 10, 0.08, 0.14, 0.08, ['#F2B8C6', '#F9F1DF', '#EAA84C', '#DA887C'][i % 4], false)
      for (let i = 0; i < 4; i++) tree(world, -4 + i * 2.7, -3.2, 1.1)
      for (let i = 0; i < 8; i++) fireflies.push(ball(world, -3 + i * 0.85, 0.8 + (i % 3) * 0.4, -0.8 - (i % 2), 0.035, '#F9E79F'))
      hemi.intensity = 0.7
      sun.intensity = 0.5
      sun.color.set('#9FB0E0')
      skyA = skyB = new THREE.Color('#1F2747')
      break
    }
    case 'bookshop': {
      ground('#6B4A3A')
      box(world, 0, 0, -1.8, 10, 3, 0.2, '#4A3A35', false)
      for (let row = 0; row < 4; row++) {
        box(world, -1.6, 0.3 + row * 0.6, -1.55, 3.4, 0.05, 0.3, '#2E2220', false)
        for (let i = 0; i < 16; i++) {
          const h = 0.32 + ((i * 7 + row * 3) % 5) * 0.04
          box(world, -3.2 + i * 0.2, 0.35 + row * 0.6, -1.55, 0.16, h, 0.24, ['#DA887C', '#779A7A', '#EAA84C', '#B7A9CC', '#9C6B54', '#F9F1DF', '#5E7DA6'][(i + row * 2) % 7], false)
        }
      }
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.4), glow('#3A4870'))
      win.position.set(1.7, 1.6, -1.68)
      world.add(win)
      const pts: number[] = []
      for (let i = 0; i < 40; i++) {
        const x = 1.0 + Math.random() * 1.4
        const y = 0.95 + Math.random() * 1.3
        pts.push(x, y, -1.66, x - 0.02, y + 0.12, -1.66)
      }
      const rg = new THREE.BufferGeometry()
      rg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#B9C7E6' }))
      world.add(rain)
      box(world, -1.7, 0, -0.6, 0.7, 0.45, 0.6, '#779A7A')
      box(world, 1.7, 0, -0.6, 0.7, 0.45, 0.6, '#B7A9CC')
      box(world, 0, -0.005, 0, 3.4, 0.01, 1.3, '#A0535A', false)
      ball(world, 0.6, 1.5, -1.2, 0.12, '#FFD27A')
      skyA = skyB = new THREE.Color('#2A201E')
      hemi.intensity = 0.95
      break
    }
    case 'airport': {
      ground('#D9D2C6')
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.6), new THREE.MeshBasicMaterial({ color: '#B9CFE6' }))
      glass.position.set(0, 1.45, -2)
      world.add(glass)
      const dusk = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.0), new THREE.MeshBasicMaterial({ color: '#F2C6A8' }))
      dusk.position.set(0, 0.6, -1.99)
      world.add(dusk)
      for (let i = 0; i < 6; i++) box(world, -5 + i * 2, 0, -1.95, 0.08, 2.8, 0.08, '#5B6478', false)
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.52), new THREE.MeshBasicMaterial({ map: textTexture(['HAN ✈ ICN  ON TIME', 'SAME SKY · ALWAYS'], '#232A3E', '#EAA84C') }))
      board.position.set(-1.6, 2.45, -1.9)
      world.add(board)
      for (let i = 0; i < 4; i++) {
        box(world, -0.9 + i * 0.6, 0.38, -1.0, 0.5, 0.08, 0.45, '#5E7DA6')
        box(world, -0.9 + i * 0.6, 0.38, -1.2, 0.5, 0.45, 0.06, '#5E7DA6')
        box(world, -0.9 + i * 0.6, 0, -1.0, 0.06, 0.38, 0.06, '#3B4A68')
      }
      plane = new THREE.Group()
      box(plane, 0, 0, 0, 0.9, 0.16, 0.16, '#FFFAF0')
      box(plane, 0.05, 0.02, 0, 0.22, 0.04, 0.9, '#FFFAF0')
      box(plane, -0.4, 0.1, 0, 0.12, 0.2, 0.04, '#DA887C')
      plane.position.set(-6, 2.2, -3)
      world.add(plane)
      skyA = skyB = new THREE.Color('#B9CFE6')
      break
    }
  }
  scene.background = skyA.clone()

  // ---- the two of you (+ Simba, who crashes the silly dance)
  const people: Record<Role, Person> = { satyam: new Person(scene, opts.avatars.satyam, 'satyam'), ut: new Person(scene, opts.avatars.ut, 'ut') }
  const simba = new Husky(scene)
  simba.setVisible(false)

  let play: StagePlay | null = null
  let simbaRun = false
  let t = 0
  const reset = () => {
    for (const r of ['satyam', 'ut'] as Role[]) {
      const p = people[r]
      p.faceAngle = null
      p.facing = 0
      p.armsForward = p.armsUp = p.lean = p.sway = p.lift = 0
      p.walking = false
    }
    scroll.position.x = 0
  }
  const faceEach = (a: Person, b: Person) => {
    a.faceAngle = Math.atan2(b.x - a.x, b.z - a.z)
    b.faceAngle = Math.atan2(a.x - b.x, a.z - b.z)
  }

  /** Choreography for each kind of moment. Time t in seconds since it started. */
  const pose = (dt: number) => {
    const S = people.satyam
    const U = people.ut
    reset()
    const type = play?.type
    const v = play?.variant
    const meet = (from: number, to: number, dur = 1.2) => from + (to - from) * ease(t / dur)
    switch (type) {
      case 'walk':
      case 'hand': {
        // side by side, staggered a little so the camera sees you both
        const gap = type === 'hand' ? 0.2 : 0.3
        S.place(-0.32, gap)
        U.place(0.32, -gap)
        S.faceAngle = U.faceAngle = Math.PI / 2
        S.walking = U.walking = true
        if (type === 'hand') {
          S.armsUp = 0.25 // inner hands reach toward each other
          U.armsUp = 0.25
        }
        scroll.position.x = -((t * 1.1) % 3.2)
        break
      }
      case 'sunset': {
        S.place(-0.32, -0.2)
        U.place(0.32, -0.2)
        S.facing = U.facing = 1
        U.lean = S.lean = 0
        break
      }
      case 'talk':
      case 'tease':
      case 'comfort':
      case 'poem': {
        S.place(-0.85, 0)
        U.place(0.85, 0)
        faceEach(S, U)
        if (type === 'tease' && t > 1.5) {
          const who = play!.fromRole === 'satyam' ? U : S
          if (v === 'outrage') who.armsUp = 0.9
          if (v === 'grin') who.lift = Math.abs(Math.sin(t * 6)) * 0.05
          if (v === 'eyeroll') who.faceAngle = (who.faceAngle ?? 0) + Math.sin(t * 2) * 0.5
        }
        if (type === 'comfort' && v === 'joke' && t > 1.5) {
          S.lift = Math.abs(Math.sin(t * 7)) * 0.04
          U.lift = Math.abs(Math.sin(t * 7 + 1)) * 0.04
        }
        break
      }
      case 'thinking': {
        S.place(-2.3, 0)
        U.place(2.3, 0)
        S.facing = U.facing = 0
        break
      }
      case 'hug': {
        const x = meet(0.85, 0.27)
        S.place(-x, 0)
        U.place(x, 0)
        faceEach(S, U)
        S.armsForward = U.armsForward = t > 0.9 ? 1.25 : 0
        S.lift = U.lift = 0
        break
      }
      case 'dance': {
        if (v === 'silly') {
          S.place(-0.55, 0)
          U.place(0.55, 0)
          S.facing = U.facing = 0
          S.lift = Math.abs(Math.sin(t * 6)) * 0.16
          U.lift = Math.abs(Math.sin(t * 6 + Math.PI / 2)) * 0.16
          S.armsUp = 1.1 + Math.sin(t * 6) * 0.5
          U.armsUp = 1.1 + Math.cos(t * 6) * 0.5
          S.sway = Math.sin(t * 3) * 0.2
          U.sway = -Math.sin(t * 3) * 0.2
        } else {
          const r = meet(0.85, 0.36)
          const a = t * 0.7
          S.place(-r * Math.cos(a), r * Math.sin(a))
          U.place(r * Math.cos(a), -r * Math.sin(a))
          faceEach(S, U)
          S.armsForward = U.armsForward = t > 1 ? 0.7 : 0
          S.sway = Math.sin(t * 2) * 0.1
          U.sway = Math.sin(t * 2) * 0.1
        }
        break
      }
      case 'kiss': {
        const x = meet(0.85, v === 'forehead' ? 0.42 : 0.45, 1.6)
        S.place(-x, 0)
        U.place(x, 0)
        faceEach(S, U)
        const lean = ease((t - 1.6) / 0.8)
        if (v === 'forehead') {
          S.lean = 0.22 * lean
          U.lean = 0.05 * lean
        } else {
          S.lean = 0.16 * lean
          U.lean = 0.16 * lean
        }
        break
      }
      default: {
        S.place(-0.9, 0)
        U.place(0.9, 0)
        S.facing = U.facing = 0
      }
    }
    S.animate(dt, opts.reduced)
    U.animate(dt, opts.reduced)

    // Simba runs through the silly dance (and when called)
    const simbaOn = simbaRun || (type === 'dance' && v === 'silly')
    simba.setVisible(simbaOn)
    if (simbaOn) {
      const x = -5 + ((t * 2.6) % 10)
      simba.place(x, -0.75, 1, 0)
      simba.moving = true
      simba.animate(dt, opts.reduced)
    }

    // sky + set animation
    if (sunBall) {
      const k = type === 'sunset' ? ease(t / 7) : 0
      sunBall.position.y = 1.9 - k * 1.2
      ;(scene.background as THREE.Color).copy(skyA).lerp(skyB, k)
    }
    if (plane) {
      const px = -6 + ((t * (type === 'thinking' ? 2.2 : 1.2)) % 12)
      plane.position.set(px, 2.2 + Math.sin(t * 0.8) * 0.1, -3)
    }
    fireflies.forEach((f, i) => {
      f.position.y = 0.8 + (i % 3) * 0.4 + Math.sin(t * 1.5 + i) * 0.15
    })
    if (rain) {
      const pos = rain.geometry.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i += 2) {
        let y = pos.getY(i) - dt * 1.6
        if (y < 0.95) y = 2.2
        pos.setY(i, y)
        pos.setY(i + 1, y + 0.12)
      }
      pos.needsUpdate = true
    }
  }

  let raf = 0
  let last = performance.now()
  let dirty = true
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (document.hidden) return
    if (opts.reduced) {
      // a still picture: settle on the final pose, draw only when something changes
      if (!dirty) return
      dirty = false
      t = 3
      for (let i = 0; i < 30; i++) pose(0.1)
    } else {
      t += dt
      pose(dt)
    }
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(tick)

  return {
    setPlay(p, s) {
      play = p
      simbaRun = s
      t = 0
      dirty = true
    },
    resize(w, h) {
      if (w <= 0 || h <= 0) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      dirty = true
    },
    destroy() {
      cancelAnimationFrame(raf)
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          const mm = m.material as THREE.MeshBasicMaterial
          mm.map?.dispose()
        }
        if ((o as THREE.LineSegments).isLineSegments) {
          ;(o as THREE.LineSegments).geometry.dispose()
          ;((o as THREE.LineSegments).material as THREE.Material).dispose()
        }
      })
      ;[unit, sphere, ico].forEach((g) => g.dispose())
      mats.forEach((m) => m.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
