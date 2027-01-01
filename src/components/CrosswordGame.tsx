import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { buildCrossword, cellKey, cellsOf, crosswordEntries, crosswordGrade, type Placed, type Puzzle } from '../../shared/crossword.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { CROSSWORD_LANGUAGES } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { isDue, isWaiting } from '../../shared/srs.ts'
import { byReviewOrder, gameWords, senseStates } from '../../shared/wordGames.ts'
import { useMessages } from '../i18n.ts'
import { usePhone } from '../phone.ts'
import type { SubmitReview } from '../reviewWrites.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { useToday } from '../useToday.ts'
import { Choices } from './CharadesGame.tsx'
import { Icon } from './Icon.tsx'
import { LangPicker } from './LangPicker.tsx'

const M = defineMessages({
  'zh-Hant': {
    lang: '詞的語言', from: '從哪裡出題', sources: { review: '複習中', all: '全部卡片' }, count: '幾個詞',
    howTo: '先出已經到期的卡。到期的卡會算一次複習：自己寫出來是「記得」，填錯過或用過提示是「困難」，看答案是「忘了」。還沒到期的卡答對不會改變進度。',
    due: (n: number) => `現在有 ${n} 張到期的卡可以出`, start: '開始', few: '這裡的詞不夠排成一張填字，換個範圍試試。',
    across: '橫', down: '直', hint: '提示一個字母', reveal: '看答案', letters: (n: number) => `${n} 個字母`, grid: '填字格', cell: (r: number, c: number) => `第 ${r} 列第 ${c} 格`,
    solved: (n: number, all: number) => `完成 ${n} / ${all}`, done: '完成！', saved: (n: number) => `其中 ${n} 張記成一次複習。`, noneSaved: '沒有到期的卡，所以複習進度沒有改變。',
    again: '再來一張', setup: '改設定', own: '自己寫出來', helped: '有提示', shown: '看了答案', wrong: '有字母不對',
  },
  en: {
    lang: 'Word language', from: 'Take words from', sources: { review: 'In review', all: 'All cards' }, count: 'Words',
    howTo: 'Due cards come first and count as a review: solved on your own is “Good”, after a mistake or hint “Hard”, and showing the answer “Again”. Solving a card that is not due changes nothing.',
    due: (n: number) => `${n} due cards can be used now`, start: 'Start', few: 'Not enough words here to build a crossword. Try another source.',
    across: 'Across', down: 'Down', hint: 'Give me a letter', reveal: 'Show answer', letters: (n: number) => `${n} letters`, grid: 'Crossword grid', cell: (r: number, c: number) => `Row ${r}, column ${c}`,
    solved: (n: number, all: number) => `${n} of ${all} done`, done: 'Finished!', saved: (n: number) => `${n} counted as a review.`, noneSaved: 'No cards were due, so your reviews have not changed.',
    again: 'New crossword', setup: 'Change setup', own: 'On your own', helped: 'With help', shown: 'Answer shown', wrong: 'Some letters are wrong',
  },
  id: {
    lang: 'Bahasa kata', from: 'Ambil kata dari', sources: { review: 'Sedang diulas', all: 'Semua kartu' }, count: 'Jumlah kata',
    howTo: 'Kartu yang jatuh tempo muncul lebih dulu dan dihitung sebagai ulasan: dijawab sendiri “Good”, setelah salah atau memakai petunjuk “Hard”, melihat jawaban “Again”. Menjawab kartu yang belum jatuh tempo tidak mengubah apa pun.',
    due: (n: number) => `${n} kartu jatuh tempo bisa dipakai sekarang`, start: 'Mulai', few: 'Kata di sini belum cukup untuk teka-teki silang. Coba sumber lain.',
    across: 'Mendatar', down: 'Menurun', hint: 'Beri satu huruf', reveal: 'Lihat jawaban', letters: (n: number) => `${n} huruf`, grid: 'Kotak teka-teki', cell: (r: number, c: number) => `Baris ${r}, kolom ${c}`,
    solved: (n: number, all: number) => `Selesai ${n} dari ${all}`, done: 'Selesai!', saved: (n: number) => `${n} dihitung sebagai ulasan.`, noneSaved: 'Tidak ada kartu jatuh tempo, jadi ulasan tidak berubah.',
    again: 'Teka-teki baru', setup: 'Ubah pengaturan', own: 'Dijawab sendiri', helped: 'Dengan bantuan', shown: 'Jawaban dilihat', wrong: 'Ada huruf yang salah',
  },
  ko: {
    lang: '단어 언어', from: '출제 범위', sources: { review: '복습 중', all: '모든 카드' }, count: '단어 수',
    howTo: '복습할 때가 된 카드가 먼저 나오고 복습으로 기록됩니다. 혼자 풀면 “Good”, 틀렸거나 힌트를 쓰면 “Hard”, 정답을 보면 “Again”입니다. 아직 때가 되지 않은 카드는 맞혀도 바뀌지 않습니다.',
    due: (n: number) => `지금 복습할 카드 ${n}장을 쓸 수 있습니다`, start: '시작', few: '십자말풀이를 만들 단어가 부족합니다. 다른 범위를 선택하세요.',
    across: '가로', down: '세로', hint: '글자 하나 보기', reveal: '정답 보기', letters: (n: number) => `${n}글자`, grid: '십자말풀이 칸', cell: (r: number, c: number) => `${r}행 ${c}열`,
    solved: (n: number, all: number) => `${all}개 중 ${n}개 완료`, done: '완료!', saved: (n: number) => `${n}장이 복습으로 기록되었습니다.`, noneSaved: '복습할 카드가 없어 진도는 바뀌지 않았습니다.',
    again: '새 문제', setup: '설정 변경', own: '혼자 풀었음', helped: '도움을 받음', shown: '정답을 봄', wrong: '틀린 글자가 있습니다',
  },
})

