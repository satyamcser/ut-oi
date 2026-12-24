import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JavaScript, pasted into Cloudflare as it is
import worker, { encrypt } from '../tools/push/worker.js'

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url')
const jwk = (pub: string, d?: string) => {
  const raw = Buffer.from(pub, 'base64url')
  return { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url'), ...(d ? { d } : {}) }
}
const curve = { name: 'ECDH', namedCurve: 'P-256' }
// The worked example in RFC 8291, section 5.
const RFC = {
  plain: 'When I grow up, I want to be a watermelon',
  asPub: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPriv: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPub: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  out: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

describe('phone alert helper', () => {
  it('encrypts exactly like the web push standard', async () => {
    const pair = {
      privateKey: await crypto.subtle.importKey('jwk', jwk(RFC.asPub, RFC.asPriv), curve, true, ['deriveBits']),
      publicKey: await crypto.subtle.importKey('jwk', jwk(RFC.asPub), curve, true, []),
    }
    expect(b64(await encrypt(RFC.plain, RFC.uaPub, RFC.auth, { pair, salt: new Uint8Array(Buffer.from(RFC.salt, 'base64url')) }))).toBe(RFC.out)
  })

  it('asks the database who may send, and signs what it sends', async () => {
    const kv = new Map<string, string>()
    const env = { KEYS: { get: async (k: string) => JSON.parse(kv.get(k) ?? 'null'), put: async (k: string, v: string) => void kv.set(k, v) } }
    const pub = await (await worker.fetch(new Request('https://w.test/'), env)).text()
    expect(Buffer.from(pub, 'base64url')).toHaveLength(65)

    const sent: { url: string; init: RequestInit }[] = []
    let allowed = true
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url, init })
      if (!url.startsWith('https://firestore.')) return new Response(null, { status: 201 })
      const s = { mapValue: { fields: { endpoint: { stringValue: 'https://push.test/abc' }, p256dh: { stringValue: RFC.uaPub }, auth: { stringValue: RFC.auth } } } }
      return allowed ? Response.json({ fields: { subs: { arrayValue: { values: [s] } } } }) : new Response(null, { status: 403 })
    })
    const post = (body: object) => worker.fetch(new Request('https://w.test/', { method: 'POST', headers: { authorization: 'Bearer me' }, body: JSON.stringify(body) }), env)
    const good = { to: 'abcdefghij12', who: 'Út', what: 'text' }
    expect(await (await post(good)).json()).toEqual([201])
    expect(sent[0].url).toContain('/push/abcdefghij12')
    expect((sent[0].init.headers as Record<string, string>).authorization).toBe('Bearer me')

    const auth = (sent[1].init.headers as Record<string, string>).authorization
    const [head, claim, mark] = auth.match(/t=([^,]+)/)![1].split('.')
    expect(JSON.parse(Buffer.from(claim, 'base64url').toString()).aud).toBe('https://push.test')
    const key = await crypto.subtle.importKey('raw', Buffer.from(pub, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(mark, 'base64url'), Buffer.from(`${head}.${claim}`))).toBe(true)

    allowed = false
    sent.length = 0
    expect((await post(good)).status).toBe(403)
    expect((await post({ ...good, to: '../players/x' })).status).toBe(400)
    expect(sent).toHaveLength(1) // only the question to the database, no alert
    vi.unstubAllGlobals()
  })
})
