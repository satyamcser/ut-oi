// Every-day things for two: today's question with its streak, the dates that
// matter, and Simba's AI chat.
import { useEffect, useState } from 'react'
import { askFor } from '../content/daily'
import { ASK_LIMITS } from '../content/questions'
import { friendlyError } from '../data/backend'
import { useGameDay } from '../hooks/useGameDay'
import { useSettings } from '../hooks/useSettings'
import { nameOf, useWorld } from '../hooks/useWorld'
import type { CoupleDates, DailyAnswer, PhotoStory, SimbaTurn } from '../models/types'
import { DAILY_POINTS, daysBetween, gameDay, guessedRight, nextYearly, shiftDay, specialToday, streak, togetherDay } from '../utils/couple'

export const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

function usePartnerName() {
  const { role, partner } = useWorld()
  return partner?.displayName ?? nameOf(role === 'ut' ? 'satyam' : 'ut')
}

/** Photos while a panel is open. Also gives today's answer its photo points, whichever came first. */
export function usePhotos(count: number) {
  const { backend, user, daily } = useWorld()
  const today = useGameDay()
  const [list, setList] = useState<PhotoStory[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => backend.watchPhotos(setList, () => setError(true), count), [backend, count])
  const uid = user?.uid
  const added = Boolean(list?.some((p) => p.authorUid === uid && gameDay(p.createdAt ?? undefined) === today))
  const unmarked = daily.some((a) => a.uid === uid && a.day === today && !a.photo)
  useEffect(() => {
    if (uid && added && unmarked) backend.markDailyPhoto(uid, today).catch(() => undefined)
  }, [backend, uid, added, unmarked, today])
  return { list, error, added }
}

// ------------------------------------------------------------------ today's question

function Answer({ a, other, who, whose }: { a: DailyAnswer; other: DailyAnswer | undefined; who: string; whose: string }) {
  return (
    <div className="ask-answer">
      <span className="by">{who}</span>
      <p>
        {a.answer}
        {a.kind === 'quiz' && (a.correct ? ' ✅' : ' ❌')}
      </p>
      {a.kind === 'guess' && other && (
        <p className="fine">
          Guess for {whose}: {a.guess} {guessedRight(a, other) ? '✅' : '❌'}
        </p>
      )}
    </div>
  )
}

function Options({ options, value, onPick, label }: { options: string[]; value: string; onPick: (o: string) => void; label: string }) {
  return (
    <div className="ask-options" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} className={`btn ${value === o ? 'on' : ''}`} aria-pressed={value === o} onClick={() => onPick(o)}>
          {o}
        </button>
      ))}
    </div>
  )
}