const COUNTS = [5, 8, 12]
/** 手機一排最多 11 格，格子才點得到 */
const PHONE_SIZE = 11
const DESKTOP_SIZE = 15

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  langs: readonly string[]
  submitReview: SubmitReview
}

/** 填字遊戲：先出到期的卡，用挖空的例句與定義當題目；到期的卡答完記一次複習。 */
export function CrosswordGame({ graph, progress, settings, updateSettings, langs, submitReview }: Props) {
  const m = useMessages(M)
  const today = useToday()
  const size = usePhone() ? PHONE_SIZE : DESKTOP_SIZE
  const options = CROSSWORD_LANGUAGES.filter((l) => langs.includes(l))
  const choices = options.length ? options : CROSSWORD_LANGUAGES
  const lang = choices.includes(settings.lastLang) ? settings.lastLang : choices[0]
  const [source, setSource] = useState<'review' | 'all'>('review')
  const [count, setCount] = useState(8)
  const [puzzle, setPuzzle] = useState<Puzzle>()
  const [failed, setFailed] = useState(false)

  const entries = useMemo(
    () => crosswordEntries(byReviewOrder(gameWords(graph, senseStates(progress), lang, settings.systemLang).filter((w) => source === 'all' || w.state), today), size),
    [graph, progress, lang, settings.systemLang, source, today, size],
  )
  const due = entries.filter((e) => e.source.state && isDue(e.source.state, today)).length

  const start = () => {
    const next = buildCrossword(entries, count, size)
    setPuzzle(next)
    setFailed(!next)
    window.scrollTo({ top: 0 })
  }

  if (puzzle)
    return <Board key={puzzle.words.map((w) => `${w.row},${w.col},${w.answer}`).join(' ')} puzzle={puzzle} lang={lang} settings={settings} progress={progress} submitReview={submitReview} onAgain={start} onSetup={() => setPuzzle(undefined)} />

  return (
    <div className="panel practice-form game-setup">
      <p className="muted small">{m.howTo}</p>
      <LangPicker label={m.lang} value={lang} langs={choices} onChange={(lastLang) => updateSettings({ lastLang })} />
      <Choices label={m.from} value={source} options={(['review', 'all'] as const).map((v) => ({ value: v, label: m.sources[v] }))} onChange={setSource} />
      <Choices label={m.count} value={count} options={COUNTS.map((v) => ({ value: v, label: String(v) }))} onChange={setCount} />
      <p className="muted small">{failed || entries.length < 2 ? m.few : m.due(due)}</p>
      <button type="button" className="primary" disabled={entries.length < 2} onClick={start}>
        {m.start} <Icon name="arrowRight" size={16} />
      </button>
    </div>
  )
}

