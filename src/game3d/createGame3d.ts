// "Cozy 3D" street. A second renderer for the same little world: it reads the
// same map data, speaks the same bus events and sends positions in the same
// coordinates as the 2D Phaser game — so data, presence and panels are shared
// and nothing in the database changes.
//
// Units: 1 world unit = 1 tile. A character at 2D pixel (px, py) stands at
// x = px / 16, z = py / 16 (feet). North on the map is -z, the camera looks north.
import * as THREE from 'three'
import type { PieceId, Role, ZoneId } from '../content/ids'
import type { AvatarConfig } from '../models/types'
import { SKINS, T } from '../game/art/pixels'
import { bus, typingInForm } from '../game/bus'
import { buildHanoiMap, DAILY_SPOTS, type HanoiMap, type SpotDef } from '../game/map/hanoiMap'
import { facingOf, findPath, type Pt } from '../game/systems/movement'
import { Cat, Husky, Person } from './figures'
import type { CameraView } from '../hooks/useSettings'
import { addPart, disposeTints } from './models'
import { rainyDay, skyAt } from './sky'
import { createPaw3d, type Paw3D } from './pawprints3d'
import { textSprite } from './util'
import { dailyProps } from '../content/daily'
import { festivalAt, isChristmas, type FestivalId } from '../content/festivals'
import { addFestival, type FestivalDecor } from './festival3d'

export interface Game3DData {
  avatar: AvatarConfig
  role: Role
  other: { cfg: AvatarConfig; role: Role } | null
  pieces: PieceId[]
  reduced: boolean
  firstVisit: boolean
  chapter: number
  quality: 'auto' | 'light' | 'pretty'
  camera: CameraView
}

export interface Game3D {
  destroy(): void
  resize(w: number, h: number): void
  /** The pawprint investigation, in 3D. Emits the same bus events as the 2D scene. */
  startPawprints(d: { role: Role; reduced: boolean }): void
  /** A picture of the current view (PNG data URL) for the photo booth. */
  snapshot(): string
  endPawprints(): void
}

const SPEED = 4.2 // tiles per second
const REACH = 1.4 // tiles

const C = {
  grass: '#779A7A',
  grassDark: '#5E7D5F',
  pave: '#E6D8BE',
  road: '#4A4560',
  water: '#6F86B5',
  court: '#D8C3A0',
  wood: '#7B5A47',
  woodDark: '#5D4235',
  cream: '#F3E3C7',
  yellow: '#F2CF7A',
  lav: '#B7A9CC',
  roof: '#B85C4A',
  roofBack: '#9C4A3A',
  coral: '#DA887C',
  red: '#D9534F',
  amber: '#EAA84C',
  navy: '#323E64',
  ink: '#2B2230',
}

// ------------------------------------------------------------------ the game

