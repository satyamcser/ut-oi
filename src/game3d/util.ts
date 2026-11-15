import * as THREE from 'three'

/** A camera-facing text label (pixel font for plain text, system font for emoji). */
export function textSprite(text: string, size = 28, color = '#FFF8E8'): THREE.Sprite {
  const ascii = /^[\x20-\x7E]+$/.test(text)
  const font = `${size}px ${ascii ? 'Tiny5, monospace' : 'system-ui, sans-serif'}`
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 16
  c.width = w
  c.height = size + 16
  ctx.font = font
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 6
  ctx.strokeStyle = '#2B2230'
  ctx.fillStyle = color
  ctx.strokeText(text, 8, c.height / 2)
  ctx.fillText(text, 8, c.height / 2)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  const h = 0.45
  s.scale.set((w / c.height) * h, h, 1)
  s.center.set(0.5, 0)
  return s
}

/** Rising, fading text that cleans itself up. Call update(dt) every frame. */
export class Floaters {
  private list: { s: THREE.Sprite; t: number }[] = []
  private scene: THREE.Scene
  constructor(scene: THREE.Scene) {
    this.scene = scene
  }
  add(x: number, z: number, text: string, y = 1.9) {
    const s = textSprite(text, /^[\x20-\x7E]+$/.test(text) ? 26 : 36, '#EAA84C')
    s.position.set(x, y, z)
    this.scene.add(s)
    this.list.push({ s, t: 0 })
  }
  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]
      f.t += dt
      f.s.position.y += dt * 0.8
      ;(f.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - f.t / 1.3)
      if (f.t > 1.3) {
        this.scene.remove(f.s)
        f.s.material.map?.dispose()
        f.s.material.dispose()
        this.list.splice(i, 1)
      }
    }
  }
}