export function TodayPanel({ onPhotos }: { onPhotos: () => void }) {
  const { backend, user, daily } = useWorld()
  const { toast, play } = useSettings()
  const partnerName = usePartnerName()
  const today = useGameDay()
  const { list: photos, added } = usePhotos(4)
  const [answer, setAnswer] = useState('')
  const [guess, setGuess] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setAnswer('')
    setGuess('')
  }, [today])
  if (!user) return null
  const ask = askFor(today)
  const mine = daily.find((a) => a.uid === user.uid && a.day === today)
  const theirs = daily.find((a) => a.uid !== user.uid && a.day === today)
  const run = streak(daily, today)
  const theirPhoto = photos?.some((p) => p.authorUid !== user.uid && gameDay(p.createdAt ?? undefined) === today)
  const earlier = [...new Set(daily.filter((a) => a.day < today).map((a) => a.day))].sort().reverse().slice(0, 30)

  const send = async () => {
    setBusy(true)
    const right = ask.kind === 'quiz' && ask.options?.[ask.answer ?? -1] === answer
    try {
      await backend.answerDaily(user.uid, { day: today, kind: ask.kind, question: ask.q, answer: answer.trim(), guess, correct: right })
      play(ask.kind === 'quiz' && !right ? 'bad' : 'good')
      toast(ask.kind !== 'quiz' ? 'Answered. See you tomorrow for the next one.' : right ? 'Correct! The cat is impressed.' : `Not this time. It was: ${ask.options?.[ask.answer ?? 0]}`, 'good')
    } catch (e) {
      toast(`Not saved: ${friendlyError(e)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lw">
      <div className="lw-card">
        <p className="streak">
          🔥 {run.now} {run.now === 1 ? 'day' : 'days'} in a row
        </p>
        <p className="fine">
          A day counts when you both answer. Best so far: {run.best}. A new question comes at 8:00 in Korea, 6:00 in Vietnam.
        </p>
      </div>

      <div className="lw-card">
        <p className="lw-card-title">{mine?.question ?? ask.q}</p>
        {mine ? (
          <>
            <div className="ask-pair">
              <Answer a={mine} other={theirs} who="You" whose={partnerName} />
              {theirs ? <Answer a={theirs} other={mine} who={partnerName} whose="you" /> : <p className="fine">Waiting for {partnerName}’s answer.</p>}
            </div>
            {theirs && theirs.question !== mine.question && <p className="fine">{partnerName}’s question was: {theirs.question}</p>}
            {mine.kind === 'quiz' && !mine.correct && ask.q === mine.question && <p className="fine">The right answer: {ask.options?.[ask.answer ?? 0]}</p>}
          </>
        ) : (
          <>
            {theirs && <p className="fine">{partnerName} has answered. You’ll see it after your own answer.</p>}
            {ask.kind === 'open' ? (
              <label className="field">
                <span>
                  Your answer <em className="fine">{answer.length}/{ASK_LIMITS.answer}</em>
                </span>
                <textarea rows={3} value={answer} maxLength={ASK_LIMITS.answer} onChange={(e) => setAnswer(e.target.value)} />
              </label>
            ) : (
              <>
                {ask.kind === 'guess' && <p>Your pick:</p>}
                <Options options={ask.options ?? []} value={answer} onPick={setAnswer} label="Your answer" />
                {ask.kind === 'guess' && (
                  <>
                    <p>What will {partnerName} pick?</p>
                    <Options options={ask.options ?? []} value={guess} onPick={setGuess} label={`Your guess for ${partnerName}`} />
                  </>
                )}
              </>
            )}
            <button className="btn btn-primary" disabled={busy || !answer.trim() || (ask.kind === 'guess' && !guess)} onClick={() => void send()}>
              Answer
            </button>
            <p className="fine">You can’t change it afterwards.</p>
          </>
        )}
      </div>

      <div className="lw-card">
        <p className="lw-card-title">📷 Photo of the day</p>
        <p className="fine">
          {added ? 'Yours is in.' : 'You haven’t added yours yet.'} {theirPhoto ? `${partnerName} added one.` : ''}
        </p>
        <button className="btn" onClick={onPhotos}>
          {added ? 'Look at our photos' : 'Add my photo'}
        </button>
      </div>

      <p className="fine">
        Coffee points: {DAILY_POINTS.answer} for answering, {DAILY_POINTS.both} more when you both did, {DAILY_POINTS.right} for a right quiz answer or a right guess, {DAILY_POINTS.photo} for a photo on a day you answered.
      </p>

      {earlier.length > 0 && (
        <details className="lw-closer">
          <summary>Earlier days</summary>
          {earlier.map((d) => {
            const a = daily.find((x) => x.day === d && x.uid === user.uid)
            const b = daily.find((x) => x.day === d && x.uid !== user.uid)
            return (
              <div key={d} className="lw-card">
                <p className="lw-card-title">
                  {(a ?? b)!.question} <span className="fine">· {longDate(d)}</span>
                </p>
                <div className="ask-pair">
                  {a ? <Answer a={a} other={b} who="You" whose={partnerName} /> : <p className="fine">You missed this one.</p>}
                  {b ? <Answer a={b} other={a} who={partnerName} whose="you" /> : <p className="fine">{partnerName} missed this one.</p>}
                </div>
              </div>
            )
          })}
        </details>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ special dates

const inDays = (n: number) => (n === 0 ? 'today! 🎉' : n === 1 ? 'tomorrow' : `in ${n} days`)

export function DatesPanel() {
  const { backend, user, couple } = useWorld()
  const { toast } = useSettings()
  const today = useGameDay()
  const [form, setForm] = useState<CoupleDates | null>(null)
  const [busy, setBusy] = useState(false)
  if (!user) return null
  const special = specialToday(couple, today)
  const since = couple?.since
  const started = since && since <= today
  const n = started ? togetherDay(since, today) : 0
  const next100 = Math.ceil((n + 1) / 100) * 100
  // the next one after today (today itself is celebrated above)
  const year = started ? nextYearly(since, shiftDay(today, 1)) : null
  const coming = [...(couple?.dates ?? [])].map((d) => ({ ...d, next: nextYearly(d.date, today) })).sort((a, b) => a.next.in - b.next.in)

  if (form)
    return (
      <div className="lw-card">
        <label className="field">
          <span>Together since</span>
          <input type="date" value={form.since} max="2100-01-01" onChange={(e) => setForm({ ...form, since: e.target.value })} />
        </label>
        <p>Other dates to remember</p>
        {form.dates.map((d, i) => {
          const set = (patch: Partial<typeof d>) => setForm({ ...form, dates: form.dates.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
          return (
            <div key={i} className="date-row">
              <input type="text" value={d.name} maxLength={40} placeholder="Birthday, first trip…" aria-label={`Name of date ${i + 1}`} onChange={(e) => set({ name: e.target.value })} />
              <input type="date" value={d.date} max="2100-01-01" aria-label={`Date ${i + 1}`} onChange={(e) => set({ date: e.target.value })} />
              <button className="btn btn-small btn-ghost" aria-label={`Remove date ${i + 1}`} onClick={() => setForm({ ...form, dates: form.dates.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
          )
        })}
        {form.dates.length < 8 && (
          <button className="btn btn-small" onClick={() => setForm({ ...form, dates: [...form.dates, { name: '', date: '' }] })}>
            Add a date
          </button>
        )}
        <div className="row">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              const dates = form.dates.map((d) => ({ name: d.name.trim(), date: d.date })).filter((d) => d.name || d.date)
              if (dates.some((d) => !d.name || !d.date)) return toast('Each date needs a name and a day.', 'error')
              setBusy(true)
              try {
                await backend.saveCouple(user.uid, { since: form.since, dates })
                setForm(null)
                toast('Dates saved for both of you.', 'good')
              } catch (e) {
                toast(`Not saved: ${friendlyError(e)}`, 'error')
              } finally {
                setBusy(false)
              }
            }}
          >
            Save
          </button>
          <button className="btn btn-ghost" onClick={() => setForm(null)}>
            Cancel
          </button>
        </div>
        <p className="fine">Either of you can change these. They are kept in your private database, not in the game’s public code.</p>
      </div>
    )

  return (
    <div className="lw">
      {special && <p className="lw-card streak">🎉 {special}!</p>}
      {started && year && (
        <div className="lw-card">
          <p className="streak">Day {n} together</p>
          <p>
            Since {longDate(since)}. Day {next100} is {inDays(next100 - n)}, on {longDate(shiftDay(today, next100 - n))}.
          </p>
          <p>
            {year.years} {year.years === 1 ? 'year' : 'years'} together {inDays(daysBetween(today, year.date))}, on {longDate(year.date)}.
          </p>
        </div>
      )}
      {coming.map((d) => (
        <div key={d.name + d.date} className="lw-row">
          <span>
            <strong>{d.name}</strong> · {longDate(d.next.date)}
          </span>
          <span>{inDays(d.next.in)}</span>
        </div>
      ))}
      {!since && coming.length === 0 && <p className="empty">No dates yet. Add the day it all began, birthdays, and anything worth counting down to.</p>}
      <button className="btn btn-primary" onClick={() => setForm({ since: since ?? '', dates: couple?.dates ?? [] })}>
        {since || coming.length ? 'Change our dates' : 'Add our dates'}
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ chat with Simba (AI)

// The talk is only kept while the game is open, per person.
const talks = new Map<string, SimbaTurn[]>()

export function SimbaChat() {
  const { backend, user } = useWorld()
  const { play } = useSettings()
  const uid = user?.uid ?? ''
  const [turns, setTurns] = useState<SimbaTurn[]>(() => talks.get(uid) ?? [])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const ask = backend.askSimba
  if (!ask) return <p className="lw-note">Simba is still learning to talk. This needs one more setup step before it works.</p>
  const send = async () => {
    const q = text.trim()
    if (!q || busy) return
    const before = turns
    setTurns([...before, { who: 'me', text: q }])
    setText('')
    setBusy(true)
    setProblem(null)
    try {
      const done: SimbaTurn[] = [...before, { who: 'me', text: q }, { who: 'simba', text: await ask(before, q) }]
      talks.set(uid, done)
      setTurns(done)
      play('woof')
    } catch (e) {
      setTurns(before)
      setText(q)
      setProblem(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="lw">
      <p className="lw-note">This Simba is an AI from Google. Google may read what you type here and use it to improve its products, so keep private things for your own chat 💬. It can be wrong, and it can’t see anything else in the game.</p>
      <div className="simba-log">
        <div role="log" aria-live="polite">
          {turns.length === 0 && <p className="empty">Say hello, ask for a joke, or ask how to say something in Vietnamese.</p>}
          {turns.map((t, i) => (
            <div key={i} className={`msg ${t.who === 'me' ? 'msg-mine' : ''}`}>
              <div className="bubble">
                <span className="msg-text">{t.text}</span>
              </div>
            </div>
          ))}
          {busy && <p className="chat-typing">Simba is thinking (tail moving)…</p>}
        </div>
      </div>
      {problem && (
        <p className="lw-note" role="alert">
          {problem}
        </p>
      )}
      <form
        className="reply-form"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Talk to Simba…" aria-label="Talk to Simba" />
        <button className="btn btn-small btn-primary" disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
    </div>
  )
}
