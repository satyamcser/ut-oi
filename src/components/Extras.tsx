// Small extras around the street: releasing a lantern on the river, Simba's
// corner, and the photo booth frame. Nothing new is stored: a lantern is a
// postcard, Simba's tricks and photos stay on the device.
import { useState } from 'react'
import { dailyFrom, todaysSurprise } from '../content/daily'
import { SIMBA_LINES } from '../content/dialogue'
import { friendlyError } from '../data/backend'
import { useSettings } from '../hooks/useSettings'
import { useWorld } from '../hooks/useWorld'
import { Sheet } from './ui'

export const LANTERN_MARK = '🏮 '
const LANTERN_MAX = 120

export function LanternSheet({ onClose }: { onClose: () => void }) {
  const { backend, user, partner, role } = useWorld()
  const { toast, play } = useSettings()
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)
  if (!user) return null
  const partnerName = partner?.displayName ?? (role === 'ut' ? 'Satyam' : 'Út')
  return (
    <Sheet title="Release a lantern" onClose={onClose} tone="night">
      <p>Write a small wish, set it on the water, and watch it drift down the river. {partnerName} will see it floating too.</p>
      <label className="field">
        <span>
          Your wish <em className="fine">{wish.length}/{LANTERN_MAX}</em>
        </span>
        <textarea rows={2} value={wish} maxLength={LANTERN_MAX} onChange={(e) => setWish(e.target.value)} placeholder="A small wish…" />
      </label>
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={busy || !wish.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              await backend.addPostcard(user.uid, { kind: 'postcard', backgroundId: 'lanterns', text: LANTERN_MARK + wish.trim(), stickerIds: ['lantern'] })
              play('paper')
              toast('Your lantern is drifting down the river. 🏮', 'good')
              onClose()
            } catch (e) {
              toast(`Not sent: ${friendlyError(e)}`, 'error')
            } finally {
              setBusy(false)
            }
          }}
        >
          Release 🏮
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          Not now
        </button>
      </div>
      <p className="fine">It also appears as a little card in the shared album.</p>
    </Sheet>
  )
}

const TREATS_KEY = 'ut-oi.simba-treats'
export type SimbaTrick = 'treat' | 'fetch' | 'sit' | 'spin' | 'highfive'
const TRICKS: { id: SimbaTrick; label: string; reply: string }[] = [
  { id: 'treat', label: '🦴 Give a treat', reply: 'Simba accepts the treat with the dignity of a very small king.' },
  { id: 'fetch', label: '🎾 Play fetch', reply: 'Simba brings the ball back. Eventually. After a victory lap.' },
  { id: 'sit', label: '🐕 “Sit!”', reply: 'Simba sits. Simba is extremely proud of sitting.' },
  { id: 'spin', label: '🌀 Spin', reply: 'Three spins. Possibly four. He lost count.' },
  { id: 'highfive', label: '✋ High five', reply: 'Paw meets hand. A historic agreement.' },
]

export function SimbaCorner({ onClose, onTrick, onChat }: { onClose: () => void; onTrick: (t: SimbaTrick, reply: string) => void; onChat: () => void }) {
  const [line] = useState(() => {
    if (todaysSurprise()?.from === 'simba') return dailyFrom('simba')[0].lines
    return SIMBA_LINES[Math.floor(Math.random() * SIMBA_LINES.length)]
  })
  const treats = (() => {
    try {
      return Number(localStorage.getItem(TREATS_KEY)) || 0
    } catch {
      return 0
    }
  })()
  return (
    <Sheet title="Simba’s corner" onClose={onClose}>
      {line.map((l, i) => (
        <p key={i} className={l.who === 'SYSTEM' ? 'fine' : ''}>
          <strong>{l.who === 'SYSTEM' ? '' : `${l.who}: `}</strong>
          {l.text}
        </p>
      ))}
      <div className="lw-actions">
        {TRICKS.map((t) => (
          <button
            key={t.id}
            className="btn"
            onClick={() => {
              if (t.id === 'treat')
                try {
                  localStorage.setItem(TREATS_KEY, String(treats + 1))
                } catch {
                  /* fine */
                }
              onTrick(t.id, t.reply)
            }}
          >
            {t.label}
          </button>
        ))}
        <button className="btn btn-primary" onClick={onChat}>
          💬 Chat with Simba
        </button>
      </div>
      <p className="fine">Treats given on this device: {treats}. Simba’s official position: not enough.</p>
    </Sheet>
  )
}

/** Puts a picture in a little polaroid frame with a caption, ready to save. */
export async function polaroid(src: string, caption: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = rej
    i.src = src
  })
  const maxW = 1400
  const scale = Math.min(1, maxW / img.width)
  const w = Math.round(img.width * scale)
  const h = Math.round(img.height * scale)
  const pad = Math.round(w * 0.04)
  const foot = Math.round(w * 0.14)
  const c = document.createElement('canvas')
  c.width = w + pad * 2
  c.height = h + pad + foot
  const g = c.getContext('2d')!
  g.fillStyle = '#FFFAF0'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, pad, pad, w, h)
  g.fillStyle = '#2B2230'
  g.font = `${Math.round(foot * 0.32)}px "Be Vietnam Pro", system-ui, sans-serif`
  g.textBaseline = 'middle'
  g.fillText(caption, pad, h + pad + foot / 2)
  return c.toDataURL('image/png')
}

export function downloadDataUrl(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}
