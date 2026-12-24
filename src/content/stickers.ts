// The game's own stickers: our characters, a little prop, a few words, a wiggle.
export type StickerWho = 'ut' | 'satyam' | 'both' | 'simba' | 'cat'
export interface ChatSticker {
  id: string
  who: StickerWho
  prop: string
  words: string
  move: 'hop' | 'wobble' | 'pulse' | 'sway'
}
const s = (id: string, who: StickerWho, prop: string, words: string, move: ChatSticker['move']): ChatSticker => ({ id, who, prop, words, move })

export const CHAT_STICKERS: ChatSticker[] = [
  s('oi', 'both', '📣', 'ơi!', 'hop'),
  s('together', 'both', '💞', '', 'pulse'),
  s('dance', 'both', '🎶', '', 'sway'),
  s('hi-ut', 'ut', '👋', 'Hi!', 'hop'),
  s('hi-satyam', 'satyam', '👋', 'Hi!', 'hop'),
  s('love-ut', 'ut', '💛', '', 'pulse'),
  s('love-satyam', 'satyam', '💛', '', 'pulse'),
  s('haha-ut', 'ut', '😂', 'haha', 'wobble'),
  s('haha-satyam', 'satyam', '😂', 'haha', 'wobble'),
  s('miss-ut', 'ut', '🥺', 'Nhớ quá', 'sway'),
  s('miss-satyam', 'satyam', '🥺', 'Nhớ quá', 'sway'),
  s('eat', 'simba', '🍜', 'Ăn cơm chưa?', 'hop'),
  s('woof', 'simba', '❗', 'WOOF!', 'hop'),
  s('simba-love', 'simba', '💛', '', 'pulse'),
  s('good-night', 'simba', '🌙', 'Ngủ ngon', 'sway'),
  s('good-morning', 'cat', '☀️', 'Chào buổi sáng', 'sway'),
  s('cat-no', 'cat', '🚫', 'No.', 'wobble'),
  s('cat-coffee', 'cat', '☕', 'Coffee first', 'sway'),
  s('thanks', 'cat', '🌸', 'Cảm ơn', 'hop'),
  s('sorry', 'simba', '🙏', 'Xin lỗi', 'sway'),
  s('go-go', 'simba', '💪', 'Cố lên!', 'hop'),
]

export const EMOJIS = [...'😀😂🤣😊😍🥰😘😜🤗🤔😏🙄😴🥱😭🥺😢😮😱😳😤😡🤯🥳😎🤓😇🙃😋🤤🤒🥶👍👎👏🙏💪👋🤝👌🤞💋💛🧡💙💚💜🖤💔💕💞💯🔥✨🎉🎂🎁🌸🌹🌻🍀🌈🌙☕🍜🍚🍕🍦🍓🥭🍉🍻🐶🐱🐾🐼🦊🐸🐧🎵🎮📚🏠🛵🚗🚢🌧'] as string[]
export const QUICK_REACTIONS = ['💛', '😂', '😮', '🥺', '👍', '🔥']