export function createGame3d(host: HTMLElement, data: Game3DData): Game3D {
  const map: HanoiMap = buildHanoiMap()
  const W = map.tiles[0].length
  const H = map.tiles.length
  let reduced = data.reduced
  let paused = false

  // ---- renderer, scene, camera, light
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(host.clientWidth || 360, host.clientHeight || 640)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.className = 'canvas-3d'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const sky = new THREE.Color('#E9B9A2')
  scene.background = sky
  scene.fog = new THREE.Fog(sky, 20, 42)

  const camera = new THREE.PerspectiveCamera(40, (host.clientWidth || 360) / (host.clientHeight || 640), 0.1, 120)
  const hemi = new THREE.HemisphereLight('#FCE3D0', '#3E4A78', 1.25)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight('#FFD9A8', 1.6)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -16
  sun.shadow.camera.right = 16
  sun.shadow.camera.top = 16
  sun.shadow.camera.bottom = -16
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 60
  sun.shadow.bias = -0.0008
  scene.add(sun, sun.target)

  const disposables: { dispose(): void }[] = []
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x)

  // ---- floor: one instanced box per tile
  const floorGeo = track(new THREE.BoxGeometry(1.003, 0.2, 1.003))
  const floorMat = track(new THREE.MeshStandardMaterial({ roughness: 0.95 }))
  const floor = new THREE.InstancedMesh(floorGeo, floorMat, W * H)
  floor.receiveShadow = true
  const m4 = new THREE.Matrix4()
  const col = new THREE.Color()
  const xmas = isChristmas() // snow on the lawns, roofs and trees
  const floorColor = (id: number): string => {
    switch (id) {
      case T.ROAD:
      case T.ROAD_DASH:
        return C.road
      case T.COURT:
      case T.PETHOUSE:
      case T.TREATBOX:
        return C.court
      case T.LEAVES:
        return '#D8C9A6'
      case T.BRIDGE:
        return '#9C6B54'
      case T.GRASS:
      case T.GRASS_FLOWER:
      case T.TREE:
      case T.FENCE:
        if (xmas) return Math.random() < 0.25 ? '#F0F5FB' : '#F8FBFF'
        return (id === T.GRASS || id === T.GRASS_FLOWER) && Math.random() < 0.25 ? '#7FA382' : C.grass
      default:
        return C.pave
    }
  }
  const waterTiles: Pt[] = []
  let fi = 0
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const id = map.tiles[y][x]
      if (id === T.WATER) {
        waterTiles.push({ x, y })
        continue
      }
      m4.makeTranslation(x + 0.5, id === T.BRIDGE ? 0.02 : -0.1, y + 0.5)
      floor.setMatrixAt(fi, m4)
      floor.setColorAt(fi++, col.set(floorColor(id)))
    }
  floor.count = fi
  scene.add(floor)
  // the land beyond the map, for the street-level cameras
  const beyond = new THREE.Mesh(track(new THREE.PlaneGeometry(240, 240).rotateX(-Math.PI / 2)), track(new THREE.MeshStandardMaterial({ color: xmas ? '#EAF1F8' : C.grass, roughness: 1 })))
  beyond.position.set(W / 2, -0.5, H / 2)
  scene.add(beyond)

  // water: a little lower, glossy, gently shimmering
  const waterMat = track(new THREE.MeshStandardMaterial({ color: C.water, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.9, emissive: '#3B5A8C', emissiveIntensity: 0.25 }))
  const waterGeo = track(new THREE.BoxGeometry(1, 0.1, 1))
  const water = new THREE.InstancedMesh(waterGeo, waterMat, Math.max(1, waterTiles.length))
  waterTiles.forEach((p, i) => water.setMatrixAt(i, m4.makeTranslation(p.x + 0.5, -0.22, p.y + 0.5)))
  water.count = waterTiles.length
  water.receiveShadow = true
  scene.add(water)

  // ---- everything solid: one instanced unit box (base at y = 0), scaled per piece
  const boxes: { x: number; y: number; z: number; w: number; h: number; d: number; c: string }[] = []
  const box = (x: number, z: number, w: number, h: number, d: number, c: string, y = 0) => {
    boxes.push({ x, y, z, w, h, d, c })
    if (xmas && (c === C.roof || c === C.roofBack)) boxes.push({ x, y: y + h, z, w: w + 0.02, h: 0.09, d: d + 0.02, c: '#F2F6FA' })
  }
  const glows: { x: number; y: number; z: number; s: number; c: string }[] = []
  const windows: { x: number; z: number; w: number; h: number; y: number; c: string; turn?: number }[] = []
  const trees: { x: number; z: number; s: number }[] = []
  const blossoms: { x: number; z: number; c: string }[] = []
  const gateMeshes = new Map<number, THREE.Group>()

  const wallColor = (id: number) =>
    id === T.WALL_YELLOW || id === T.WINDOW_YELLOW ? C.yellow : id === T.WALL_LAV || id === T.WINDOW_LAV ? C.lav : C.cream
  const tileAt = (x: number, y: number) => map.tiles[y]?.[x] ?? T.GRASS
  const isWall = (id: number) => ([T.WALL_CREAM, T.WALL_YELLOW, T.WALL_LAV, T.WINDOW_CREAM, T.WINDOW_YELLOW, T.WINDOW_LAV, T.DOOR] as number[]).includes(id)
  const isBuilding = (id: number) => isWall(id) || id === T.ROOF || id === T.EAVE

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const id = map.tiles[y][x]
      const cx = x + 0.5
      const cz = y + 0.5
      if (isBuilding(id) && (x + y) % 2 === 0) {
        // windows on the sides and backs too
        const side = { w: 0.5, h: 0.62, y: 1.3, c: '#F5DFA4' }
        if (!isBuilding(tileAt(x - 1, y))) windows.push({ x: x - 0.015, z: cz, turn: -Math.PI / 2, ...side })
        if (!isBuilding(tileAt(x + 1, y))) windows.push({ x: x + 1.015, z: cz, turn: Math.PI / 2, ...side })
        if (!isBuilding(tileAt(x, y - 1))) windows.push({ x: cx, z: y - 0.015, turn: Math.PI, ...side })
      }
      switch (id) {
        case T.WALL_CREAM:
        case T.WALL_YELLOW:
        case T.WALL_LAV:
        case T.WINDOW_CREAM:
        case T.WINDOW_YELLOW:
        case T.WINDOW_LAV: {
          const front = !isWall(tileAt(x, y + 1))
          if (front) {
            box(cx, cz, 1, 2.4, 1, wallColor(id))
            box(cx, cz + 0.06, 1.04, 0.14, 1.0, C.roof, 2.4) // a little eave over the facade
          } else {
            const depth = [1, 2, 3, 4, 5, 6].filter((k) => isWall(tileAt(x, y + k))).length
            box(cx, cz, 1, 2.4, 1, wallColor(id))
            box(cx, cz, 1.02, 0.35 + depth * 0.32, 1.02, C.roof, 2.4)
          }
          if (front && (id === T.WINDOW_CREAM || id === T.WINDOW_YELLOW || id === T.WINDOW_LAV)) {
            windows.push({ x: cx, z: y + 1.004, w: 0.56, h: 0.62, y: 1.3, c: '#F5DFA4' })
            box(cx - 0.36, y + 1.02, 0.12, 0.66, 0.04, C.woodDark, 0.98)
            box(cx + 0.36, y + 1.02, 0.12, 0.66, 0.04, C.woodDark, 0.98)
          }
          break
        }
        case T.DOOR: {
          const left = tileAt(x - 1, y)
          box(cx, cz, 1, 2.4, 1, isWall(left) ? wallColor(left) : C.cream)
          box(cx, y + 1.03, 0.56, 1.0, 0.06, C.woodDark)
          box(cx, cz + 0.06, 1.04, 0.14, 1.0, C.roof, 2.4)
          glows.push({ x: cx, y: 1.15, z: y + 1.1, s: 0.07, c: '#F5DFA4' })
          break
        }
        case T.EAVE:
        case T.ROOF: {
          // the roof keeps rising toward the back of the building
          let k = 1
          while (k < 12 && tileAt(x, y + k) !== T.GRASS && !([T.PAVE, T.ROAD] as number[]).includes(tileAt(x, y + k)) && (isWall(tileAt(x, y + k)) || tileAt(x, y + k) === T.EAVE || tileAt(x, y + k) === T.ROOF)) k++
          let front = y
          while (tileAt(x, front) === T.EAVE || tileAt(x, front) === T.ROOF) front++
          box(cx, cz, 1, 2.4, 1, wallColor(tileAt(x, front)))
          box(cx, cz, 1.02, 0.35 + (k - 1) * 0.32, 1.02, id === T.ROOF && tileAt(x, y - 1) !== T.ROOF ? C.roofBack : C.roof, 2.4)
          break
        }
        case T.AWNING:
          box(cx, y + 0.7, 1, 0.12, 0.7, x % 2 ? C.coral : '#FFFAF0', 1.75)
          break
        case T.TREE:
          trees.push({ x: cx, z: cz, s: 0.85 + ((x * 7 + y * 13) % 5) * 0.06 })
          break
        case T.FENCE:
          box(cx, cz, 0.14, 0.75, 0.14, C.wood)
          box(cx, cz, 1, 0.1, 0.08, C.wood, 0.5)
          box(cx, cz, 1, 0.1, 0.08, C.wood, 0.25)
          break
        case T.PLANTER:
          box(cx, cz, 0.6, 0.45, 0.6, '#C46A4F')
          trees.push({ x: cx, z: cz, s: 0.45 })
          break
        case T.STOOL:
          box(cx, cz, 0.42, 0.42, 0.42, C.red)
          break
        case T.TABLE:
          box(cx, cz, 0.12, 0.6, 0.12, C.woodDark)
          box(cx, cz, 0.8, 0.08, 0.8, C.wood, 0.6)
          break
        case T.LANTERN_POST:
          box(cx, cz, 0.1, 1.9, 0.1, C.ink)
          box(cx, cz, 0.3, 0.3, 0.3, C.amber, 1.9)
          glows.push({ x: cx, y: 2.05, z: cz, s: 0.16, c: '#FFE3A0' })
          break
        case T.BENCH:
          box(cx, cz + 0.1, 0.95, 0.12, 0.42, C.wood, 0.4)
          box(cx, cz + 0.28, 0.95, 0.42, 0.08, C.wood, 0.4)
          box(cx - 0.35, cz + 0.1, 0.08, 0.4, 0.4, C.woodDark)
          box(cx + 0.35, cz + 0.1, 0.08, 0.4, 0.4, C.woodDark)
          break
        case T.PETHOUSE:
          box(cx, cz, 0.8, 0.65, 0.8, C.amber)
          box(cx, cz, 0.9, 0.25, 0.9, C.coral, 0.65)
          box(cx, cz + 0.41, 0.3, 0.35, 0.02, C.ink)
          break
        case T.STAIRS:
          for (let i = 0; i < 4; i++) box(cx, y + 0.125 + i * 0.25, 0.9, 0.3 + i * 0.5, 0.25, '#C9B79A')
          break
        case T.CHALKBOARD:
          box(cx, cz, 0.85, 1.05, 0.1, '#2F3B33')
          box(cx, cz, 0.95, 0.08, 0.14, C.wood, 1.05)
          break
        case T.NOTICEBOARD:
        case T.STICKY_BOARD:
          box(cx, cz, 0.1, 0.8, 0.1, C.woodDark)
          box(cx, cz, 0.95, 0.75, 0.1, '#C89B6D', 0.8)
          if (id === T.STICKY_BOARD) ['#FFE88A', '#F7B8C4', '#B8E0C8'].forEach((c2, i) => box(cx - 0.28 + i * 0.28, cz + 0.06, 0.2, 0.2, 0.02, c2, 1.05 + (i % 2) * 0.22))
          break
        case T.TREATBOX:
          box(cx, cz, 0.6, 0.45, 0.5, C.amber)
          break
        case T.BIKE:
          box(cx, cz, 0.85, 0.35, 0.12, '#5E7D5F', 0.2)
          break
        case T.SCOOTER_PARKED:
          box(cx, cz, 0.45, 0.5, 0.9, C.navy, 0.1)
          box(cx, cz - 0.35, 0.5, 0.06, 0.06, C.ink, 0.8)
          break
        case T.LEAVES:
          box(cx, cz, 0.7, 0.18, 0.6, C.amber)
          box(cx + 0.1, cz - 0.05, 0.4, 0.12, 0.35, C.coral, 0.12)
          break
        case T.POSTBOX:
          box(cx, cz, 0.12, 0.6, 0.12, C.ink)
          box(cx, cz, 0.5, 0.65, 0.42, C.red, 0.55)
          box(cx, cz + 0.22, 0.32, 0.04, 0.02, C.ink, 0.95)
          break
        case T.GATE:
          box(cx - 0.45, cz, 0.12, 1.0, 0.12, C.wood)
          box(cx + 0.45, cz, 0.12, 1.0, 0.12, C.wood)
          break
        case T.GRASS_FLOWER:
          ;[[0.25, 0.3], [0.7, 0.2], [0.4, 0.72], [0.78, 0.68]].forEach(([fx, fz], i) =>
            blossoms.push({ x: x + fx, z: y + fz, c: ['#DA887C', '#FFFAF0', '#EAA84C', '#B7A9CC'][i] }),
          )
          break
        case T.ROAD_DASH:
          box(cx, cz, 0.6, 0.02, 0.1, C.amber, 0.0)
          break
      }
    }

  // lantern gates: their own groups so they can open
  const gateMat = track(new THREE.MeshStandardMaterial({ color: C.woodDark, roughness: 0.8 }))
  const gateGlow = track(new THREE.MeshBasicMaterial({ color: '#FFD27A' }))
  const unit = track(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0))
  for (const gd of map.gates) {
    const g = new THREE.Group()
    const post = (dx: number) => {
      const p = new THREE.Mesh(unit, gateMat)
      p.scale.set(0.14, 1.5, 0.14)
      p.position.set(dx, 0, 0)
      p.castShadow = true
      g.add(p)
    }
    post(-0.45)
    post(0.45)
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(unit, gateMat)
      bar.scale.set(0.06, 1.15, 0.06)
      bar.position.set(-0.27 + i * 0.18, 0, 0)
      g.add(bar)
    }
    const top = new THREE.Mesh(unit, gateMat)
    top.scale.set(1.05, 0.12, 0.16)
    top.position.y = 1.45
    g.add(top)
    const lamp = new THREE.Mesh(unit, gateGlow)
    lamp.scale.set(0.24, 0.28, 0.24)
    lamp.position.y = 1.6
    g.add(lamp)
    g.position.set(gd.x + 0.5, 0, gd.y + 0.5)
    scene.add(g)
    gateMeshes.set(gd.chapter, g)
  }

  const solidMat = track(new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }))
  const solids = new THREE.InstancedMesh(unit, solidMat, Math.max(1, boxes.length))
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  const s3 = new THREE.Vector3()
  boxes.forEach((b, i) => {
    m4.compose(v.set(b.x, b.y, b.z), q, s3.set(b.w, b.h, b.d))
    solids.setMatrixAt(i, m4)
    solids.setColorAt(i, col.set(b.c))
  })
  solids.castShadow = true
  solids.receiveShadow = true
  scene.add(solids)

  // lit windows + lantern bulbs (unlit material = they glow)
  const winGeo = track(new THREE.PlaneGeometry(1, 1))
  const winMat = track(new THREE.MeshBasicMaterial({ color: '#FFFFFF' }))
  const wins = new THREE.InstancedMesh(winGeo, winMat, Math.max(1, windows.length))
  windows.forEach((w, i) => {
    q.setFromEuler(new THREE.Euler(0, w.turn ?? 0, 0))
    m4.compose(v.set(w.x, w.y, w.z), q, s3.set(w.w, w.h, 1))
    wins.setMatrixAt(i, m4)
    wins.setColorAt(i, col.set(w.c))
  })
  q.identity()
  scene.add(wins)
  const bulbGeo = track(new THREE.SphereGeometry(1, 10, 8))
  const bulbMat = track(new THREE.MeshBasicMaterial({ color: '#FFFFFF' }))
  const hanging = map.hangingLanterns.concat(map.gardenLanterns)
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, glows.length + hanging.length)
  glows.forEach((g, i) => {
    m4.compose(v.set(g.x, g.y, g.z), q, s3.setScalar(g.s))
    bulbs.setMatrixAt(i, m4)
    bulbs.setColorAt(i, col.set(g.c))
  })
  hanging.forEach((p, i) => {
    m4.compose(v.set(p.x, 2.55, p.y + 0.2), q, s3.set(0.17, 0.21, 0.17))
    bulbs.setMatrixAt(glows.length + i, m4)
    bulbs.setColorAt(glows.length + i, col.set(xmas ? ['#FF7A6E', '#FFD27A', '#8FE0A8', '#8EC9FF'][i % 4] : i % 3 === 0 ? '#F2A08F' : '#FFD27A'))
  })
  scene.add(bulbs)
  // lantern strings
  const strings = (pts: Pt[]) => {
    const g = track(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, 2.78, p.y + 0.2))))
    scene.add(new THREE.Line(g, track(new THREE.LineBasicMaterial({ color: C.ink }))))
  }
  strings(map.hangingLanterns)
  strings(map.gardenLanterns)

  // trees: trunk + chunky low-poly canopy
  const trunkGeo = track(new THREE.CylinderGeometry(0.09, 0.12, 1, 6).translate(0, 0.5, 0))
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: C.woodDark, roughness: 1 }))
  const canopyGeo = track(new THREE.IcosahedronGeometry(1, 0))
  const canopyMat = track(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }))
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, trees.length))
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, Math.max(1, trees.length))
  const greens = ['#5E7D5F', '#6B8F6C', '#779A7A', '#55755A']
  trees.forEach((t, i) => {
    const small = t.s < 0.6
    m4.compose(v.set(t.x, small ? 0.4 : 0, t.z), q, s3.set(1, small ? 0.1 : 0.9 * t.s, 1))
    trunks.setMatrixAt(i, m4)
    m4.compose(v.set(t.x, small ? 0.62 : 1.35 * t.s, t.z), q.setFromEuler(new THREE.Euler(0, (i * 1.3) % Math.PI, 0)), s3.setScalar(small ? 0.32 : 0.62 * t.s))
    canopies.setMatrixAt(i, m4)
    canopies.setColorAt(i, col.set(greens[i % greens.length]))
  })
  q.identity()
  trunks.castShadow = canopies.castShadow = true
  canopies.receiveShadow = true
  scene.add(trunks, canopies)

  // park flowers: a stem and a round little head
  const heads = new THREE.InstancedMesh(track(new THREE.SphereGeometry(0.075, 8, 6)), track(new THREE.MeshStandardMaterial({ roughness: 0.8 })), blossoms.length)
  const stems = new THREE.InstancedMesh(trunkGeo, track(new THREE.MeshStandardMaterial({ color: C.grassDark })), blossoms.length)
  blossoms.forEach((b, i) => {
    stems.setMatrixAt(i, m4.compose(v.set(b.x, 0, b.z), q, s3.set(0.12, 0.2, 0.12)))
    heads.setMatrixAt(i, m4.compose(v.set(b.x, 0.22, b.z), q, s3.set(1, 0.75, 1)))
    heads.setColorAt(i, col.set(b.c))
  })
  heads.castShadow = true
  scene.add(stems, heads)
  if (xmas) {
    const caps = new THREE.InstancedMesh(canopyGeo, track(new THREE.MeshStandardMaterial({ color: '#F2F6FA', roughness: 0.9, flatShading: true })), trees.length)
    trees.forEach((t, i) => {
      const r = t.s < 0.6 ? 0.32 : 0.62 * t.s
      const y = t.s < 0.6 ? 0.62 : 1.35 * t.s
      m4.compose(v.set(t.x, y + r * 0.42, t.z), q.setFromEuler(new THREE.Euler(0, (i * 1.3) % Math.PI, 0)), s3.set(r * 0.84, r * 0.68, r * 0.84))
      caps.setMatrixAt(i, m4)
    })
    q.identity()
    scene.add(caps)
  }

  // signs
  const signs = map.labels.map((l) => {
    const sp = textSprite(l.text)
    // street level: over the front door, or just above whatever the sign belongs to
    let front = Math.floor(l.ty)
    while (isBuilding(tileAt(Math.floor(l.tx), front)) || tileAt(Math.floor(l.tx), front) === T.AWNING) front++
    const onWall = front > Math.floor(l.ty)
    scene.add(sp)
    return { sp, x: l.tx, high: l.ty + 1.2, low: onWall ? front + 0.25 : l.ty + 0.9, lowY: onWall ? 2.75 : 1.9 }
  })
  const placeSigns = (top: boolean) => signs.forEach((s) => s.sp.position.set(s.x, top ? 5.2 : s.lowY, top ? s.high : s.low))

  // how tall things are, tile by tile, so the street-level cameras stay out of walls
  const tall: number[][] = map.tiles.map((row) => row.map((id) => (id === T.TREE ? 2 : 0)))
  for (const b of boxes) if (b.w >= 0.9 && b.d >= 0.9 && b.y + b.h > 1) tall[Math.floor(b.z)][Math.floor(b.x)] = Math.max(tall[Math.floor(b.z)][Math.floor(b.x)], b.y + b.h)
  for (const dx of [-1, 0, 1]) tall[map.stall.y][map.stall.x + dx] = 1.3
  const tallAt = (x: number, z: number) => tall[Math.floor(z)]?.[Math.floor(x)] ?? 0

  // ---- characters (low-poly 3D, built from the avatar choices)
  let currentAvatar = { cfg: data.avatar, role: data.role }
  const player = new Person(scene, data.avatar, data.role)
  player.place(map.start.x + 0.5, map.start.y + 0.75)
  player.facing = 1

  let other: Person | null = null
  let otherRole: Role | null = null
  let live = false
  let otherTarget: { x: number; z: number } | null = null
  let lastEmoteAt = 0
  const placeOther = (o: { cfg: AvatarConfig; role: Role } | null) => {
    other?.dispose(scene)
    other = null
    otherRole = null
    live = false
    otherTarget = null
    if (!o) return
    other = new Person(scene, o.cfg, o.role)
    otherRole = o.role
    const s = map.npcSpot[o.role]
    other.place(s.x + 0.5, s.y + 0.75)
  }
  placeOther(data.other)

  const simba = new Husky(scene)
  simba.place(23.5, 22.75)
  const cat = new Cat(scene)
  cat.place(map.catSpot.x + 0.5, map.catSpot.y + 0.75)

  // the fruit and flower corner
  const stall = new THREE.Group()
  stall.position.set(map.stall.x + 0.5, 0, map.stall.y + 0.5)
  addPart(stall, 'stall')
  const seller = addPart(stall, 'seller', { skin: SKINS[1] })
  seller.position.set(-0.55, 0, -0.45)
  scene.add(stall)

  // the small daily objects: every pixel becomes a little block
  for (const p of dailyProps()) {
    const at = DAILY_SPOTS[p.spot]
    const px = p.rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '.' ? [] : [{ x, y, c: p.colors[ch] }])))
    const blocks = new THREE.InstancedMesh(unit, track(new THREE.MeshStandardMaterial({ roughness: 0.8 })), px.length)
    px.forEach((b, i) => {
      m4.compose(v.set((b.x + 0.5 - p.rows[0].length / 2) / 16, (p.rows.length - 1 - b.y) / 16, 0), q, s3.set(1 / 16, 1 / 16, 3 / 16))
      blocks.setMatrixAt(i, m4)
      blocks.setColorAt(i, col.set(b.c))
    })
    blocks.position.set(at.x + 0.5, 0, at.y + 0.6)
    blocks.castShadow = true
    scene.add(blocks)
    map.walk[at.y][at.x] = false
    tall[at.y][at.x] = p.rows.length / 16
  }

  // postcard pieces: small spinning sparkles
  const sparkleGeo = track(new THREE.OctahedronGeometry(0.16, 0))
  const sparkleMat = track(new THREE.MeshBasicMaterial({ color: '#FFE08A' }))
  const sparkles = new Map<PieceId, THREE.Mesh>()
  const spots: (SpotDef & { x: number; z: number })[] = map.spots.map((s) => ({ ...s, x: s.tx + 0.5, z: s.ty + 0.75 }))
  for (const s of spots)
    if (s.kind === 'piece') {
      const m = new THREE.Mesh(sparkleGeo, sparkleMat)
      m.position.set(s.x, 0.55, s.z - 0.2)
      scene.add(m)
      sparkles.set(s.piece!, m)
    }
  const hidePieces = (found: PieceId[]) => sparkles.forEach((m, p) => (m.visible = !found.includes(p)))
  hidePieces(data.pieces)

  // ---- time of day (device clock) and gentle weather (same for both of you: picked by date)
  const glowTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,220,150,0.9)')
    r.addColorStop(1, 'rgba(255,200,120,0)')
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
    return track(new THREE.CanvasTexture(c))
  })()
  const haloMat = track(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }))
  for (const p of [...glows.map((g) => ({ x: g.x, y: g.y, z: g.z })), ...hanging.map((h) => ({ x: h.x, y: 2.55, z: h.y + 0.2 }))]) {
    const halo = new THREE.Sprite(haloMat)
    halo.position.set(p.x, p.y, p.z)
    halo.scale.setScalar(1.6)
    scene.add(halo)
  }
  const starGeo = track(new THREE.BufferGeometry())
  const starPos: number[] = []
  for (let i = 0; i < 260; i++) starPos.push(Math.random() * (W + 40) - 20, 18 + Math.random() * 10, Math.random() * (H + 40) - 30)
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3))
  const starMat = track(new THREE.PointsMaterial({ color: '#FFF8E8', size: 0.12, transparent: true, opacity: 0, fog: false }))
  scene.add(new THREE.Points(starGeo, starMat))

  let raining = rainyDay(new Date()) && !xmas // it snows instead
  const DROPS = 700
  const rainGeo = track(new THREE.BufferGeometry())
  const rainPos = new Float32Array(DROPS * 6)
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3))
  const rainMat = track(new THREE.LineBasicMaterial({ color: '#C9D6EE', transparent: true, opacity: 0.55 }))
  const rain = new THREE.LineSegments(rainGeo, rainMat)
  rain.frustumCulled = false
  scene.add(rain)
  const drop = (i: number, cx: number, cz: number, anyHeight: boolean) => {
    const x = cx + (Math.random() - 0.5) * 26
    const z = cz + (Math.random() - 0.5) * 26
    const y = anyHeight ? Math.random() * 12 : 10 + Math.random() * 2
    rainPos.set([x, y, z, x - 0.04, y + 0.45, z], i * 6)
  }
  for (let i = 0; i < DROPS; i++) drop(i, map.start.x, map.start.y, true)

  let hourOverride: number | null = null
  let nightNow = 0
  const applySky = () => {
    const now = new Date()
    const hour = hourOverride ?? now.getHours() + now.getMinutes() / 60
    const k = skyAt(hour)
    nightNow = k.night
    const skyCol = new THREE.Color(k.sky)
    if (raining) skyCol.lerp(new THREE.Color('#8D96A8'), 0.45)
    scene.background = skyCol
    ;(scene.fog as THREE.Fog).color.copy(skyCol)
    hemi.color.set(k.hemiSky)
    hemi.groundColor.set(k.hemiGround)
    hemi.intensity = k.hemi * (raining ? 0.85 : 1)
    sun.color.set(k.sun)
    sun.intensity = k.sunI * (raining ? 0.45 : 1)
    if (xmas) {
      // crisp winter light, so the snow stays white
      sun.color.lerp(new THREE.Color('#FFFFFF'), 0.6)
      hemi.color.lerp(new THREE.Color('#E2EEFF'), 0.7)
      hemi.intensity *= 1.25
    }
    haloMat.opacity = 0.12 + k.night * 0.75
    starMat.opacity = raining ? 0 : k.night * 0.9
    rain.visible = raining && !reduced
    winMat.color.setScalar(0.75 + k.night * 0.25)
  }
  applySky()
  let skyAtClock = 0

  // ---- festivals (by date): the street dresses itself up
  let quality: 'light' | 'pretty' = data.quality === 'light' ? 'light' : 'pretty'
  let festival: FestivalDecor | null = null
  let festivalId: FestivalId | null = null
  const setFestival = (id: FestivalId | null) => {
    if (id === festivalId) return
    festival?.dispose()
    festival = null
    festivalId = id
    map.walk[24][24] = map.walk[24][26] = id !== 'christmas' // the tree and the snowman stand here
    tall[24][24] = tall[24][26] = id === 'christmas' ? 1.5 : 0
    if (id) festival = addFestival(scene, id, quality === 'light')
  }
  setFestival(festivalAt(new Date())?.id ?? null)

  // ---- 3D detail: "light" for phones that struggle; "auto" decides from the frame rate
  const applyQuality = (q: 'light' | 'pretty') => {
    quality = q
    renderer.setPixelRatio(q === 'light' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setSize(host.clientWidth || 360, host.clientHeight || 640)
    sun.castShadow = q === 'pretty'
    rainGeo.setDrawRange(0, (q === 'light' ? 250 : DROPS) * 2)
  }
  applyQuality(quality)
  let autoQuality = data.quality === 'auto'
  let fpsFrames = 0
  let fpsTime = 0

  // ---- wishes drifting on the river (lantern postcards)
  const lanternRoot = new THREE.Group()
  scene.add(lanternRoot)
  const lanternMat = track(new THREE.MeshBasicMaterial({ color: '#FFD27A' }))
  const lanternBase = track(new THREE.MeshStandardMaterial({ color: '#DA887C', roughness: 0.8 }))
  const lanternMeshes = new Map<string, { g: THREE.Group; speed: number; phase: number }>()
  const setLanterns = (list: { id: string; text: string }[]) => {
    const keep = new Set(list.map((l) => l.id))
    for (const [id, l] of lanternMeshes)
      if (!keep.has(id)) {
        lanternRoot.remove(l.g)
        lanternMeshes.delete(id)
      }
    list.forEach((l, i) => {
      if (lanternMeshes.has(l.id)) return
      const g = new THREE.Group()
      const base = new THREE.Mesh(unit, lanternBase)
      base.scale.set(0.46, 0.1, 0.46)
      const body = new THREE.Mesh(unit, lanternMat)
      body.scale.set(0.32, 0.36, 0.32)
      body.position.y = 0.1
      const halo = new THREE.Sprite(haloMat)
      halo.position.y = 0.3
      halo.scale.setScalar(1.3)
      g.add(base, body, halo)
      const fresh = lanternMeshes.size > 0 && i === 0 // a brand-new wish starts just past the bridge
      g.position.set(fresh ? 26.5 : 6 + ((i * 7.3) % 34), -0.14, 33.2 + ((i * 1.7) % 2))
      lanternRoot.add(g)
      lanternMeshes.set(l.id, { g, speed: 0.18 + (i % 4) * 0.05, phase: i * 1.3 })
    })
  }

  // ---- camera state: from above, behind you, or through your eyes
  let view: CameraView = data.camera
  let yaw = 0 // 0 looks north (up the map), growing clockwise
  let pitch = 0.3 // positive looks down
  let lookedAt = -9 // when you last dragged the view
  let turnTo: { yaw: number; pitch: number } | null = null // first person: face what you talk to
  let tilted = false // looked down for something small; level out again on the next walk
  let settled = 0 // keep drawing until then, so a turn can finish behind a dialogue
  let dist = 4.6

  // ---- benches you can sit on (positions are shared through the normal presence x/y)
  const isBench = (tx: number, ty: number) => map.tiles[ty]?.[tx] === T.BENCH
  const placeSpotTiles = new Set(map.spots.filter((sp) => sp.kind === 'place').map((sp) => `${sp.tx},${sp.ty}`))
  const benchSpots: { id: string; label: string; x: number; z: number; tx: number; ty: number }[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (isBench(x, y) && !placeSpotTiles.has(`${x},${y}`)) benchSpots.push({ id: `sit:${x},${y}`, label: 'Sit on the bench', x: x + 0.5, z: y + 0.75, tx: x, ty: y })
  let seatedFrom: Pt | null = null
  const sitOn = (tx: number, ty: number) => {
    const below = map.walk[ty + 1]?.[tx] ? { x: tx, y: ty + 1 } : { x: Math.floor(player.x), y: Math.floor(player.z - 3 / 16) }
    seatedFrom = below
    path = []
    player.place(tx + 0.5, ty + 0.55)
    player.facing = 0
    player.faceAngle = null
    player.seated = true
    if (view === 'eyes') yaw = Math.PI // enjoy the view
  }
  const standUp = () => {
    if (!seatedFrom) return
    player.seated = false
    player.place(seatedFrom.x + 0.5, seatedFrom.y + 0.75)
    seatedFrom = null
  }

  // ---- Simba's tricks (fetch, treat, sit, spin, high five)
  let simbaTask: { kind: string; stage: number; t: number } | null = null
  const ball = new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 10, 8)), track(new THREE.MeshStandardMaterial({ color: '#DA887C' })))
  ball.visible = false
  scene.add(ball)
  let ballTarget: { x: number; z: number } | null = null

  // first-visit guide over the café door
  let guide: THREE.Mesh | null = null
  if (data.firstVisit) {
    guide = new THREE.Mesh(track(new THREE.ConeGeometry(0.22, 0.45, 4)), track(new THREE.MeshBasicMaterial({ color: C.amber })))
    guide.rotation.x = Math.PI
    guide.position.set(7.5, 2.9, 7.2)
    scene.add(guide)
  }

  // floating text / emotes
  const floats: { s: THREE.Sprite; t: number }[] = []
  const floatText = (x: number, z: number, text: string, y = 1.9) => {
    const s = textSprite(text, ascii(text) ? 26 : 36, '#EAA84C')
    s.position.set(x, y, z)
    scene.add(s)
    floats.push({ s, t: 0 })
  }
  const ascii = (t: string) => /^[\x20-\x7E]+$/.test(t)

  // ---- gates
  const openChapters = new Set<number>()
  const sinking: { g: THREE.Group; t: number }[] = []
  const openGates = (n: number, celebrate: boolean) => {
    for (const gd of map.gates) {
      if (gd.chapter > n || openChapters.has(gd.chapter)) continue
      openChapters.add(gd.chapter)
      map.walk[gd.y][gd.x] = true
      const g = gateMeshes.get(gd.chapter)!
      if (celebrate && !reduced) {
        sinking.push({ g, t: 0 })
        floatText(gd.x + 0.5, gd.y + 0.5, 'A gate opened!', 2.2)
      } else g.visible = false
    }
  }
  openGates(data.chapter, false)

  // ---- movement
  let path: Pt[] = []
  let onArrive: (() => void) | null = null
  const keys = new Set<string>()
  let dpad = { dx: 0, dy: 0 }
  const tileOf = (x: number, z: number): Pt => ({ x: Math.floor(x), y: Math.floor(z - 3 / 16) })
  const free = (x: number, z: number) => {
    for (const ox of [-0.22, 0.22]) {
      const t = tileOf(x + ox, z)
      if (!map.walk[t.y]?.[t.x]) return false
    }
    return true
  }
  const walkTo = (goal: Pt, cb: (() => void) | null = null) => {
    standUp()
    const p = findPath(map.walk, tileOf(player.x, player.z), goal)
    path = p ?? []
    onArrive = cb
    if (p && p.length === 0) {
      onArrive = null
      cb?.()
    }
  }
  const stop = () => {
    path = []
    onArrive = null
    player.walking = false
  }

  // ---- interactables
  const liveSpots = () => {
    const list: { id: string; label: string; x: number; z: number }[] = spots
      .filter((s) => s.kind !== 'piece' || sparkles.get(s.piece!)?.visible)
      .filter((s) => s.kind !== 'gate' || !openChapters.has(s.chapter!))
      .map((s) => ({ id: s.id, label: s.label, x: s.x, z: s.z }))
    list.push({ id: 'simba', label: 'Pet Simba', x: simba.x, z: simba.z })
    if (live && other) list.push({ id: 'other', label: 'Wave 👋', x: other.x, z: other.z })
    if (!player.seated) list.push(...benchSpots)
    return list
  }
  const nearest = (x: number, z: number, reach: number) => {
    let best: { id: string; label: string; x: number; z: number } | null = null
    let bd = Infinity
    for (const s of liveSpots()) {
      const d = Math.hypot(s.x - x, s.z - z)
      if (d <= reach && d < bd) {
        best = s
        bd = d
      }
    }
    return best
  }
  let nearId: string | null = null
  let bellRings = 0
  let catOpenUntil = 0
  let simbaSpin = 0
  const interact = (id: string) => {
    if (paused) return
    if (id.startsWith('sit:')) {
      const [tx, ty] = id.slice(4).split(',').map(Number)
      sitOn(tx, ty)
      return
    }
    const about = view === 'top' ? undefined : liveSpots().find((s) => s.id === id)
    if (about && Math.hypot(about.x - player.x, about.z - player.z) > 0.3) {
      const heading = Math.atan2(about.x - player.x, about.z - player.z)
      if (view === 'eyes') {
        const low = ['cat', 'simba', 'koi'].includes(id) // small and near the ground
        turnTo = { yaw: Math.PI - heading, pitch: low ? Math.min(0.75, Math.atan2(1.4, Math.hypot(about.x - player.x, about.z - player.z))) : 0.05 }
      }
      else player.faceAngle = heading
      settled = clock + 0.9
    }
    if (id === 'cat') catOpenUntil = clock + 1.3
    else if (id === 'simba') {
      simbaSpin = 0.9
      simba.doSpin()
    }
    else if (id === 'bell') {
      bellRings = (bellRings + 1) % 3
      floatText(8.5, 7, bellRings === 0 ? 'DING DING DING!' : 'Ding!', 2.4)
    }
    bus.emit('interact', { id })
  }
  const pressInteract = () => {
    if (!paused && nearId) interact(nearId)
  }

  // ---- input
  const onKeyDown = (e: KeyboardEvent) => {
    if (typingInForm()) return
    const k = e.key.toLowerCase()
    keys.add(k)
    if ((k === 'e' || k === 'enter' || k === ' ') && !e.repeat) {
      if (paw) paw.press()
      else pressInteract()
    }
  }
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase())
  const onBlur = () => keys.clear()
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)

  const ray = new THREE.Raycaster()
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()
  const tap = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    if (paw) return void paw.pointer(ndc)
    if (paused) return
    ray.setFromCamera(ndc, camera)
    // prefer a character sprite under the finger
    const targets = [simba.group, ...(other && live ? [other.group] : [])]
    const sh = ray.intersectObjects(targets, true)[0]
    if (sh) {
      let o: THREE.Object3D | null = sh.object
      while (o && o !== simba.group) o = o.parent
      const id = o === simba.group ? 'simba' : 'other'
      const s = id === 'simba' ? simba : other!
      walkTo({ x: Math.floor(s.x), y: Math.floor(s.z - 0.2) }, () => interact(id))
      return
    }
    const onGround = ray.ray.intersectPlane(ground, hit)
    // at street level you point at walls, doors and stalls, not only at the ground
    const wall = view === 'top' ? undefined : ray.intersectObjects([solids, stall], true)[0]
    if (wall && (!onGround || wall.distance < camera.position.distanceTo(hit))) hit.copy(wall.point)
    else if (!onGround) return
    const spot = nearest(hit.x, hit.z, view === 'top' ? 0.95 : 1.3)
    if (spot) walkTo({ x: Math.floor(spot.x), y: Math.floor(spot.z - 0.2) }, () => interact(spot.id))
    else walkTo({ x: Math.floor(hit.x), y: Math.floor(hit.z) })
  }
  // from above a touch walks; at street level a drag looks around and a tap walks
  let drag: { id: number; x: number; y: number; moved: boolean } | null = null
  const onPointer = (e: PointerEvent) => {
    if (paw || view === 'top') return tap(e)
    if (paused || drag) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    renderer.domElement.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    const mx = e.clientX - drag.x
    const my = e.clientY - drag.y
    if (!drag.moved && Math.hypot(mx, my) < 8) return
    drag = { id: drag.id, x: e.clientX, y: e.clientY, moved: true }
    turnTo = null
    tilted = false
    yaw += mx * 0.006
    pitch = Math.min(1, Math.max(view === 'eyes' ? -1 : -0.1, pitch + my * 0.0045))
    lookedAt = clock
  }
  const onPointerUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    if (!drag.moved && e.type === 'pointerup') tap(e)
    drag = null
  }
  renderer.domElement.addEventListener('pointerdown', onPointer)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('pointercancel', onPointerUp)

  // ---- bus
  const offs = [
    bus.on('dpad', (d) => {
      dpad = d
      if (d.dx || d.dy) path = []
    }),
    bus.on('press', () => (paw ? paw.press() : pressInteract())),
    bus.on('pawQuit', () => paw?.quit()),
    bus.on('pause', (p) => {
      paused = p
      if (p) stop()
    }),
    bus.on('reduced', (r) => (reduced = r)),
    bus.on('avatar', ({ cfg, role }) => {
      currentAvatar = { cfg, role }
      player.setAvatar(cfg, role)
    }),
    bus.on('other', (o) => placeOther(o)),
    bus.on('pieces', hidePieces),
    bus.on('goto', (zone: ZoneId) => {
      const s = spots.find((x) => x.zone === zone)
      if (s) walkTo({ x: s.tx, y: s.ty }, () => interact(s.id))
    }),
    bus.on('gotoSpot', (id) => {
      const s = spots.find((x) => x.id === id)
      if (s) walkTo({ x: s.tx, y: s.ty }, () => interact(s.id))
    }),
    bus.on('chapter', (n) => openGates(n, true)),
    bus.on('presence', (p) => {
      if (!other || !otherRole) return
      if (!p) {
        if (live) {
          live = false
          otherTarget = null
          const s = map.npcSpot[otherRole]
          other.place(s.x + 0.5, s.y + 0.75)
          other.walking = false
          other.facing = 0
        }
        return
      }
      if (!live) {
        live = true
        other.place(p.x / 16, p.y / 16)
      }
      otherTarget = { x: p.x / 16, z: p.y / 16 }
      other.facing = Math.max(0, Math.min(3, p.dir))
      if (p.emote && p.emoteAt !== lastEmoteAt) {
        lastEmoteAt = p.emoteAt
        if (Date.now() - p.emoteAt < 20000) {
          floatText(other.x, other.z, p.emote)
          other.playEmote(p.emote)
        }
      }
    }),
    bus.on('emote', (e) => {
      floatText(player.x, player.z, e)
      player.playEmote(e)
    }),
    bus.on('lanterns', (list) => setLanterns(list)),
    bus.on('quality', (q) => {
      autoQuality = q === 'auto'
      applyQuality(q === 'light' ? 'light' : 'pretty')
    }),
    bus.on('camera', (c) => {
      if (c !== view) setView(c)
    }),
    bus.on('simbaAction', (kind) => {
      simbaTask = { kind, stage: 0, t: 0 }
      simbaGoal = null
    }),
  ]

  // ---- ambient life
  const scooters: { g: THREE.Group; dir: number }[] = []
  const scooterMat = track(new THREE.MeshStandardMaterial({ color: C.coral, roughness: 0.6 }))
  const riderMat = track(new THREE.MeshStandardMaterial({ color: C.navy }))
  let scooterIn = 1
  const spawnScooter = () => {
    const dir = Math.random() < 0.5 ? 1 : -1
    const g = new THREE.Group()
    const body = new THREE.Mesh(unit, scooterMat)
    body.scale.set(1.0, 0.45, 0.4)
    body.position.y = 0.15
    const rider = new THREE.Mesh(unit, riderMat)
    rider.scale.set(0.35, 0.6, 0.35)
    rider.position.set(-0.1 * dir, 0.6, 0)
    body.castShadow = rider.castShadow = true
    g.add(body, rider)
    g.position.set(dir > 0 ? -2 : W + 2, 0, dir > 0 ? 11 : 13)
    scene.add(g)
    scooters.push({ g, dir })
  }

  // simba wanders the park
  let simbaGoal: { x: number; z: number } | null = null
  let simbaWait = 1
  const pickSimbaGoal = () => {
    const a = map.simbaArea
    for (let i = 0; i < 20; i++) {
      const tx = a.x0 + Math.floor(Math.random() * (a.x1 - a.x0 + 1))
      const ty = a.y0 + Math.floor(Math.random() * (a.y1 - a.y0 + 1))
      if (map.walk[ty]?.[tx]) return { x: tx + 0.5, z: ty + 0.75 }
    }
    return null
  }

  const setView = (next: CameraView) => {
    if (view === 'top') yaw = Math.PI - player.group.rotation.y
    view = next
    pitch = next === 'eyes' ? 0.05 : 0.3
    player.group.visible = next !== 'eyes'
    if (next === 'top') player.faceAngle = null
    placeSigns(next === 'top')
    setLens()
    fitCamera(true)
  }
  const setLens = () => {
    const portrait = camera.aspect < 1
    camera.fov = view === 'top' ? 40 : view === 'behind' ? (portrait ? 66 : 54) : portrait ? 78 : 66
    camera.near = view === 'top' ? 0.1 : 0.05
    camera.updateProjectionMatrix()
  }

  // ---- camera follow
  const camPos = new THREE.Vector3()
  const look = new THREE.Vector3()
  const fitCamera = (snap: boolean, dt = 0) => {
    const portrait = camera.aspect < 1
    if (turnTo !== null) {
      const off = Math.atan2(Math.sin(turnTo.yaw - yaw), Math.cos(turnTo.yaw - yaw))
      yaw += off * Math.min(1, dt * 6)
      pitch += (turnTo.pitch - pitch) * Math.min(1, dt * 6)
      tilted = true
      if (Math.abs(off) + Math.abs(turnTo.pitch - pitch) < 0.01 || player.walking || view !== 'eyes') turnTo = null
    } else if (tilted && player.walking && view === 'eyes') {
      pitch += (0.05 - pitch) * Math.min(1, dt * 4)
      if (Math.abs(pitch - 0.05) < 0.01) tilted = false
    }
    // a lower sun at street level, so the house fronts catch the light
    if (view === 'top') sun.position.set(player.x - 9, 16, player.z + 7)
    else sun.position.set(player.x - 8, 11, player.z + 13)
    sun.target.position.set(player.x, 0, player.z)
    if (view !== 'top') {
      // your head, kept a little away from walls
      let hx = player.x
      let hz = player.z - 3 / 16
      const gap = 0.3
      if (tallAt(hx - gap, hz) > 1) hx = Math.floor(hx) + gap
      if (tallAt(hx + gap, hz) > 1) hx = Math.ceil(hx) - gap
      if (tallAt(hx, hz - gap) > 1) hz = Math.floor(hz) + gap
      if (tallAt(hx, hz + gap) > 1) hz = Math.ceil(hz) - gap
      const flat = Math.cos(pitch)
      const fx = Math.sin(yaw) * flat
      const fz = -Math.cos(yaw) * flat
      const fy = -Math.sin(pitch)
      if (view === 'eyes') {
        const y = (player.seated ? 1.05 : 1.3) + (player.walking && !reduced ? Math.sin(clock * 11) * 0.025 : 0)
        camera.position.set(hx, y, hz)
        look.set(hx + fx, y + fy, hz + fz)
      } else {
        const want = portrait ? 5.2 : 4.6
        let room = want
        for (let d = 0.5; d < want; d += 0.15) {
          const y = 1.45 - fy * d
          if (y < 0.3 || tallAt(hx - fx * d, hz - fz * d) > y - 0.2) {
            room = Math.max(0.5, d - 0.3)
            break
          }
        }
        dist = snap || room < dist ? room : dist + (room - dist) * (1 - Math.exp(-dt * 3))
        camera.position.set(hx - fx * dist, 1.45 - fy * dist, hz - fz * dist)
        look.set(hx, 1.45, hz)
        player.group.visible = dist > 0.8
      }
      camera.lookAt(look)
      return
    }
    const back = portrait ? 12.5 : 10
    const up = portrait ? 14 : 11
    const tx = Math.min(Math.max(player.x, 5), W - 5)
    camPos.set(tx, up, player.z + back)
    const target = look.clone()
    target.set(tx, 0.6, player.z - 1.6)
    if (snap || camera.position.distanceTo(camPos) > 8) {
      camera.position.copy(camPos)
      look.copy(target)
    } else {
      const a = 1 - Math.exp(-dt * 7)
      camera.position.lerp(camPos, a)
      look.lerp(target, a)
    }
    camera.lookAt(look)
  }

  // ---- loop
  let raf = 0
  let last = performance.now()
  let clock = 0
  let posAt = 0
  let lastSent = { x: -1, y: -1, dir: -1 }
  let readySent = false
  let paw: Paw3D | null = null
  setView(view)
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (document.hidden) return
    clock += dt

    if (paw) {
      let ix = 0
      let iz = 0
      if (keys.has('arrowleft') || keys.has('a')) ix -= 1
      if (keys.has('arrowright') || keys.has('d')) ix += 1
      if (keys.has('arrowup') || keys.has('w')) iz -= 1
      if (keys.has('arrowdown') || keys.has('s')) iz += 1
      paw.update(dt, { dx: Math.max(-1, Math.min(1, ix + dpad.dx)), dz: Math.max(-1, Math.min(1, iz + dpad.dy)) })
      renderer.render(paw.scene, paw.camera)
      return
    }
    // A panel covers the street: keep the last frame and save the phone's battery.
    if (paused && readySent && clock > settled) return

    // player movement
    let dx = 0
    let dz = 0
    if (!paused) {
      const held = (k: string) => (keys.has(k) ? 1 : 0)
      const unitise = (n: number) => Math.max(-1, Math.min(1, n))
      const turn = unitise(held('arrowright') - held('arrowleft') + dpad.dx)
      const ahead = unitise(held('arrowup') + held('w') - held('arrowdown') - held('s') - dpad.dy)
      const side = unitise(held('d') - held('a') + (view === 'eyes' ? 0 : turn))
      if (view === 'eyes') yaw += turn * dt * 2.2 // ◀ ▶ turn your head, A and D step sideways
      const facing = view === 'top' ? 0 : yaw
      dx = side * Math.cos(facing) + ahead * Math.sin(facing)
      dz = side * Math.sin(facing) - ahead * Math.cos(facing)
      if (side || ahead || (view === 'eyes' && turn)) {
        path = []
        onArrive = null
      } else if (path.length) {
        const n = path[0]
        const tx = n.x + 0.5
        const tz = n.y + 0.75
        const vx = tx - player.x
        const vz = tz - player.z
        if (Math.hypot(vx, vz) < 0.12) {
          player.place(tx, tz)
          path.shift()
          if (!path.length) {
            const cb = onArrive
            onArrive = null
            cb?.()
          }
        } else {
          dx = Math.abs(vx) > 0.06 ? Math.sign(vx) : 0
          dz = Math.abs(vz) > 0.06 ? Math.sign(vz) : 0
        }
      }
    }
    if ((dx || dz) && player.seated) standUp()
    if (dx || dz) {
      const len = Math.hypot(dx, dz)
      const step = (SPEED * dt) / len
      const nx = player.x + dx * step
      const nz = player.z + dz * step
      let moved = false
      if (free(nx, player.z)) {
        player.x = nx
        moved = true
      }
      if (free(player.x, nz)) {
        player.z = nz
        moved = true
      }
      if (!moved && path.length) stop()
      player.place(player.x, player.z)
      player.facing = facingOf(dx, dz, player.facing)
      player.walking = moved
      if (view !== 'top') {
        const heading = Math.atan2(dx, dz)
        if (view === 'behind') player.faceAngle = heading
        // the camera swings round behind you, unless you are looking around yourself
        const off = Math.PI - heading - yaw
        if (view === 'behind' && clock - lookedAt > 1.2) yaw += Math.sin(off) * dt * 1.6
        if (view === 'eyes' && path.length) yaw += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 5)
      }
    } else player.walking = false
    if (view === 'eyes' && !player.seated) {
      player.faceAngle = Math.PI - yaw
      player.facing = facingOf(Math.sin(yaw), -Math.cos(yaw), player.facing)
    }
    player.animate(dt, reduced)

    // share position in 2D pixel coordinates (same as the 2D game)
    if (clock - posAt > 0.3) {
      const pos = { x: Math.round(player.x * 16), y: Math.round(player.z * 16), dir: player.facing }
      if (pos.x !== lastSent.x || pos.y !== lastSent.y || pos.dir !== lastSent.dir) {
        posAt = clock
        lastSent = pos
        bus.emit('myPos', pos)
      }
    }

    // the other player
    if (other) {
      if (live && otherTarget) {
        const vx = otherTarget.x - other.x
        const vz = otherTarget.z - other.z
        const d = Math.hypot(vx, vz)
        if (d > 0.05) {
          const k = Math.min(1, (SPEED * 1.1 * dt) / d)
          other.place(other.x + vx * k, other.z + vz * k)
          other.walking = true
        } else other.walking = false
      }
      const ot = { x: Math.floor(other.x), y: Math.floor(other.z - 3 / 16) }
      other.seated = live && !other.walking && isBench(ot.x, ot.y)
      if (other.seated) other.facing = 0
      other.animate(dt, reduced)
    }

    // simba
    if (simbaSpin > 0) {
      simbaSpin -= dt
      simba.moving = false
      if (simbaSpin <= 0) floatText(simba.x, simba.z, '🐾', 1.2)
    } else if (simbaGoal) {
      const vx = simbaGoal.x - simba.x
      const vz = simbaGoal.z - simba.z
      const d = Math.hypot(vx, vz)
      if (d < 0.05) {
        simbaGoal = null
        simbaWait = 1.2 + Math.random() * 2
        simba.moving = false
      } else {
        const k = Math.min(1, (3 * dt) / d)
        simba.place(simba.x + vx * k, simba.z + vz * k, vx, vz)
        simba.moving = true
      }
    } else if (simbaTask) {
      // run over to you first, then do the trick
      const task = simbaTask
      task.t += dt
      const near = { x: player.x + 0.8, z: player.z + 0.2 }
      const runTo = (gx: number, gz: number, speed = 4.5) => {
        const vx = gx - simba.x
        const vz = gz - simba.z
        const d = Math.hypot(vx, vz)
        if (d < 0.08) return true
        const k = Math.min(1, (speed * dt) / d)
        simba.place(simba.x + vx * k, simba.z + vz * k, vx, vz)
        simba.moving = true
        return false
      }
      if (task.stage === 0) {
        if (runTo(near.x, near.z)) {
          simba.moving = false
          task.stage = 1
          task.t = 0
          simba.place(simba.x, simba.z, player.x - simba.x, player.z - simba.z)
          if (task.kind === 'spin') simba.doSpin()
          if (task.kind === 'sit') simba.doTrick('sit')
          if (task.kind === 'highfive') {
            simba.doTrick('highfive')
            floatText(simba.x, simba.z, '✋', 1.2)
          }
          if (task.kind === 'treat') {
            simba.doTrick('hop')
            floatText(simba.x, simba.z, '🦴', 1.2)
          }
          if (task.kind === 'fetch') {
            const dir = [[0, 1], [0, -1], [1, 0], [-1, 0]][player.facing] ?? [0, 1]
            ballTarget = { x: player.x + dir[0] * 4, z: player.z + dir[1] * 4 }
            ball.position.set(player.x, 1, player.z)
            ball.visible = true
          }
        }
      } else if (task.kind === 'fetch') {
        if (task.stage === 1 && ballTarget) {
          // the ball flies, then Simba chases it
          const k = Math.min(1, task.t / 0.7)
          ball.position.set(player.x + (ballTarget.x - player.x) * k, 1 + Math.sin(k * Math.PI) * 1.6 - k * 0.9, player.z + (ballTarget.z - player.z) * k)
          if (k >= 1) task.stage = 2
        } else if (task.stage === 2 && ballTarget) {
          if (runTo(ballTarget.x, ballTarget.z, 5)) task.stage = 3
        } else if (task.stage === 3) {
          ball.position.set(simba.x, 0.55, simba.z)
          if (runTo(near.x, near.z, 4)) {
            ball.visible = false
            simba.moving = false
            simba.doTrick('hop')
            floatText(simba.x, simba.z, '🎾', 1.2)
            simbaTask = null
            simbaWait = 3
          }
        }
      } else if (task.t > 2.4) {
        simbaTask = null
        simbaWait = 2
      }
    } else if ((simbaWait -= dt) <= 0) simbaGoal = pickSimbaGoal()
    simba.animate(dt, reduced)
    cat.animate(dt, clock < catOpenUntil, reduced)
    if (!reduced) seller.rotation.set(0, Math.sin(clock * 0.9) * 0.18, Math.sin(clock * 1.8) * 0.025)

    // nearby interactable
    const near = paused ? null : nearest(player.x, player.z - 0.25, REACH)
    const id = near?.id ?? null
    if (id !== nearId) {
      nearId = id
      bus.emit('near', near ? { id: near.id, label: near.label } : null)
    }
    if (guide) {
      guide.position.y = 2.9 + (reduced ? 0 : Math.sin(clock * 4) * 0.12)
      if (Math.hypot(player.x - 7.5, player.z - 7.75) < 1.6) {
        scene.remove(guide)
        guide = null
      }
    }

    // wishes drifting on the river
    for (const l of lanternMeshes.values()) {
      l.g.position.x += l.speed * dt
      if (l.g.position.x > W - 1) l.g.position.x = 1
      l.g.position.y = -0.14 + Math.sin(clock * 1.4 + l.phase) * 0.03
      l.g.rotation.y = Math.sin(clock * 0.5 + l.phase) * 0.3
    }
    festival?.update(dt, { x: player.x, z: player.z }, nightNow)

    // "auto" 3D detail: if the first seconds are slow, switch to light
    if (autoQuality && quality === 'pretty') {
      fpsFrames++
      fpsTime += dt
      if (fpsTime > 4) {
        if (fpsFrames / fpsTime < 38) applyQuality('light')
        autoQuality = false
      }
    }

    // time of day + rain
    if (clock - skyAtClock > 5) {
      skyAtClock = clock
      applySky()
    }
    if (rain.visible) {
      for (let i = 0; i < DROPS; i++) {
        const o = i * 6
        rainPos[o + 1] -= dt * 14
        rainPos[o + 4] -= dt * 14
        if (rainPos[o + 1] < 0) drop(i, player.x, player.z - 3, false)
      }
      rainGeo.attributes.position.needsUpdate = true
    }

    // ambient
    if (!reduced) {
      sparkles.forEach((m) => {
        m.rotation.y += dt * 2
        m.position.y = 0.55 + Math.sin(clock * 3 + m.position.x) * 0.08
      })
      waterMat.emissiveIntensity = 0.22 + Math.sin(clock * 1.7) * 0.06
      if ((scooterIn -= dt) <= 0) {
        scooterIn = 4 + Math.random() * 3
        spawnScooter()
      }
    }
    for (let i = scooters.length - 1; i >= 0; i--) {
      const sc = scooters[i]
      sc.g.position.x += sc.dir * 3.2 * dt
      if (sc.g.position.x < -3 || sc.g.position.x > W + 3) {
        scene.remove(sc.g)
        scooters.splice(i, 1)
      }
    }
    for (let i = sinking.length - 1; i >= 0; i--) {
      const s = sinking[i]
      s.t += dt
      s.g.position.y = -s.t * 1.2
      s.g.rotation.y = s.t * 2
      if (s.t > 1.4) {
        s.g.visible = false
        sinking.splice(i, 1)
      }
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i]
      f.t += dt
      f.s.position.y += dt * 0.8
      ;(f.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - f.t / 1.3)
      if (f.t > 1.3) {
        scene.remove(f.s)
        ;(f.s.material as THREE.SpriteMaterial).map?.dispose()
        ;(f.s.material as THREE.Material).dispose()
        floats.splice(i, 1)
      }
    }

    fitCamera(false, dt)
    renderer.render(scene, camera)
    if (!readySent) {
      readySent = true
      bus.emit('ready')
    }
  }
  raf = requestAnimationFrame(tick)

  const handle: Game3D & { _debug?: unknown } = {
    resize(w: number, h: number) {
      if (w <= 0 || h <= 0) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      setLens()
      paw?.resize(w / h)
    },
    startPawprints(d) {
      paw?.dispose()
      keys.clear()
      paw = createPaw3d({ avatar: currentAvatar.cfg, role: d.role, reduced: d.reduced, aspect: camera.aspect })
    },
    snapshot() {
      fitCamera(true)
      renderer.render(scene, camera)
      return renderer.domElement.toDataURL('image/png')
    },
    endPawprints() {
      paw?.dispose()
      paw = null
      keys.clear()
    },
    destroy() {
      cancelAnimationFrame(raf)
      paw?.dispose()
      offs.forEach((o) => o())
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      renderer.domElement.removeEventListener('pointerdown', onPointer)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointercancel', onPointerUp)
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh && m.geometry) m.geometry.dispose()
        if ((o as THREE.Sprite).isSprite) {
          const sm = (o as THREE.Sprite).material
          sm.map?.dispose()
          sm.dispose()
        }
      })
      disposables.forEach((d) => d.dispose())
      disposeTints()
      festival?.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
  // Dev-only handle for debugging; stripped from production builds.
  if (import.meta.env.DEV) {
    handle._debug = {
      teleport: (tx: number, ty: number) => player.place(tx + 0.5, ty + 0.75),
      openGates: (n: number) => openGates(n, true),
      interact,
      setHour: (h: number | null) => ((hourOverride = h), applySky()),
      setFestival: (id: FestivalId | null) => setFestival(id),
      sit: (tx: number, ty: number) => sitOn(tx, ty),
      emote: (e: string) => player.playEmote(e),
      setRain: (r: boolean) => ((raining = r), applySky()),
      face: (f: number) => (player.facing = f),
      where: () => ({ x: player.x, z: player.z, yaw, pitch, dist, view }),
    }
    ;(window as unknown as { __ut3d?: unknown }).__ut3d = handle
  }
  return handle
}