type Outcome = 'own' | 'helped' | 'shown'

function Board({ puzzle, lang, settings, progress, submitReview, onAgain, onSetup }: { puzzle: Puzzle; lang: string; settings: Settings; progress: ReviewState[]; submitReview: SubmitReview; onAgain: () => void; onSetup: () => void }) {
  const m = useMessages(M)
  const today = useToday()
  const inputRef = useRef<HTMLInputElement>(null)
  const clueRef = useRef<HTMLDivElement>(null)
  const words = puzzle.words
  const solution = useMemo(() => new Map(words.flatMap((w) => cellsOf(w).map((k, i) => [k, [...w.answer][i]] as const))), [words])
  const numbers = useMemo(() => new Map(words.map((w) => [cellKey(w.row, w.col), w.number])), [words])
  const [letters, setLetters] = useState<ReadonlyMap<string, string>>(new Map())
  /** 提示或看答案給的字母 */
  const [given, setGiven] = useState<ReadonlySet<string>>(new Set())
  const [mistakes, setMistakes] = useState<ReadonlySet<number>>(new Set())
  const [outcomes, setOutcomes] = useState<ReadonlyMap<number, Outcome>>(new Map())
  const [saved, setSaved] = useState(0)
  const [active, setActive] = useState(0)
  const [cursor, setCursor] = useState(0)

  const word = words[active]
  const cells = cellsOf(word)
  const here = cells[Math.min(cursor, cells.length - 1)]
  const locked = new Set([...outcomes.keys()].flatMap((i) => cellsOf(words[i])))
  const finished = outcomes.size === words.length
  const filled = cells.every((k) => letters.get(k))
  const wrong = !outcomes.has(active) && filled

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  // 目前的格子要看得到：上面是題目，下面是手機鍵盤或分頁列
  useEffect(() => {
    if (!inputRef.current || !clueRef.current) return
    const cell = inputRef.current.getBoundingClientRect()
    const top = Math.max(clueRef.current.getBoundingClientRect().bottom, 0)
    const tabs = document.querySelector('.tabbar')?.getBoundingClientRect()
    const bottom = Math.min(window.visualViewport?.height ?? window.innerHeight, tabs?.height ? tabs.top : window.innerHeight)
    if (cell.top < top) window.scrollBy({ top: cell.top - top - cell.height })
    else if (cell.bottom > bottom) window.scrollBy({ top: cell.bottom - bottom + cell.height })
  }, [here])

  const go = (index: number, at?: number) => {
    setActive(index)
    const list = cellsOf(words[index])
    const empty = list.findIndex((k) => !letters.get(k))
    setCursor(at ?? Math.max(empty, 0))
    inputRef.current?.focus({ preventScroll: true })
  }

  /** 填入後看有沒有詞完成；完成的詞鎖住，到期的卡記一次複習 */
  const settle = (next: ReadonlyMap<string, string>, givenNow: ReadonlySet<string>, mistakesNow: ReadonlySet<number>, revealed?: number) => {
    const done = new Map(outcomes)
    let reviews = 0
    words.forEach((w, i) => {
      if (done.has(i)) return
      const list = cellsOf(w)
      if (!list.every((k) => next.get(k) === solution.get(k))) return
      const help = { revealed: i === revealed, mistake: mistakesNow.has(i), hinted: list.some((k) => givenNow.has(k)) }
      done.set(i, help.revealed ? 'shown' : help.mistake || help.hinted ? 'helped' : 'own')
      if (record(w, crosswordGrade(help))) reviews++
    })
    if (done.size !== outcomes.size) setOutcomes(done)
    if (reviews) setSaved((n) => n + reviews)
    return done
  }

  /** 沒在複習的卡不會因為玩遊戲開始複習；還沒到期的答對也不改 */
  const record = (w: Placed, grade: ReturnType<typeof crosswordGrade>): boolean => {
    const item = { itemType: 'sense' as const, itemId: w.source.word.sense.id }
    const state = progress.find((s) => s.itemType === 'sense' && s.itemId === item.itemId)
    if (!state || state.archived || (grade > 1 && isWaiting(state, today))) return false
    submitReview(item, state, grade, settings.reviewAnchor)
    return true
  }

  const type = (letter: string) => {
    if (finished || outcomes.has(active)) return
    const next = new Map(letters)
    if (!locked.has(here)) next.set(here, letter)
    setLetters(next)
    const full = cells.every((k) => next.get(k))
    const right = cells.every((k) => next.get(k) === solution.get(k))
    const missed = full && !right ? new Set(mistakes).add(active) : mistakes
    if (missed !== mistakes) setMistakes(missed)
    const done = settle(next, given, missed)
    if (full && right) {
      const following = [...words.keys()].map((i) => (active + 1 + i) % words.length).find((i) => !done.has(i))
      if (following !== undefined) {
        setActive(following)
        setCursor(Math.max(cellsOf(words[following]).findIndex((k) => !next.get(k)), 0))
      }
      return
    }
    // 下一個空格；後面都滿了就停在最後
    const after = cells.findIndex((k, i) => i > cursor && !next.get(k))
    setCursor(after >= 0 ? after : Math.min(cursor + 1, cells.length - 1))
  }

  const erase = () => {
    if (finished || outcomes.has(active)) return
    const next = new Map(letters)
    const target = letters.get(here) && !locked.has(here) ? cursor : Math.max(cursor - 1, 0)
    if (!locked.has(cells[target])) next.delete(cells[target])
    setLetters(next)
    setCursor(target)
  }

  const give = (keys: string[], revealed?: number) => {
    const next = new Map(letters)
    const gifts = new Set(given)
    for (const k of keys) {
      if (next.get(k) === solution.get(k)) continue
      next.set(k, solution.get(k)!)
      gifts.add(k)
    }
    setLetters(next)
    setGiven(gifts)
    settle(next, gifts, mistakes, revealed)
    inputRef.current?.focus({ preventScroll: true })
  }
  const hint = () => {
    const k = cells.find((key) => letters.get(key) !== solution.get(key))
    if (k) give([k])
  }

  const pick = (row: number, col: number) => {
    const key = cellKey(row, col)
    const through = [...words.keys()].filter((i) => cellsOf(words[i]).includes(key))
    // 再點同一格就換方向
    const next = key === here && through.length > 1 ? through.find((i) => i !== active)! : through.includes(active) ? active : through[0]
    go(next, cellsOf(words[next]).indexOf(key))
  }

  const move = (dr: number, dc: number) => {
    const [row, col] = here.split(',').map(Number)
    const key = cellKey(row + dr, col + dc)
    if (!solution.has(key)) return
    const along = (i: number) => words[i].down === (dr !== 0)
    const through = [...words.keys()].filter((i) => cellsOf(words[i]).includes(key))
    const next = through.includes(active) ? active : (through.find(along) ?? through[0])
    go(next, cellsOf(words[next]).indexOf(key))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (arrows[e.key]) move(...arrows[e.key])
    else if (e.key === 'Enter') go((active + 1) % words.length)
    else return
    e.preventDefault()
  }

  const clue = (w: Placed) => (
    <>
      {w.clue.sentence && (
        <span className="crossword-sentence" lang={lang}>
          {w.clue.sentence}
        </span>
      )}
      <span className={w.clue.sentence ? 'muted small' : undefined} lang={settings.systemLang}>
        {w.clue.definition}
      </span>
    </>
  )
  const name = (w: Placed) => `${w.number} ${w.down ? m.down : m.across}`

  if (finished)
    return (
      <div className="panel game-result">
        <h2>{m.done}</h2>
        <p className="muted small">{saved ? m.saved(saved) : m.noneSaved}</p>
        <ul className="game-words">
          {words.map((w, i) => (
            <li key={w.answer}>
              <span className={outcomes.get(i) === 'own' ? 'game-mark is-right' : 'game-mark'}>{m[outcomes.get(i)!]}</span>
              <strong lang={lang}>{w.source.word.lexeme.form}</strong>
              <span className="muted small">{w.clue.definition}</span>
            </li>
          ))}
        </ul>
        <div className="row wrap">
          <button type="button" className="primary" onClick={onAgain}>
            <Icon name="shuffle" size={16} /> {m.again}
          </button>
          <button type="button" onClick={onSetup}>
            {m.setup}
          </button>
        </div>
      </div>
    )

  const [hereRow, hereCol] = here.split(',').map(Number)
  return (
    <div className="crossword">
      <div className="crossword-main">
        <div ref={clueRef} className="panel crossword-clue">
          <div className="row spread">
            <strong>{name(word)}</strong>
            <span className="muted small tabular">
              {m.letters(cells.length)}　{m.solved(outcomes.size, words.length)}
            </span>
          </div>
          <p>{clue(word)}</p>
          <div className="row wrap">
            <button type="button" className="small" disabled={outcomes.has(active)} onClick={hint}>
              {m.hint}
            </button>
            <button type="button" className="small" disabled={outcomes.has(active)} onClick={() => give(cells, active)}>
              {m.reveal}
            </button>
            <span className="error-text small" role="status">
              {wrong ? m.wrong : ''}
            </span>
          </div>
        </div>
        <div className="crossword-grid" role="group" aria-label={m.grid} style={{ '--cols': puzzle.cols, '--rows': puzzle.rows } as CSSProperties}>
          {[...solution.keys()].map((key) => {
            const [row, col] = key.split(',').map(Number)
            const state = [
              'crossword-cell',
              cells.includes(key) ? 'in-word' : '',
              key === here ? 'is-here' : '',
              locked.has(key) ? 'is-done' : '',
              given.has(key) ? 'is-given' : '',
              wrong && cells.includes(key) && !locked.has(key) ? 'is-wrong' : '',
            ]
            return (
              <button
                key={key}
                type="button"
                tabIndex={-1}
                className={state.filter(Boolean).join(' ')}
                style={{ gridRow: row + 1, gridColumn: col + 1 }}
                aria-label={`${m.cell(row + 1, col + 1)} ${letters.get(key) ?? ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(row, col)}
              >
                {numbers.has(key) && <span className="crossword-number">{numbers.get(key)}</span>}
                <span lang={lang}>{letters.get(key)?.toLocaleUpperCase()}</span>
              </button>
            )
          })}
          {/* 真正接收輸入的欄位：留一個空白字元，手機鍵盤的刪除鍵才有反應 */}
          <input
            ref={inputRef}
            className="crossword-input"
            style={{ gridRow: hereRow + 1, gridColumn: hereCol + 1 }}
            value=" "
            lang={lang}
            aria-label={`${name(word)} ${word.clue.sentence ?? word.clue.definition}`}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            onKeyDown={onKeyDown}
            onChange={(e) => {
              const text = e.target.value
              if (!text) return erase()
              const letter = [...text.normalize('NFC').toLocaleLowerCase()].filter((ch) => /\p{L}/u.test(ch)).at(-1)
              if (letter) type(letter)
            }}
          />
        </div>
      </div>
      <div className="panel crossword-clues">
        {[false, true].map((down) => (
          <section key={String(down)}>
            <h3>{down ? m.down : m.across}</h3>
            <ol>
              {words.map(
                (w, i) =>
                  w.down === down && (
                    <li key={w.answer}>
                      <button type="button" className={[i === active ? 'active' : '', outcomes.has(i) ? 'is-done' : ''].filter(Boolean).join(' ')} onMouseDown={(e) => e.preventDefault()} onClick={() => go(i)}>
                        <strong className="tabular">{w.number}</strong>
                        <span>{clue(w)}</span>
                      </button>
                    </li>
                  ),
              )}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}
