import { useEffect, useRef } from 'react'
import { CHAT_STICKERS, type StickerWho } from '../../content/stickers'
import { makeCatSheet, makeSimbaSheet } from '../../game/art/pixels'
import { useAvatars } from '../LittleWorld'
import { AvatarPreview } from '../ui'

const PETS = {
  simba: { make: makeSimbaSheet, w: 18, h: 14, scale: 5 },
  cat: { make: makeCatSheet, w: 16, h: 11, scale: 5 },
}

function Pet({ who }: { who: 'simba' | 'cat' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { make, w, h, scale } = PETS[who]
  useEffect(() => {
    // the second cat picture has one eye open
    ref.current?.getContext('2d')?.drawImage(make(), who === 'cat' ? w : 0, 0, w, h, 0, 0, w, h)
  }, [make, who, w, h])
  return <canvas ref={ref} width={w} height={h} className="pixel" style={{ width: w * scale, height: h * scale }} aria-hidden="true" />
}

function Who({ who }: { who: StickerWho }) {
  const looks = useAvatars()
  if (who === 'simba' || who === 'cat') return <Pet who={who} />
  const roles = who === 'both' ? (['satyam', 'ut'] as const) : ([who] as const)
  return (
    <>
      {roles.map((r) => (
        <AvatarPreview key={r} cfg={looks[r]} role={r} scale={3} />
      ))}
    </>
  )
}

export function Sticker({ id }: { id: string }) {
  const s = CHAT_STICKERS.find((x) => x.id === id)
  if (!s) return <span className="fine">Sticker</span>
  return (
    <span className={`stk stk-${s.move}`} role="img" aria-label={`Sticker: ${s.words || s.id.replaceAll('-', ' ')}`}>
      <span className="stk-prop">{s.prop}</span>
      <span className="stk-who">
        <Who who={s.who} />
      </span>
      {s.words && <span className="stk-words">{s.words}</span>}
    </span>
  )
}
