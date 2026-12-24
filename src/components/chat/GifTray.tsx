import { useEffect, useState } from 'react'
import { GIPHY_KEY } from '../../data/config'

export interface Gif {
  url: string
  w: number
  h: number
}
interface GiphyItem {
  id: string
  title: string
  images: { fixed_width: { url: string; width: string; height: string } }
}

/** GIF search through GIPHY, straight from this device. */
export function GifTray({ onPick }: { onPick: (g: Gif) => void }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<GiphyItem[] | null>(null)
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    if (!GIPHY_KEY) return
    const stop = new AbortController()
    // Wait until typing pauses: the free key allows 100 searches an hour.
    const t = setTimeout(
      () => {
        const word = q.trim()
        const params = new URLSearchParams({ api_key: GIPHY_KEY, limit: '24', rating: 'pg-13', ...(word ? { q: word } : {}) })
        fetch(`https://api.giphy.com/v1/gifs/${word ? 'search' : 'trending'}?${params}`, { signal: stop.signal })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error('giphy'))))
          .then((r: { data: GiphyItem[] }) => {
            setItems(r.data)
            setProblem(false)
          })
          .catch(() => !stop.signal.aborted && setProblem(true))
      },
      q ? 700 : 0,
    )
    return () => {
      clearTimeout(t)
      stop.abort()
    }
  }, [q])
  if (!GIPHY_KEY) return <p className="fine chat-pad">GIF search isn’t set up yet. You can still send a GIF from your phone with the ＋ button.</p>
  return (
    <div className="gif-tray">
      <input value={q} maxLength={50} onChange={(e) => setQ(e.target.value)} placeholder="Search GIFs" aria-label="Search GIFs" />
      {problem && <p className="fine">GIFs are taking a break. Try again in a little while.</p>}
      <div className="gif-grid">
        {items?.map((g) => {
          const f = g.images.fixed_width
          return (
            <button key={g.id} onClick={() => onPick({ url: f.url, w: Number(f.width) || 200, h: Number(f.height) || 200 })} aria-label={g.title || 'GIF'}>
              <img src={f.url} alt="" loading="lazy" />
            </button>
          )
        })}
      </div>
      {items?.length === 0 && <p className="fine">Nothing found. Try another word.</p>}
      <p className="fine">Powered By GIPHY</p>
    </div>
  )
}
