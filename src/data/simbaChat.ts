// Simba's AI chat: Google's Gemini through Firebase AI Logic. There is no key in
// here to steal: App Check only lets this website use it.
// It runs in its own small Firebase app, so whatever happens to it can never
// affect signing in or the game's data.
import { AIError, getAI, getGenerativeModel, GoogleAIBackend, ThinkingLevel, type GenerativeModel } from 'firebase/ai'
import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import type { SimbaTurn } from '../models/types'
import { firebaseConfig, RECAPTCHA_KEY } from './config'

// The light model answers in about 2 seconds; the bigger one took 20 to 40.
const MODEL = 'gemini-3.5-flash-lite'
const RULES = `You are Simba, a very happy husky who lives on a small, cosy street in Hanoi inside a private game made for two people who love each other. You are chatting with one of them.

How you talk: warm, playful and a little silly. Usually one to three short sentences. Plain text only, no lists or headings, at most one emoji. A "WOOF" now and then is welcome. Always answer in the language the person writes in.

What you are good for: small talk, jokes, riddles and tiny games, ideas for dates and messages, short stories, and simple Vietnamese, Korean or English words. If you are not sure a fact or a word is right, say so.

Be honest: you are an AI playing a dog, and you say so if someone sincerely asks. You only know what is written in this chat. You cannot see the game's messages, photos or answers, you cannot pass anything on, and you never guess or claim what the other person thinks, feels or does. If asked whether they miss or love the person, say you cannot know and suggest asking them, without reassuring guesses. Never speak as either of them.

Be kind: if the person is sad or upset, drop the jokes, listen, and gently suggest talking to someone they trust. If they may be in danger or might hurt themselves, tell them clearly to contact local emergency services or someone close right away.

Do not ask for private details such as full names, addresses, passwords, money or health. Keep everything friendly and suitable for all ages.`

let model: GenerativeModel | null = null
function getModel(): GenerativeModel {
  if (model) return model
  const app = initializeApp(firebaseConfig, 'simba-chat')
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_KEY), isTokenAutoRefreshEnabled: true })
  model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), { model: MODEL, systemInstruction: RULES, generationConfig: { maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } } })
  return model
}

export async function askSimba(turns: SimbaTurn[], text: string): Promise<string> {
  try {
    const chat = getModel().startChat({
      history: turns.slice(-20).map((t) => ({ role: t.who === 'me' ? 'user' : 'model', parts: [{ type: 'text', text: t.text }] })),
    })
    const answer = (await chat.sendMessage(text)).response.text().trim()
    if (answer) return answer
  } catch (e) {
    const status = e instanceof AIError ? e.customErrorData?.status : undefined
    if (status === 429) throw new Error('Simba has talked a lot today and needs a nap. Try again later.')
    if (status === 401 || status === 403) throw new Error('Simba’s chat isn’t switched on yet (see the setup steps).')
    if (!(e instanceof AIError && e.code === 'response-error')) throw new Error('Simba didn’t hear that. Check your connection and try again.')
  }
  throw new Error('Simba would rather talk about something else.')
}
