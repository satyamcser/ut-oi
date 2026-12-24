// Festival decorations for the 3D street, switched on by date (see
// content/festivals.ts). Cosmetic only — nothing is saved.
import * as THREE from 'three'
import type { FestivalId } from '../content/festivals'
import { addPart } from './models'
import { textSprite } from './util'

export interface FestivalDecor {
  update(dt: number, focus: { x: number; z: number }, night: number): void
  dispose(): void
}

export function addFestival(scene: THREE.Scene, id: FestivalId, light: boolean): FestivalDecor {
  const root = new THREE.Group()
  scene.add(root)
  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []
  const g = <T extends THREE.BufferGeometry>(x: T) => (geos.push(x), x)
  const m = <T extends THREE.Material>(x: T) => (mats.push(x), x)
  const unit = g(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0))
  const ico = g(new THREE.IcosahedronGeometry(1, 0))
  const std = (c: string) => m(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }))
  const glow = (c: string) => m(new THREE.MeshBasicMaterial({ color: c }))
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
    const b = new THREE.Mesh(unit, mat)
    b.scale.set(w, h, d)
    b.position.set(x, y, z)
    b.castShadow = true
    root.add(b)
    return b
  }
  const updaters: ((dt: number, focus: { x: number; z: number }, night: number) => void)[] = []
  let clock = 0

  const blossomTree = (x: number, z: number) => {
    box(x, 0, z, 0.14, 0.9, 0.14, std('#5D4235'))
    const pink = std('#F2A9C0')
    ;[[0, 1.35, 0, 0.55], [0.35, 1.15, 0.1, 0.35], [-0.32, 1.2, -0.05, 0.38]].forEach(([dx, y, dz, s]) => {
      const c = new THREE.Mesh(ico, pink)
      c.scale.setScalar(s)
      c.position.set(x + dx, y, z + dz)
      c.castShadow = true
      root.add(c)
    })
  }
  const bouquet = (x: number, z: number) => {
    box(x, 0, z, 0.22, 0.28, 0.22, std('#F9F1DF'))
    ;['#DA887C', '#F2B8C6', '#EAA84C', '#B7A9CC'].forEach((c, i) => {
      const f = new THREE.Mesh(ico, glow(c))
      f.scale.setScalar(0.08)
      f.position.set(x + (i % 2 ? 0.07 : -0.07), 0.36 + (i > 1 ? 0.06 : 0), z + (i > 1 ? 0.06 : -0.05))
      root.add(f)
    })
  }
  const snowfall = (count: number) => {
    const pos = new Float32Array(count * 3)
    const geo = g(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const flake = m(new THREE.PointsMaterial({ color: '#FFFFFF', size: 0.09 }))
    // round flakes that stay small, even right in front of your eyes
    flake.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, 8.0);\n#include <logdepthbuf_vertex>')
      s.fragmentShader = s.fragmentShader.replace('#include <logdepthbuf_fragment>', 'if (length(gl_PointCoord - 0.5) > 0.5) discard;\n#include <logdepthbuf_fragment>')
    }
    const pts = new THREE.Points(geo, flake)
    pts.frustumCulled = false
    root.add(pts)
    const seed = (i: number, cx: number, cz: number, any: boolean) => pos.set([cx + (Math.random() - 0.5) * 26, any ? Math.random() * 10 : 10, cz + (Math.random() - 0.5) * 26], i * 3)
    for (let i = 0; i < count; i++) seed(i, 22, 15, true)
    updaters.push((dt, f) => {
      for (let i = 0; i < count; i++) {
        pos[i * 3 + 1] -= dt * 1.2
        pos[i * 3] += Math.sin(clock + i) * dt * 0.2
        if (pos[i * 3 + 1] < 0) seed(i, f.x, f.z - 3, false)
      }
      geo.attributes.position.needsUpdate = true
    })
  }

  switch (id) {
    case 'tet': {
      for (const [x, z] of [[4, 9], [16, 9], [30, 9], [42, 9], [10, 15], [36, 15], [8, 37], [38, 37]]) blossomTree(x + 0.5, z + 0.5)
      // red envelopes drifting in the air
      const red = std('#D9534F')
      const gold = glow('#EAA84C')
      const envs: THREE.Group[] = []
      for (let i = 0; i < (light ? 6 : 12); i++) {
        const e = new THREE.Group()
        const b = new THREE.Mesh(unit, red)
        b.scale.set(0.22, 0.32, 0.03)
        e.add(b)
        const s = new THREE.Mesh(unit, gold)
        s.scale.set(0.1, 0.1, 0.035)
        s.position.y = 0.12
        e.add(s)
        e.position.set(4 + ((i * 37) % 38), 1.6 + (i % 3) * 0.4, 8 + ((i * 13) % 9))
        root.add(e)
        envs.push(e)
      }
      updaters.push((dt) => envs.forEach((e, i) => ((e.rotation.y += dt * (0.6 + (i % 3) * 0.2)), (e.position.y = 1.6 + (i % 3) * 0.4 + Math.sin(clock * 1.3 + i) * 0.15))))
      break
    }
    case 'midautumn': {
      // giant glowing moon lanterns, the way Trung Thu streets hang them
      const moonGeo = g(new THREE.SphereGeometry(0.75, 20, 14))
      const moons: THREE.Mesh[] = []
      ;[[22.5, 3.1, 12], [10.5, 2.9, 12], [36.5, 2.9, 12], [23.5, 2.6, 33.5], [23.5, 2.8, 44]].forEach(([x, y, z]) => {
        box(x, y + 0.75, z, 0.04, 1.2, 0.04, std('#2B2230'))
        const mo = new THREE.Mesh(moonGeo, glow('#FFF1C9'))
        mo.position.set(x, y, z)
        root.add(mo)
        moons.push(mo)
      })
      updaters.push(() => moons.forEach((mo, i) => (mo.position.y += Math.sin(clock * 1.2 + i) * 0.002)))
      const star = g(new THREE.OctahedronGeometry(0.22, 0))
      const stars: THREE.Mesh[] = []
      ;[[6, 9], [12, 9], [18, 9], [26, 9], [34, 9], [40, 9], [22, 30], [10, 30], [34, 30]].forEach(([x, z], i) => {
        box(x + 0.5, 0, z + 0.5, 0.05, 1.6, 0.05, std('#5D4235'))
        const s = new THREE.Mesh(star, glow(i % 2 ? '#F2A08F' : '#FFD27A'))
        s.scale.set(1.8, 1.8, 0.7)
        s.position.set(x + 0.5, 1.75, z + 0.5)
        root.add(s)
        stars.push(s)
      })
      updaters.push(() => stars.forEach((s, i) => (s.rotation.y = Math.sin(clock * 0.8 + i) * 0.5)))
      break
    }
    case 'teachers':
    case 'womens': {
      const spots = id === 'teachers' ? [[20, 8], [22, 8], [6, 8], [35, 8], [37, 8]] : [[6, 8], [8, 8], [20, 8], [22, 8], [35, 8], [37, 8], [33, 28], [35, 28]]
      spots.forEach(([x, z]) => bouquet(x + 0.5, z + 0.3))
      if (id === 'teachers') {
        const banner = textSprite('Chúc mừng 20/11 · Happy Teachers’ Day', 30, '#FFE3A0')
        banner.position.set(21.5, 4.7, 7.4)
        root.add(banner)
      }
      break
    }
    case 'christmas': {
      snowfall(light ? 250 : 600)
      // the tree and its presents in the park, and a snowman who has gone local
      const scenery = new THREE.Group()
      scenery.position.set(24.5, 0, 24.4)
      scenery.scale.setScalar(0.85)
      addPart(scenery, 'xmas_tree')
      addPart(scenery, 'xmas_presents')
      const lights = addPart(scenery, 'xmas_lights')
      root.add(scenery)
      const warm = new THREE.PointLight('#FFC98A', 0, 11)
      warm.position.set(24.5, 3.4, 26.2)
      if (!light) root.add(warm)
      updaters.push((_, __, night) => (warm.intensity = night * 26))
      const snowman = addPart(root, 'xmas_snowman')
      snowman.position.set(26.5, 0, 24.5)
      snowman.rotation.y = -0.25
      updaters.push(() => lights.children.forEach((l, i) => (((l as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 0.75 + Math.sin(clock * 2.6 + i * 2.1) * 0.6)))
      break
    }
    case 'newyear': {
      const bursts: { pts: THREE.Points; t: number; vel: Float32Array }[] = []
      let next = 0.5
      const colors = ['#FFD27A', '#DA887C', '#B7A9CC', '#9CD9A0']
      updaters.push((dt, f) => {
        next -= dt
        if (next <= 0) {
          next = light ? 2.2 : 1.1
          const n = light ? 50 : 110
          const pos = new Float32Array(n * 3)
          const vel = new Float32Array(n * 3)
          const cx = f.x + (Math.random() - 0.5) * 8
          const cy = 3.2 + Math.random() * 1.5
          const cz = f.z - 4 - Math.random() * 3
          for (let i = 0; i < n; i++) {
            pos.set([cx, cy, cz], i * 3)
            const th = Math.random() * Math.PI * 2
            const ph = Math.acos(Math.random() * 2 - 1)
            const sp = 2.5 + Math.random()
            vel.set([Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp], i * 3)
          }
          const geo = new THREE.BufferGeometry()
          geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
          const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: colors[Math.floor(Math.random() * colors.length)], size: 0.42, transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }))
          root.add(pts)
          bursts.push({ pts, t: 0, vel })
        }
        for (let i = bursts.length - 1; i >= 0; i--) {
          const b = bursts[i]
          b.t += dt
          const p = b.pts.geometry.attributes.position as THREE.BufferAttribute
          for (let k = 0; k < p.count; k++) {
            p.setXYZ(k, p.getX(k) + b.vel[k * 3] * dt, p.getY(k) + (b.vel[k * 3 + 1] - b.t * 2.5) * dt, p.getZ(k) + b.vel[k * 3 + 2] * dt)
          }
          p.needsUpdate = true
          ;(b.pts.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.t / 1.8)
          if (b.t > 1.8) {
            root.remove(b.pts)
            b.pts.geometry.dispose()
            ;(b.pts.material as THREE.Material).dispose()
            bursts.splice(i, 1)
          }
        }
      })
      break
    }
  }

  return {
    update(dt, focus, night) {
      clock += dt
      updaters.forEach((u) => u(dt, focus, night))
    },
    dispose() {
      scene.remove(root)
      root.traverse((o) => {
        const s = o as THREE.Sprite
        if (s.isSprite) {
          s.material.map?.dispose()
          s.material.dispose()
        }
      })
      geos.forEach((x) => x.dispose())
      mats.forEach((x) => x.dispose())
    },
  }
}
