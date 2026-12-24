// Getting photos, GIFs, voice notes and videos small enough to share. All of it
// happens on the device, before anything is sent.
export const MEDIA_MAX = 5_400_000 // six pieces of 900 KB
export const GIF_MAX = 3_000_000
export const VIDEO_SECS = 30
export const VOICE_SECS = 180

/** Resize and re-encode. Re-encoding also drops EXIF data such as GPS location. */
export async function toJpeg(file: Blob, maxSide: number, maxChars: number): Promise<{ data: string; w: number; h: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('That file doesn’t look like a photo.'))
      i.src = url
    })
    let side = maxSide
    for (let attempt = 0; attempt < 6; attempt++) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * scale))
      c.height = Math.max(1, Math.round(img.naturalHeight * scale))
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      for (const q of [0.82, 0.7, 0.58]) {
        const data = c.toDataURL('image/jpeg', q)
        if (data.length <= maxChars) return { data, w: c.width, h: c.height }
      }
      side = Math.round(side * 0.75)
    }
    throw new Error('That photo is too large, even after shrinking.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function photoBlob(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  const { data, w, h } = await toJpeg(file, 1280, 400_000)
  return { blob: await (await fetch(data)).blob(), w, h }
}

export async function gifBlob(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  if (file.size > GIF_MAX) throw new Error('That GIF is too big. Please pick one under 3 MB.')
  const b = await createImageBitmap(file)
  return { blob: file, w: b.width, h: b.height }
}

const firstType = (types: string[]) => types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t))
/** MP4 first: every phone can play it. */
export const voiceType = () => firstType(['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'])
const videoType = () => firstType(['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'])

export async function openVideo(file: Blob): Promise<HTMLVideoElement> {
  const v = document.createElement('video')
  v.playsInline = true
  v.preload = 'auto'
  v.src = URL.createObjectURL(file)
  await new Promise<void>((res, rej) => {
    v.onloadeddata = () => res()
    v.onerror = () => rej(new Error('That video can’t be opened on this device.'))
  })
  return v
}

/**
 * Plays the video once, silently, and records it again at a smaller size. It
 * takes about as long as the video itself. Call it straight from a tap with a
 * video from openVideo(), or phones refuse to play it.
 */
export async function shrinkVideo(v: HTMLVideoElement, file: Blob, onProgress: (done: number) => void): Promise<{ blob: Blob; w: number; h: number; secs: number }> {
  const secs = Math.min(VIDEO_SECS, Number.isFinite(v.duration) ? v.duration : VIDEO_SECS)
  const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight))
  // encoders want even sizes
  const w = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2)
  const h = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2)
  const small = file.type === 'video/mp4' && file.size <= MEDIA_MAX && v.duration <= VIDEO_SECS
  const type = videoType()
  if (small) return { blob: file, w, h, secs: Math.ceil(secs) }
  const c = document.createElement('canvas')
  if (!type || !c.captureStream) throw new Error('This device can’t shrink videos. Please pick a shorter one (under 5 MB).')
  c.width = w
  c.height = h
  const pen = c.getContext('2d')!
  const stream = c.captureStream(24)
  const audio = new AudioContext()
  try {
    const out = audio.createMediaStreamDestination()
    audio.createMediaElementSource(v).connect(out)
    out.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 900_000, audioBitsPerSecond: 64_000 })
    const pieces: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && pieces.push(e.data)
    const done = new Promise<void>((res, rej) => {
      rec.onstop = () => res()
      rec.onerror = () => rej(new Error('That video couldn’t be made smaller.'))
    })
    v.currentTime = 0
    await v.play()
    pen.drawImage(v, 0, 0, w, h)
    rec.start(1000)
    const draw = setInterval(() => {
      pen.drawImage(v, 0, 0, w, h)
      onProgress(Math.min(1, v.currentTime / secs))
      if (v.ended || v.currentTime >= secs) {
        clearInterval(draw)
        rec.stop()
      }
    }, 1000 / 24)
    await done.finally(() => clearInterval(draw))
    const blob = new Blob(pieces, { type: type.split(';')[0] })
    if (blob.size > MEDIA_MAX) throw new Error('That video is still too big. Please pick a shorter one.')
    return { blob, w, h, secs: Math.ceil(secs) }
  } finally {
    v.pause()
    void audio.close()
  }
}

export async function audioSecs(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<number>((res, rej) => {
      const a = new Audio(url)
      a.onloadedmetadata = () => res(Number.isFinite(a.duration) ? Math.min(600, Math.ceil(a.duration)) : 0)
      a.onerror = () => rej(new Error('That sound can’t be opened on this device.'))
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`
export const clockOf = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs) % 60).padStart(2, '0')}`
