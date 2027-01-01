import { useEffect, useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import type { ReviewState } from '../../shared/model.ts'
import { drawWords, gameWords, senseStates, type GameWord } from '../../shared/wordGames.ts'
import { useMessages } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { FilterPicker } from './FilterPicker.tsx'
import { Icon } from './Icon.tsx'
import { LangPicker } from './LangPicker.tsx'

const M = defineMessages({
  'zh-Hant': {
    lang: '詞的語言', from: '從哪裡抽', sources: { review: '複習中', all: '全部卡片', pick: '自己選' }, pick: '要用的詞',
    count: '抽幾張', time: '時間', noLimit: '不限時', minutes: (n: number) => `${n} 分鐘`,
    howTo: '把手機給表演的人看。表演的人用動作或說明讓別人猜，不能說出這個詞。這裡的結果不影響複習。',
    start: '開始', few: '這裡還沒有有定義的卡，換個語言或範圍試試。',
    got: '猜對', skip: '跳過', quit: '結束', left: (i: number, n: number) => `第 ${i} 張，共 ${n} 張`, seconds: (s: number) => `剩下 ${s} 秒`,
    result: (n: number, all: number) => `猜對 ${n} 個，共玩了 ${all} 個`, timeUp: '時間到！', again: '再玩一次', setup: '改設定', right: '猜對', skipped: '跳過',
  },
  en: {
    lang: 'Word language', from: 'Draw from', sources: { review: 'In review', all: 'All cards', pick: 'My choice' }, pick: 'Words to use',
    count: 'Cards', time: 'Time', noLimit: 'No limit', minutes: (n: number) => `${n} min`,
    howTo: 'Show the phone to the person acting. They act or explain without saying the word, and the others guess. Results here do not change your reviews.',
    start: 'Start', few: 'No cards with a definition here yet. Try another language or source.',
    got: 'Got it', skip: 'Skip', quit: 'Finish', left: (i: number, n: number) => `Card ${i} of ${n}`, seconds: (s: number) => `${s} seconds left`,
    result: (n: number, all: number) => `${n} guessed out of ${all} played`, timeUp: 'Time is up!', again: 'Play again', setup: 'Change setup', right: 'Guessed', skipped: 'Skipped',
  },
  id: {
    lang: 'Bahasa kata', from: 'Ambil dari', sources: { review: 'Sedang diulas', all: 'Semua kartu', pick: 'Pilih sendiri' }, pick: 'Kata yang dipakai',
    count: 'Jumlah kartu', time: 'Waktu', noLimit: 'Tanpa batas', minutes: (n: number) => `${n} menit`,
    howTo: 'Tunjukkan ponsel kepada pemeran. Ia memperagakan atau menjelaskan tanpa menyebut katanya, dan yang lain menebak. Hasilnya tidak memengaruhi ulasan.',
    start: 'Mulai', few: 'Belum ada kartu dengan definisi di sini. Coba bahasa atau sumber lain.',
    got: 'Benar', skip: 'Lewati', quit: 'Selesai', left: (i: number, n: number) => `Kartu ${i} dari ${n}`, seconds: (s: number) => `Sisa ${s} detik`,
    result: (n: number, all: number) => `${n} tertebak dari ${all} kartu`, timeUp: 'Waktu habis!', again: 'Main lagi', setup: 'Ubah pengaturan', right: 'Tertebak', skipped: 'Dilewati',
  },
  ko: {
    lang: '단어 언어', from: '고를 범위', sources: { review: '복습 중', all: '모든 카드', pick: '직접 선택' }, pick: '사용할 단어',
    count: '카드 수', time: '시간', noLimit: '제한 없음', minutes: (n: number) => `${n}분`,
    howTo: '휴대폰을 표현하는 사람에게 보여 주세요. 단어를 말하지 않고 몸짓이나 설명으로 알려 주면 다른 사람이 맞힙니다. 결과는 복습에 영향을 주지 않습니다.',
    start: '시작', few: '정의가 있는 카드가 없습니다. 다른 언어나 범위를 선택하세요.',
    got: '정답', skip: '건너뛰기', quit: '끝내기', left: (i: number, n: number) => `${n}장 중 ${i}번째`, seconds: (s: number) => `${s}초 남음`,
    result: (n: number, all: number) => `${all}개 중 ${n}개 정답`, timeUp: '시간 종료!', again: '다시 하기', setup: '설정 변경', right: '정답', skipped: '건너뜀',
  },
})

const COUNTS = [5, 10, 15, 20]
const MINUTES = [0, 1, 2, 3]
type Source = 'review' | 'all' | 'pick'

interface Round {
  cards: GameWord[]
  /** 已經玩過的：猜對或跳過 */
  results: boolean[]
  /** 結束的時間（毫秒）；不限時沒有 */
  endsAt?: number
  over?: 'done' | 'time'
}

/** 你演我猜：隨機抽卡，一個人看、其他人猜。不寫任何進度。 */
export function CharadesGame({ graph, progress, settings, updateSettings, langs }: { graph: ContentGraph; progress: ReviewState[]; settings: Settings; updateSettings: UpdateSettings; langs: readonly string[] }) {
  const m = useMessages(M)
  const lang = settings.lastLang
  const words = useMemo(() => gameWords(graph, senseStates(progress), lang, settings.systemLang), [graph, progress, lang, settings.systemLang])
  const [source, setSource] = useState<Source>('review')
  const [picked, setPicked] = useState<string[]>([])
  const [count, setCount] = useState(10)
  const [minutes, setMinutes] = useState(0)
  const [round, setRound] = useState<Round>()
  const [now, setNow] = useState(0)

  const pool = source === 'all' ? words : source === 'review' ? words.filter((w) => w.state) : words.filter((w) => picked.includes(w.word.sense.id))

  useEffect(() => {
    if (!round?.endsAt || round.over) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= round.endsAt!) setRound((r) => (r && !r.over ? { ...r, over: 'time' } : r))
    }, 250)
    return () => window.clearInterval(timer)
  }, [round?.endsAt, round?.over])

  const start = () => {
    const at = Date.now()
    setNow(at)
    setRound({ cards: drawWords(pool, count), results: [], ...(minutes ? { endsAt: at + minutes * 60_000 } : {}) })
    window.scrollTo({ top: 0 })
  }
  const answer = (right: boolean) =>
    setRound((r) => {
      if (!r || r.over) return r
      const results = [...r.results, right]
      return { ...r, results, ...(results.length === r.cards.length ? { over: 'done' as const } : {}) }
    })

  if (!round)
    return (
      <div className="panel practice-form game-setup">
        <p className="muted small">{m.howTo}</p>
        <LangPicker
          label={m.lang}
          value={lang}
          langs={langs}
          onChange={(lastLang) => {
            setPicked([])
            updateSettings({ lastLang })
          }}
        />
        <Choices label={m.from} value={source} options={(['review', 'all', 'pick'] as const).map((v) => ({ value: v, label: m.sources[v] }))} onChange={setSource} />
        {source === 'pick' && words.length > 0 && (
          <FilterPicker key={lang} label={m.pick} options={words.map((w) => ({ value: w.word.sense.id, label: `${w.word.lexeme.form}　${w.definition}` }))} selected={picked} onChange={setPicked} />
        )}
        <Choices label={m.count} value={count} options={COUNTS.map((v) => ({ value: v, label: String(v) }))} onChange={setCount} />
        <Choices label={m.time} value={minutes} options={MINUTES.map((v) => ({ value: v, label: v ? m.minutes(v) : m.noLimit }))} onChange={setMinutes} />
        {!pool.length && source !== 'pick' && <p className="muted small">{m.few}</p>}
        <button type="button" className="primary" disabled={!pool.length} onClick={start}>
          {m.start} <Icon name="arrowRight" size={16} />
        </button>
      </div>
    )

  if (round.over) {
    const played = round.cards.slice(0, round.results.length)
    return (
      <div className="panel game-result">
        {round.over === 'time' && <p className="card-kicker">{m.timeUp}</p>}
        <h2>{m.result(round.results.filter(Boolean).length, played.length)}</h2>
        <ul className="game-words">
          {played.map((c, i) => (
            <li key={c.word.sense.id}>
              <span className={round.results[i] ? 'game-mark is-right' : 'game-mark'}>
                <Icon name={round.results[i] ? 'check' : 'arrowRight'} size={14} /> {round.results[i] ? m.right : m.skipped}
              </span>
              <strong lang={c.word.lexeme.lang}>{c.word.lexeme.form}</strong>
              <span className="muted small">{c.definition}</span>
            </li>
          ))}
        </ul>
        <div className="row wrap">
          <button type="button" className="primary" onClick={start}>
            <Icon name="shuffle" size={16} /> {m.again}
          </button>
          <button type="button" onClick={() => setRound(undefined)}>
            {m.setup}
          </button>
        </div>
      </div>
    )
  }

  const at = round.results.length
  const card = round.cards[at]
  const seconds = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : undefined
  return (
    <div className="charades">
      <div className="row spread">
        <span className="muted small tabular">{m.left(at + 1, round.cards.length)}</span>
        {seconds !== undefined && (
          <span className={seconds <= 10 ? 'game-clock is-short' : 'game-clock'} role="timer" aria-label={m.seconds(seconds)}>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </span>
        )}
        <button type="button" className="link small" onClick={() => setRound({ ...round, over: 'done' })}>
          {m.quit}
        </button>
      </div>
      <article key={card.word.sense.id} className="panel charades-card" aria-live="polite">
        <div className="charades-word" lang={card.word.lexeme.lang}>
          {card.word.lexeme.form}
        </div>
        <p lang={settings.systemLang}>{card.definition}</p>
      </article>
      <div className="charades-actions">
        <button type="button" onClick={() => answer(false)}>
          {m.skip}
        </button>
        <button type="button" className="primary" onClick={() => answer(true)}>
          <Icon name="check" size={18} /> {m.got}
        </button>
      </div>
    </div>
  )
}

/** 一排選一個的膠囊按鈕 */
export function Choices<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="pills" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'pill active' : 'pill'} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
