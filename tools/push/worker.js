// The phone alert helper for "Út ơi!", a free Cloudflare Worker.
//
// The game calls it after something is sent. It passes the sender's own sign-in
// on to the private database to read where the other person's alerts go, so only
// the two players can use it: for anyone else the database says no. It never
// sees messages, only who wrote and what kind of thing it was.
//
// Setup: one KV namespace bound as KEYS. The signing key is made here on the
// first visit and never leaves Cloudflare.
const PROJECT = 'ut-oi-ec0d4'
const SITE = 'https://satyamcser.github.io'
const CONTACT = 'https://satyamcser.github.io/ut-oi/'

const text = (s) => new TextEncoder().encode(s)
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** Web Push encryption (RFC 8291, aes128gcm): only the receiving phone can read it. */
export async function encrypt(message, p256dh, auth, test) {
  const theirs = unb64(p256dh)
  const pair = test?.pair ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']))
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256))
  const secret = await hkdf(unb64(auth), shared, join(text('WebPush: info\0'), theirs, mine), 32)
  const salt = test?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const nonce = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12)
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(text(message), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body)
}

let keys = null
async function signingKeys(env) {
  if (keys) return keys
  let saved = await env.KEYS.get('vapid', 'json')
  if (!saved) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    saved = { jwk: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) }
    await env.KEYS.put('vapid', JSON.stringify(saved))
  }
  keys = { pub: saved.pub, sign: await crypto.subtle.importKey('jwk', saved.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) }
  return keys
}

async function send(env, sub, message) {
  const k = await signingKeys(env)
  const claim = { aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACT }
  const head = `${b64(text(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${b64(text(JSON.stringify(claim)))}`
  const mark = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.sign, text(head)))
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { authorization: `vapid t=${head}.${mark}, k=${k.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
    body: await encrypt(message, sub.p256dh, sub.auth),
  })
  return r.status
}

export default {
  async fetch(request, env) {
    const cors = {
      'access-control-allow-origin': SITE,
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST',
      'access-control-max-age': '86400',
    }
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (request.method === 'GET') return new Response((await signingKeys(env)).pub, { headers: cors })
    if (request.method !== 'POST') return new Response('no', { status: 405, headers: cors })

    const { to, who, what } = await request.json().catch(() => ({}))
    if (!/^[A-Za-z0-9]{10,60}$/.test(to ?? '') || !/^[a-z]{2,12}$/.test(what ?? '') || typeof who !== 'string') return new Response('bad request', { status: 400, headers: cors })

    // The database itself checks the sender: its rules only answer the two players.
    const doc = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/push/${to}`, {
      headers: { authorization: request.headers.get('authorization') ?? '' },
    })
    if (doc.status === 404) return new Response('no phone', { headers: cors })
    if (!doc.ok) return new Response('not allowed', { status: 403, headers: cors })
    const subs = ((await doc.json()).fields?.subs?.arrayValue?.values ?? []).map((v) => {
      const f = v.mapValue?.fields ?? {}
      return { endpoint: f.endpoint?.stringValue ?? '', p256dh: f.p256dh?.stringValue ?? '', auth: f.auth?.stringValue ?? '' }
    })
    const message = JSON.stringify({ who: who.slice(0, 20), what })
    const results = await Promise.all(subs.filter((s) => s.endpoint.startsWith('https://')).map((s) => send(env, s, message).catch(() => 0)))
    return new Response(JSON.stringify(results), { headers: { ...cors, 'content-type': 'application/json' } })
  },
}
