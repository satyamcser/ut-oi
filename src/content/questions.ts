// The daily question. The morning update writes a fresh one for the next day
// (daily.json → "ask"); this list is the fallback, so a missed update never
// breaks a streak. Kinds take turns: open, guess, quiz.
export type AskKind = 'open' | 'guess' | 'quiz'
export interface Ask {
  kind: AskKind
  q: string
  /** guess: pick yours and guess theirs. quiz: one is right. */
  options?: string[]
  /** quiz only: index of the right option. */
  answer?: number
}
export const ASK_LIMITS = { question: 160, option: 60, answer: 300 }

const open = (q: string): Ask => ({ kind: 'open', q })
const guess = (q: string, ...options: string[]): Ask => ({ kind: 'guess', q, options })
const quiz = (q: string, answer: number, ...options: string[]): Ask => ({ kind: 'quiz', q, options, answer })

export const QUESTIONS: Ask[] = [
  open('What made you smile today?'),
  guess('Perfect free afternoon?', 'A café', 'A long walk', 'A nap', 'Cooking something'),
  quiz('What does “thanh long” mean in English?', 1, 'Star fruit', 'Dragon fruit', 'Passion fruit'),
  open('What is one small thing you are proud of this week?'),
  guess('Mountains or the sea?', 'Mountains', 'The sea', 'Whichever has better food'),
  quiz('How many hearts does an octopus have?', 2, 'One', 'Two', 'Three'),
  open('If we had one whole day in Hanoi, where would we start?'),
  guess('Which season suits you best?', 'Spring', 'Summer', 'Autumn', 'Winter'),
  quiz('In which city was Vietnamese egg coffee invented?', 0, 'Hanoi', 'Huế', 'Đà Nẵng'),
  open('What did you eat today? Please give it a score out of ten.'),
  guess('What would you order right now?', 'Phở', 'Bún chả', 'Pizza', 'Dessert first'),
  quiz('Which planet has a day longer than its year?', 1, 'Mars', 'Venus', 'Jupiter'),
  open('Which song belongs to this week?'),
  guess('Early morning or late night?', 'Early morning', 'Late night', 'Neither, thank you'),
  quiz('How many tones does northern Vietnamese have?', 2, 'Four', 'Five', 'Six'),
  open('What is something you want us to learn together?'),
  guess('Best way to travel?', 'Train', 'Motorbike', 'Plane', 'On foot'),
  quiz('Where do huskies originally come from?', 0, 'Siberia', 'Canada', 'Norway'),
  open('Describe your day as a film title.'),
  guess('Which superpower would you take?', 'Flying', 'Teleporting', 'Reading minds', 'Endless energy'),
  quiz('What is a group of flamingos called?', 2, 'A parade', 'A sunset', 'A flamboyance'),
  open('What is a sound or smell that makes you feel at home?'),
  guess('Rainy evening plan?', 'A film', 'A book', 'Hot soup', 'Sleep'),
  quiz('What does “Hà Nội” roughly mean?', 1, 'City of the lake', 'Inside the river', 'Old gate'),
  open('What should our imaginary café serve this week?'),
  guess('Pick a pet for the café:', 'Another cat', 'A parrot', 'A very small goat', 'Fish'),
  quiz('Which flower is widely seen as Vietnam’s national flower?', 0, 'Lotus', 'Peach blossom', 'Orchid'),
  open('What is a tiny adventure we could have this month?'),
  guess('Sweet, salty or spicy?', 'Sweet', 'Salty', 'Spicy'),
  quiz('Which food almost never goes bad?', 1, 'Bread', 'Honey', 'Yoghurt'),
  open('What is one thing you want to remember about today?'),
  guess('What do you do first when you wake up?', 'Check my phone', 'Drink water', 'Go back to sleep', 'Get up at once'),
  quiz('Which lake sits in the middle of old Hanoi?', 2, 'Ba Bể', 'Lắk', 'Hoàn Kiếm'),
  open('Which place in the world would you show me first?'),
  guess('Best gift?', 'Food', 'Flowers', 'A letter', 'A surprise trip'),
  quiz('What does “cố lên” mean?', 0, 'Keep going!', 'Slow down!', 'Good night!'),
  open('What would you do with one extra hour today?'),
  guess('Pick a colour for today:', 'Yellow', 'Blue', 'Green', 'Pink'),
  quiz('What is a “nón lá”?', 1, 'A rice cake', 'A conical leaf hat', 'A small boat'),
  open('What is the funniest thing that happened lately?'),
  guess('Stay in or go out?', 'Stay in', 'Go out', 'Go out, but home by nine'),
  quiz('Which is the largest ocean?', 2, 'Atlantic', 'Indian', 'Pacific'),
]
