// The sculpted models: made by tools/blender/build_models.py, loaded once and
// shared by every 3D view.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import url from './models/world.glb?url'

const parts = new Map<string, THREE.Object3D>()
const tints = new Map<string, THREE.MeshStandardMaterial>()
let loading: Promise<void> | null = null

/** Call (and await) this before creating a 3D view. */
export function loadModels(): Promise<void> {
  loading ??= new GLTFLoader().loadAsync(url).then(
    (file) => {
      for (const p of file.scene.children) {
        const name = String(p.userData.name ?? p.name)
        p.traverse((o) => {
          o.castShadow = !name.startsWith('body_face')
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
          if (m && m.emissive.getHex() === 0) m.emissive.copy(m.color).multiplyScalar(0.14) // keeps the colours friendly in the shade
        })
        parts.set(name, p)
      }
    },
    (e) => {
      loading = null // so the next visit can try again
      throw e
    },
  )
  return loading
}

/** Adds a copy of a part; `tint` recolours its materials by name (skin, hair…). */
export function addPart(parent: THREE.Object3D, name: string, tint: Record<string, string> = {}): THREE.Object3D {
  const p = parts.get(name)!.clone()
  p.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const base = mesh.material as THREE.MeshStandardMaterial
    const c = tint[base.name]
    if (!c) return
    const key = base.name + c
    let m = tints.get(key)
    if (!m) {
      m = base.clone()
      m.color.set(c)
      if (base.name !== 'hair') m.emissive.set(c).multiplyScalar(0.28) // faces a little more
      tints.set(key, m)
    }
    mesh.material = m
  })
  parent.add(p)
  return p
}

export function disposeTints() {
  tints.forEach((m) => m.dispose())
  tints.clear()
}
