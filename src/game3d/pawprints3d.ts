// "Find the Missing Pawprints" in 3D. Same maze, same clues, same timer and
// the same bus events as the 2D scene (pawProgress / pawEnd / pawCat), so the
// React overlay, scoring and saving don't change at all.
import * as THREE from 'three'
import type { Role } from '../content/ids'
import type { AvatarConfig } from '../models/types'
import { T } from '../game/art/pixels'
import { bus } from '../game/bus'
import { buildMaze, hideClues, MAZE_START, PAWPRINT_COUNT, PAWPRINT_SECONDS } from '../game/map/courtyardMaze'
import { facingOf, findPath, type Pt } from '../game/systems/movement'
import { Cat, Husky, Person } from './figures'
import { Floaters } from './util'

export interface Paw3D {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  update(dt: number, input: { dx: number; dz: number }): void
  press(): void
  quit(): void
  pointer(ndc: THREE.Vector2): void
  resize(aspect: number): void
  dispose(): void
}

const SPEED = 4

export function createPaw3d(opts: { avatar: AvatarConfig; role: Role; reduced: boolean; aspect: number }): Paw3D {
  const maze = buildMaze()
  const W = maze.tiles[0].length
  const H = maze.tiles.length
  const clues = hideClues(maze.leaves)
  const walk = maze.walk.map((r) => [...r])

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#5F8063')
  scene.fog = new THREE.Fog('#5F8063', 16, 34)
  scene.add(new THREE.HemisphereLight('#F4F1E6', '#3E4A78', 1.2))
  const sun = new THREE.DirectionalLight('#FFF1D6', 1.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 })
  sun.position.set(W / 2 - 6, 16, H / 2 + 8)
  sun.target.position.set(W / 2, 0, H / 2)
  scene.add(sun, sun.target)

  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  geos.push(unit)
  const matOf = new Map<string, THREE.MeshStandardMaterial>()
  const m = (c: string) => {
    let x = matOf.get(c)
    if (!x) {
      x = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true })
      matOf.set(c, x)
      mats.push(x)
    }
    return x
  }
  const box = (x: number, z: number, w: number, h: number, d: number, c: string, y = 0) => {
    const b = new THREE.Mesh(unit, m(c))
    b.scale.set(w, h, d)
    b.position.set(x, y, z)
    b.castShadow = true
    b.receiveShadow = true
    scene.add(b)
    return b
  }

  // floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.2, H), m('#D8C3A0'))
  geos.push(floor.geometry)
  floor.position.set(W / 2, -0.1, H / 2)
  floor.receiveShadow = true
  scene.add(floor)

  const leafMeshes = new Map<string, THREE.Group>()
  const bush = new THREE.IcosahedronGeometry(0.34, 0)
  geos.push(bush)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const id = maze.tiles[y][x]
      const cx = x + 0.5
      const cz = y + 0.5
      if (id === T.FENCE) {
        box(cx, cz, 0.16, 0.8, 0.16, '#7B5A47')
        box(cx, cz, 1, 0.1, 0.1, '#7B5A47', 0.55)
        box(cx, cz, 1, 0.1, 0.1, '#7B5A47', 0.25)
      } else if (id === T.PLANTER) {
        box(cx, cz, 0.62, 0.42, 0.62, '#C46A4F')
        const b = new THREE.Mesh(bush, m(['#5E7D5F', '#6B8F6C', '#55755A'][(x + y) % 3]))
        b.position.set(cx, 0.72, cz)
        b.castShadow = true
        scene.add(b)
      } else if (id === T.LEAVES) {
        const g = new THREE.Group()
        ;[['#EAA84C', 0, 0, 0.7], ['#DA887C', 0.12, -0.08, 0.45], ['#6C8F55', -0.15, 0.1, 0.4]].forEach(([c, dx, dz, s]) => {
          const l = new THREE.Mesh(unit, m(c as string))
          l.scale.set(s as number, 0.14, (s as number) * 0.85)
          l.position.set(dx as number, 0, dz as number)
          l.castShadow = true
          g.add(l)
        })
        g.position.set(cx, 0, cz)
        scene.add(g)
        leafMeshes.set(`${x},${y}`, g)
      }
    }

  // characters
  const player = new Person(scene, opts.avatar, opts.role)
  player.place(MAZE_START.x + 0.5, MAZE_START.y + 0.75)
  player.facing = 0
  const cat = new Cat(scene)
  let catTile: Pt = { x: 1, y: 1 }
  let catOpenUntil = 0
  const simba = new Husky(scene)
  simba.place(10.5, 5.75)
  const floaters = new Floaters(scene)

  const corridor = (): Pt[] => {
    const out: Pt[] = []
    maze.walk.forEach((row, y) =>
      row.forEach((w, x) => {
        if (w && maze.tiles[y][x] === T.COURT && !(x === MAZE_START.x && y === MAZE_START.y)) out.push({ x, y })
      }),
    )
    return out
  }
  const tileOf = (x: number, z: number): Pt => ({ x: Math.floor(x), y: Math.floor(z - 3 / 16) })
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
  const moveCat = () => {
    if (catTile) walk[catTile.y][catTile.x] = maze.walk[catTile.y][catTile.x]
    const me = tileOf(player.x, player.z)
    const options = corridor().filter((p) => Math.abs(p.x - me.x) + Math.abs(p.y - me.y) > 2)
    catTile = pick(options)
    walk[catTile.y][catTile.x] = false // she's a (gentle) obstacle
    cat.place(catTile.x + 0.5, catTile.y + 0.6)
    catOpenUntil = 0
  }
  moveCat()

  // state
  const searched = new Set<string>()
  let found = 0
  let artifact = false
  let seconds = PAWPRINT_SECONDS
  let ended = false
  let clock = 0
  let secondAcc = 0
  let catTimer = 9
  const emitProgress = () => bus.emit('pawProgress', { found, seconds: Math.max(0, seconds), artifact })
  const finish = (quit: boolean) => {
    if (ended) return
    ended = true
    path = []
    player.walking = false
    bus.emit('pawEnd', { found, artifact, quit })
  }
  emitProgress()

  const decal = (x: number, z: number, c: string) => {
    const g = new THREE.Group()
    ;[[0, 0.12, 0.16], [-0.12, -0.04, 0.08], [0, -0.1, 0.08], [0.12, -0.04, 0.08]].forEach(([dx, dz, s]) => {
      const p = new THREE.Mesh(unit, m(c))
      p.scale.set(s, 0.02, s)
      p.position.set(dx, 0.01, dz)
      g.add(p)
    })
    g.position.set(x, 0, z)
    scene.add(g)
  }
  const search = (t: Pt) => {
    const key = `${t.x},${t.y}`
    searched.add(key)
    const leaf = leafMeshes.get(key)
    if (leaf) scene.remove(leaf)
    const x = t.x + 0.5
    const z = t.y + 0.5
    if (clues.paws.some((p) => p.x === t.x && p.y === t.y)) {
      found++
      decal(x, z, '#5D4235')
      floaters.add(x, z, '+10 pawprint!', 1.2)
      emitProgress()
      if (found >= PAWPRINT_COUNT) setTimeout(() => finish(false), 500)
    } else if (t.x === clues.artifact.x && t.y === clues.artifact.y) {
      artifact = true
      if (opts.role === 'satyam') box(x, z, 0.26, 0.26, 0.26, '#DA887C')
      else box(x, z, 0.2, 0.22, 0.2, '#EAA84C')
      floaters.add(x, z, opts.role === 'satyam' ? 'Simba’s lost ball!' : 'The cat’s tiny bell!', 1.2)
      emitProgress()
    } else floaters.add(x, z, 'Just leaves.', 1.2)
  }

  // simba sniffs around, sometimes running straight at a hidden pawprint
  let simbaGoal: { x: number; z: number } | null = null
  let simbaWait = 0.8
  let simbaMoves = 0
  const nextSimba = () => {
    simbaMoves++
    const hidden = clues.paws.filter((p) => !searched.has(`${p.x},${p.y}`))
    const t = simbaMoves % 3 === 0 && hidden.length ? pick(hidden) : pick(corridor())
    simbaGoal = { x: t.x + 0.5, z: t.y + 0.75 }
  }

  // movement (keyboard / pad / tap-to-walk)
  let path: Pt[] = []
  const free = (x: number, z: number) => {
    for (const ox of [-0.22, 0.22]) {
      const t = tileOf(x + ox, z)
      if (!walk[t.y]?.[t.x]) return false
    }
    return true
  }
  const nearCat = () => Math.hypot(player.x - (catTile.x + 0.5), player.z - 0.25 - (catTile.y + 0.6)) < 1.7
  const tapCat = () => {
    catOpenUntil = clock + 0.7
    bus.emit('pawCat')
    setTimeout(() => !ended && moveCat(), 700)
  }

  const camera = new THREE.PerspectiveCamera(42, opts.aspect, 0.1, 80)
  const camPos = new THREE.Vector3()
  const look = new THREE.Vector3()
  const fit = (snap: boolean, dt: number) => {
    const portrait = camera.aspect < 1
    // keep the camera over the maze, even in its corners
    const cz = Math.min(Math.max(player.z, portrait ? 5.5 : 4.5), H - (portrait ? 2.5 : 3))
    camPos.set(Math.min(Math.max(player.x, 4), W - 4), portrait ? 13 : 10, cz + (portrait ? 6.5 : 6))
    const target = new THREE.Vector3(camPos.x, 0.2, cz - 0.6)
    if (snap) {
      camera.position.copy(camPos)
      look.copy(target)
    } else {
      const a = 1 - Math.exp(-dt * 7)
      camera.position.lerp(camPos, a)
      look.lerp(target, a)
    }
    camera.lookAt(look)
  }
  fit(true, 0)

  const ray = new THREE.Raycaster()
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const hit = new THREE.Vector3()

  return {
    scene,
    camera,
    update(dt, input) {
      clock += dt
      if (!ended) {
        secondAcc += dt
        while (secondAcc >= 1) {
          secondAcc -= 1
          seconds--
          emitProgress()
          if (seconds <= 0) finish(false)
        }
        if ((catTimer -= dt) <= 0) {
          catTimer = 9
          moveCat()
        }
      }
      let dx = ended ? 0 : input.dx
      let dz = ended ? 0 : input.dz
      if (dx || dz) path = []
      else if (path.length && !ended) {
        const n = path[0]
        const vx = n.x + 0.5 - player.x
        const vz = n.y + 0.75 - player.z
        if (Math.hypot(vx, vz) < 0.12) {
          player.place(n.x + 0.5, n.y + 0.75)
          path.shift()
        } else {
          dx = Math.abs(vx) > 0.06 ? Math.sign(vx) : 0
          dz = Math.abs(vz) > 0.06 ? Math.sign(vz) : 0
        }
      }
      if (dx || dz) {
        const step = (SPEED * dt) / Math.hypot(dx, dz)
        let moved = false
        if (free(player.x + dx * step, player.z)) {
          player.x += dx * step
          moved = true
        }
        if (free(player.x, player.z + dz * step)) {
          player.z += dz * step
          moved = true
        }
        if (!moved) path = []
        player.place(player.x, player.z)
        player.facing = facingOf(dx, dz, player.facing)
        player.walking = moved
      } else player.walking = false
      player.animate(dt, opts.reduced)

      if (!ended) {
        const t = tileOf(player.x, player.z)
        const key = `${t.x},${t.y}`
        if (maze.tiles[t.y]?.[t.x] === T.LEAVES && !searched.has(key)) search(t)
      }

      // simba
      if (simbaGoal) {
        const vx = simbaGoal.x - simba.x
        const vz = simbaGoal.z - simba.z
        const d = Math.hypot(vx, vz)
        if (d < 0.05) {
          simbaGoal = null
          simba.moving = false
          simbaWait = 0.9 + Math.random() * 1.1
        } else {
          const k = Math.min(1, (3.6 * dt) / d)
          simba.place(simba.x + vx * k, simba.z + vz * k, vx, vz)
          simba.moving = true
        }
      } else if ((simbaWait -= dt) <= 0) nextSimba()
      simba.animate(dt, opts.reduced)
      cat.animate(dt, clock < catOpenUntil, opts.reduced)
      floaters.update(dt)
      sun.position.set(player.x - 6, 16, player.z + 8)
      sun.target.position.set(player.x, 0, player.z)
      fit(false, dt)
    },
    press() {
      if (!ended && nearCat()) tapCat()
    },
    quit() {
      finish(true)
    },
    pointer(ndc) {
      if (ended) return
      ray.setFromCamera(ndc, camera)
      if (ray.intersectObject(cat.group, true).length) return void tapCat()
      if (!ray.ray.intersectPlane(plane, hit)) return
      const p = findPath(walk, tileOf(player.x, player.z), { x: Math.floor(hit.x), y: Math.floor(hit.z) })
      path = p ?? []
    },
    resize(aspect) {
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    },
    dispose() {
      ended = true
      scene.traverse((o) => {
        const s = o as THREE.Sprite
        if (s.isSprite) {
          s.material.map?.dispose()
          s.material.dispose()
        }
      })
      geos.forEach((g) => g.dispose())
      mats.forEach((x) => x.dispose())
    },
  }
}
