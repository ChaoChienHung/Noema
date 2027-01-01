import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useToday } from '../useToday.ts'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { GRADE_BUTTONS, GRADE_LABELS, MAX_MASTERY_LEVEL, masteryOf, review, type Grade } from '../../shared/srs.ts'
import { answerQuestion } from '../../shared/senseReview.ts'
import { CORRECT_GRADE, WRONG_GRADE, questionExercise, symbolExercise } from '../../shared/exercise.ts'
import type { SubmitReview } from '../reviewWrites.ts'
import { SenseGroup } from '../components/WordDetail.tsx'
import { CardPeek } from '../components/CardPeek.tsx'
import { usePeek } from '../peek.ts'
import { usePhone } from '../phone.ts'
import { startTrail } from '../bookmarks.ts'
import { FitText, FitTitle } from '../components/FitText.tsx'
import { Icon } from '../components/Icon.tsx'
import { CopyId } from '../components/CopyId.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { QuestionCoach } from '../components/QuestionCoach.tsx'
import { REVIEW_TYPES, reviewItemId, type ReviewFilter, type ReviewItem, type ReviewQueue, type ReviewType } from '../reviewQueue.ts'
import { createPortal } from 'react-dom'
import { FilterPicker } from '../components/FilterPicker.tsx'
import type { Settings, UpdateSettings } from '../settings.ts'
import { canSpeak, speak } from '../speech.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { grammarName } from '../../shared/grammar.ts'
import { reviewTargets } from '../../shared/questionLinks.ts'

const M = defineMessages({
  'zh-Hant': {
    filters: { all: '全部', sense: '單字卡', mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '句子改寫', symbol: '字母' } as Record<ReviewFilter, string>,
    days: (n: number) => `${n} 天`,
    months: (n: number) => `${n} 個月`,
    years: (n: string) => `${n} 年`,
    graduate: (label: ReactNode) => <>{label} 已熟練了！</>,
    graduateHint: '已熟練的卡照樣留在複習裡，大約每半年出現一次。不想再複習可以在「卡庫」封存（字母與題目在「擴充」）。',
    gotIt: '知道了',
    linkedUpdated: (forms: string) => `已一起更新：${forms}`,
    linkedWaiting: '考的單字或文法還沒到期，答對不更新。',
    types: '題型',
    today: '今天',
    progress: (done: number, left: number) => `今天已複習 ${done} 題，還有 ${left} 題`,
    due: '到期',
    reviewing: '複習中',
    mastered: '已熟練',
    buried: (n: number) => `同一個詞今天只出一張，${n} 張延到明天。`,
    allDone: (what: string | undefined) => `今天的${what ?? '複習'}都完成了`,
    total: (n: number, cards: boolean) => `共 ${n} ${cards ? '張' : '題'}，明天再來。`,
    showAllDue: (n: number) => `看全部題型（還有 ${n} 項到期）`,
    noneChosen: '沒有選題型',
    allLocked: (n: number) => `${n} 張複習中的卡已鎖定`,
    allLockedHint: (lang: string) => `這些卡還沒有${lang}的定義。補上定義，或把系統語言切回來，就會接著原本的進度複習。`,
    lockedRail: (n: number, lang: string) => `另有 ${n} 張缺${lang}定義，已鎖定。`,
    goLocked: '去補定義',
    nothingYet: (what: string | undefined) => `還沒有${what ?? '複習項目'}`,
    chooseTypes: '在右邊的「題型」選要複習哪些。',
    addWords: '到「卡庫」新增單字，或載入內容包。',
    howItWorks: '「卡庫」新增的單字卡、「擴充」頁的字母與題目，會依記憶排程（FSRS）回到這裡。',
    showAll: '查看全部',
    goWords: '前往卡庫新增單字',
    goPacks: '前往擴充',
    noExercise: '這個項目沒有足夠的資料出題。',
    card: '單字卡',
    otherSenses: (form: string, n: number) => `「${form}」還有 ${n} 個其他意思，在卡庫裡看。`,
    play: (text: string) => `播放 ${text}`,
    playTitle: '播放',
    details: '詳細',
    reveal: '顯示答案',
  },
  en: {
    filters: { all: 'All', sense: 'Word cards', mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Rewrite', symbol: 'Letters' } as Record<ReviewFilter, string>,
    days: (n: number) => `${n}d`,
    months: (n: number) => `${n}mo`,
    years: (n: string) => `${n}y`,
    graduate: (label: ReactNode) => <>{label} is mastered!</>,
    graduateHint: 'Mastered cards stay in review and come back about every six months. To stop reviewing one, archive it in Library (letters and questions in Explore).',
    gotIt: 'Got it',
    linkedUpdated: (forms: string) => `Also updated: ${forms}`,
    linkedWaiting: 'The linked words or grammar are not due yet, so a correct answer leaves them unchanged.',
    types: 'Types',
    today: 'Today',
    progress: (done: number, left: number) => `${done} reviewed today, ${left} to go`,
    due: 'Due',
    reviewing: 'Reviewing',
    mastered: 'Mastered',
    buried: (n: number) => `One card per word per day; ${n} moved to tomorrow.`,
    allDone: (what: string | undefined) => `${what ? `${what}: all` : 'All'} done for today`,
    total: (n: number, cards: boolean) => `${n} ${cards ? 'card' : 'item'}${n === 1 ? '' : 's'}. See you tomorrow.`,
    showAllDue: (n: number) => `Show all types (${n} more due)`,
    noneChosen: 'No types selected',
    allLocked: (n: number) => `${n} card${n === 1 ? '' : 's'} in review ${n === 1 ? 'is' : 'are'} locked`,
    allLockedHint: (lang: string) => `No definition in ${lang} yet. Add one, or switch the system language back, to continue where you left off.`,
    lockedRail: (n: number, lang: string) => `${n} more locked: no definition in ${lang}.`,
    goLocked: 'Add definitions',
    nothingYet: (what: string | undefined) => `No ${what?.toLowerCase() ?? 'review items'} yet`,
    chooseTypes: 'Pick what to review under “Types” on the right.',
    addWords: 'Add words in Library, or load a content pack.',
    howItWorks: 'Word cards from Library and letters and questions from Explore come back here on a memory schedule (FSRS).',
    showAll: 'Show all',
    goWords: 'Add words in Library',
    goPacks: 'Go to Explore',
    noExercise: "There isn't enough data to make an exercise from this item.",
    card: 'Word card',
    otherSenses: (form: string, n: number) => `“${form}” has ${n} other meaning${n === 1 ? '' : 's'}; see them in Library.`,
    play: (text: string) => `Play ${text}`,
    playTitle: 'Play',
    details: 'Details',
    reveal: 'Show answer',
  },
  id: {
    filters: { all: 'Semua', sense: 'Kartu kata', mcq: 'Pilihan ganda', multi_select: 'Pilih semua jawaban', fill_in_blank: 'Isi bagian kosong', transform: 'Tulis ulang', symbol: 'Huruf' },
    days: (n: number) => `${n} hari`, months: (n: number) => `${n} bulan`, years: (n: string) => `${n} tahun`,
    graduate: (label: ReactNode) => <>{label} sudah dikuasai!</>, linkedUpdated: (forms: string) => `Ikut diperbarui: ${forms}`, linkedWaiting: 'Kata atau tata bahasa terkait belum jatuh tempo, jadi jawaban benar tidak mengubahnya.', graduateHint: 'Kartu yang dikuasai tetap muncul dalam ulasan sekitar setiap enam bulan. Arsipkan kartu jika tidak ingin mengulasnya lagi.', gotIt: 'Mengerti', types: 'Jenis', today: 'Hari ini',
    progress: (done: number, left: number) => `${done} diulas hari ini, ${left} tersisa`, due: 'Jatuh tempo', reviewing: 'Sedang diulas', mastered: 'Dikuasai', buried: (n: number) => `Satu kartu per kata per hari; ${n} ditunda hingga besok.`,
    allDone: (what: string | undefined) => `${what ?? 'Ulasan'} hari ini selesai`, total: (n: number, cards: boolean) => `${n} ${cards ? 'kartu' : 'item'}. Sampai besok.`, showAllDue: (n: number) => `Tampilkan semua jenis (${n} lagi jatuh tempo)`,
    allLocked: (n: number) => `${n} kartu ulasan terkunci`, allLockedHint: (lang: string) => `Belum ada definisi dalam ${lang}. Tambahkan definisi, atau kembalikan bahasa sistem, untuk melanjutkan progres sebelumnya.`,
    lockedRail: (n: number, lang: string) => `${n} kartu lain terkunci: belum ada definisi dalam ${lang}.`, goLocked: 'Tambahkan definisi',
    noneChosen: 'Belum ada jenis yang dipilih', nothingYet: (what: string | undefined) => `Belum ada ${what ?? 'item ulasan'}`, chooseTypes: 'Pilih jenis yang ingin diulas di sebelah kanan.', addWords: 'Tambahkan kata di Koleksi Kartu atau muat paket konten.',
    howItWorks: 'Kartu, huruf, dan soal muncul kembali sesuai jadwal ingatan (FSRS).', showAll: 'Tampilkan semua', goWords: 'Tambahkan kata', goPacks: 'Buka Jelajahi', noExercise: 'Data item ini tidak cukup untuk membuat latihan.',
    card: 'Kartu kata', otherSenses: (form: string, n: number) => `“${form}” memiliki ${n} makna lain di Koleksi Kartu.`, play: (text: string) => `Putar ${text}`, playTitle: 'Putar', details: 'Rincian', reveal: 'Tampilkan jawaban',
  },
  ko: {
    filters: { all: '전체', sense: '단어 카드', mcq: '객관식', multi_select: '복수 선택', fill_in_blank: '빈칸 채우기', transform: '문장 바꾸기', symbol: '문자' },
    days: (n: number) => `${n}일`, months: (n: number) => `${n}개월`, years: (n: string) => `${n}년`,
    graduate: (label: ReactNode) => <>{label} 숙달 완료!</>, linkedUpdated: (forms: string) => `함께 갱신됨: ${forms}`, linkedWaiting: '연결된 단어나 문법의 복습일이 아직 되지 않아 정답이어도 바뀌지 않습니다.', graduateHint: '숙달된 카드도 약 6개월마다 복습에 나타납니다. 더 이상 복습하지 않으려면 카드를 보관하세요.', gotIt: '확인', types: '유형', today: '오늘',
    progress: (done: number, left: number) => `오늘 ${done}개 복습, ${left}개 남음`, due: '복습 예정', reviewing: '복습 중', mastered: '숙달', buried: (n: number) => `단어당 하루 한 카드만 표시합니다. ${n}개는 내일로 미뤘습니다.`,
    allDone: (what: string | undefined) => `오늘의 ${what ?? '복습'} 완료`, total: (n: number, cards: boolean) => `${cards ? '카드' : '항목'} ${n}개. 내일 다시 만나요.`, showAllDue: (n: number) => `모든 유형 보기 (복습 예정 ${n}개)`,
    allLocked: (n: number) => `복습 중인 카드 ${n}장이 잠겨 있습니다`, allLockedHint: (lang: string) => `아직 ${lang} 정의가 없습니다. 정의를 추가하거나 시스템 언어를 되돌리면 이전 진도부터 이어집니다.`,
    lockedRail: (n: number, lang: string) => `그 외 ${n}장은 ${lang} 정의가 없어 잠겨 있습니다.`, goLocked: '정의 추가하기',
    noneChosen: '선택한 유형이 없습니다', nothingYet: (what: string | undefined) => `${what ?? '복습 항목'}이 아직 없습니다`, chooseTypes: '오른쪽의 유형에서 복습할 항목을 선택하세요.', addWords: '카드 보관함에서 단어를 추가하거나 콘텐츠 팩을 가져오세요.',
    howItWorks: '카드, 문자와 문제가 기억 일정(FSRS)에 따라 다시 나타납니다.', showAll: '전체 보기', goWords: '단어 추가', goPacks: '확장으로 이동', noExercise: '이 항목으로 연습 문제를 만들 정보가 부족합니다.',
    card: '단어 카드', otherSenses: (form: string, n: number) => `“${form}”에 다른 뜻이 ${n}개 있습니다. 보관함에서 확인하세요.`, play: (text: string) => `${text} 재생`, playTitle: '재생', details: '자세히', reveal: '정답 보기',
  },
})

interface Props {
  graph: ContentGraph
  queue: ReviewQueue
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  /** 右邊篩選欄的位置：題型篩選、統計與今天的進度放這裡 */
  railSlot?: HTMLElement | null
  submitReview: SubmitReview
  onChange: () => Promise<void>
  onOpenPacks: () => void
  onOpenWords: () => void
  /** 打開卡庫，只列已鎖定的卡 */
  onOpenLocked: () => void
}

const GRADE_CLASS: Record<Grade, string> = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' }

/** 評分後卡片滑出去的時間（和 app.css 的 .flashcard.leaving 一致） */
const LEAVE_MS = 220
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function formatInterval(days: number, m: (typeof M)['en']): string {
  if (days < 30) return m.days(days)
  if (days < 365) return m.months(Math.round(days / 30))
  return m.years((days / 365).toFixed(1))
}

/** 正在打字時不攔截快捷鍵。 */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/**
 * 複習模式（單題流）：一題一題依記憶排程（FSRS）複習單字卡、選擇題、填空題、句子改寫與字母。
 * 卡片剛升到已熟練（熟練度 6）時提示一下；已熟練只是標記，照樣排程。
 */
export function ReviewView({ graph, queue, progress, settings, updateSettings, railSlot, submitReview, onChange, onOpenPacks, onOpenWords, onOpenLocked }: Props) {
  const m = useMessages(M)
  const FILTER_LABELS = m.filters
  const gradeLabels = useMessages(GRADE_LABELS)
  const [revealed, setRevealed] = useState(false)
  /** 從卡背點開的別張卡（書籤棧）；空的＝沒開 */
  const { trail: peek, setTrail: setPeek, addRequest } = usePeek(graph)
  const phone = usePhone()
  const today = useToday()
  /** 評分後這張卡正在滑出去（動畫播完才換下一張） */
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  /** 剛升到已熟練的項目：提示一下 */
  const [ask, setAsk] = useState<{ label: string }>()
  /** 練習題按「檢查」後鎖定在畫面上看解析，同時立刻同步進度；按繼續才解除 */
  const [pinned, setPinned] = useState<ReviewItem>()
  const [pinnedVariant, setPinnedVariant] = useState(0)
  /** 這一題更新了哪些單字卡（顯示在回饋裡） */
  const [linkedNote, setLinkedNote] = useState('')

  const { plan, dueByFilter, totalByFilter, doneTodayTotal, reviewCounts, buriedWords, lockedWords } = queue
  // 題型篩選（多選）：只列有題目的題型；沒存是全部題型
  const types = useMemo(() => REVIEW_TYPES.filter((t) => totalByFilter[t] > 0), [totalByFilter])
  const chosen = useMemo(
    () => (settings.reviewTypes ? types.filter((t) => settings.reviewTypes!.includes(t)) : [...types]),
    [types, settings.reviewTypes],
  )
  const allTypes = chosen.length === types.length
  /** 只選了一種題型時用它的名稱（說明文字用） */
  const only: ReviewFilter = chosen.length === 1 ? chosen[0] : 'all'
  /** 有題型可選，但一個都沒勾；沒有任何可複習的東西時不算 */
  const noneChosen = types.length > 0 && chosen.length === 0
  /** 沒有東西可複習，是因為複習中的卡都鎖住了 */
  const allLocked = types.length === 0 && lockedWords > 0
  const systemLangName = languageName(settings.systemLang)
  const total = chosen.reduce((n, t) => n + totalByFilter[t], 0)
  const due = useMemo(
    () => (allTypes ? dueByFilter.all : plan(chosen)),
    [allTypes, chosen, dueByFilter.all, plan],
  )
  const showAll = () => {
    updateSettings({ reviewTypes: undefined })
    setRevealed(false)
    setPinned(undefined)
  }
  const current = pinned ?? due[0]
  const currentId = current === undefined ? undefined : reviewItemId(current)
  const currentType = current?.kind
  const item = useMemo(
    () =>
      currentId === undefined || currentType === undefined
        ? undefined
        : { itemType: currentType, itemId: currentId },
    [currentId, currentType],
  )
  const currentLabel =
    current === undefined
      ? ''
      : current.kind === 'symbol'
        ? current.symbol.symbol
        : current.kind === 'question'
          ? current.question.prompt
          : current.word.lexeme.form
  const previous = item ? progress.find((s) => reviewKey(s) === reviewKey(item)) : undefined

  /** 一起更新的項目叫什麼：意思寫詞，文法點寫名稱 */
  const targetName = useCallback(
    (s: ReviewState): string[] => {
      const point = s.itemType === 'grammar' && graph.content.grammar.find((g) => g.id === s.itemId)
      const name = point ? grammarName(point, settings.systemLang) : graph.word(s.itemId)?.lexeme.form
      return name ? [name] : []
    },
    [graph, settings.systemLang],
  )

  /** 這次評分讓卡片升到已熟練時提示 */
  const noteMastered = useCallback(
    (next: ReviewState, linked: readonly ReviewState[] = []) => {
      const mastered = (before: ReviewState | undefined, after: ReviewState) => masteryOf(before) < MAX_MASTERY_LEVEL && masteryOf(after) >= MAX_MASTERY_LEVEL
      // 連到意思或文法點的題目，升級的是它們，提示裡寫詞或文法名稱
      const words = linked.filter((s) => mastered(progress.find((p) => reviewKey(p) === reviewKey(s)), s)).flatMap(targetName)
      if (words.length) setAsk({ label: words.join('、') })
      else if (mastered(previous, next)) setAsk({ label: currentLabel })
    },
    [previous, currentLabel, progress, targetName],
  )

  const rate = useCallback(
    async (grade: Grade) => {
      if (!item || busy || current?.kind !== 'sense') return
      setBusy(true)
      setPinned(current)
      setLeaving(true)
      noteMastered(submitReview(item, previous, grade, settings.reviewAnchor))
      await wait(LEAVE_MS)
      setRevealed(false)
      setPinned(undefined)
      setBusy(false)
      setLeaving(false)
    },
    [item, busy, current, previous, submitReview, noteMastered, settings.reviewAnchor],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !item || current?.kind !== 'sense' || peek.length) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed) {
        const button = GRADE_BUTTONS[Number(e.key) - 1]
        if (button) {
          e.preventDefault()
          void rate(button)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, revealed, rate, current?.kind, peek.length])

  const progressRatio = doneTodayTotal + dueByFilter.all.length ? doneTodayTotal / (doneTodayTotal + dueByFilter.all.length) : 1

  const askPanel = ask && (
    <div className="graduation" role="status">
      <span className="empty-icon">
        <Icon name="sparkle" size={20} />
      </span>
      <div className="graduation-text">
        <p>
          {m.graduate(<strong>{ask.label}</strong>)}
        </p>
        <p className="muted small">{m.graduateHint}</p>
      </div>
      <div className="row">
        <button className="primary" onClick={() => setAsk(undefined)}>
          {m.gotIt}
        </button>
      </div>
    </div>
  )

  const rail = (
    <>
      {types.length > 1 && (
        <FilterPicker<ReviewType>
          label={m.types}
          options={types.map((t) => ({ value: t, label: FILTER_LABELS[t], count: dueByFilter[t].length }))}
          selected={chosen}
          onChange={(reviewTypes) => {
            updateSettings({ reviewTypes })
            setRevealed(false)
            setPinned(undefined)
          }}
          onSelectAll={showAll}
        />
      )}
      <div className="rail-stats">
        <span className="filter-picker-label">{m.today}</span>
        {totalByFilter.all > 0 && (
          <div className="session-progress" title={m.progress(doneTodayTotal, dueByFilter.all.length)}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.round(progressRatio * 100)}%` }} />
            </div>
            <span className="muted small tabular">
              {doneTodayTotal} / {doneTodayTotal + dueByFilter.all.length}
            </span>
          </div>
        )}
        <dl className="rail-numbers tabular">
          <div>
            <dt>{m.due}</dt>
            <dd>{due.length}</dd>
          </div>
          <div>
            <dt>{m.reviewing}</dt>
            <dd>{reviewCounts.reviewing}</dd>
          </div>
          <div>
            <dt>{m.mastered}</dt>
            <dd>{reviewCounts.mastered}</dd>
          </div>
        </dl>
        {buriedWords > 0 && <p className="muted small">{m.buried(buriedWords)}</p>}
        {lockedWords > 0 && !allLocked && <p className="muted small">{m.lockedRail(lockedWords, systemLangName)}</p>}
      </div>
    </>
  )

  const toolbar = (
    <>
      {railSlot && createPortal(rail, railSlot)}
      {askPanel}
    </>
  )

  if (!current || !item) {
    return (
      <section className="review">
        {toolbar}
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name={total ? 'check' : allLocked ? 'lock' : 'package'} size={28} />
          </span>
          {total ? (
            <>
              <h2>{m.allDone(only === 'all' ? undefined : FILTER_LABELS[only])}</h2>
              <p className="muted">
                {m.total(total, only === 'sense')}
              </p>
              {!allTypes && dueByFilter.all.length > 0 && (
                <button className="primary" onClick={showAll}>
                  {m.showAllDue(dueByFilter.all.length)}
                </button>
              )}
            </>
          ) : allLocked ? (
            <>
              <h2>{m.allLocked(lockedWords)}</h2>
              <p className="muted">{m.allLockedHint(systemLangName)}</p>
              <button className="primary" onClick={onOpenLocked}>
                {m.goLocked}
              </button>
            </>
          ) : (
            <>
              <h2>
                {noneChosen ? m.noneChosen : m.nothingYet(only === 'all' ? undefined : FILTER_LABELS[only])}
              </h2>
              <p className="muted">
                {noneChosen
                  ? m.chooseTypes
                  : only === 'sense'
                  ? m.addWords
                  : m.howItWorks}
              </p>
              <div className="row">
                {!allTypes ? (
                  <button className="primary" onClick={showAll}>
                    {m.showAll}
                  </button>
                ) : (
                  <>
                    <button className="primary" onClick={onOpenWords}>
                      {m.goWords}
                    </button>
                    <button onClick={onOpenPacks}>{m.goPacks}</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    )
  }

  if (current.kind === 'symbol' || current.kind === 'question') {
    const previousReps = pinned ? pinnedVariant : previous?.reps ?? 0
    const exercise =
      current.kind === 'symbol'
        ? symbolExercise(current.symbol, graph.content.symbols, previousReps, settings.systemLang)
        : questionExercise(current.question, { graph, systemLang: settings.systemLang })
    return (
      <section className="review">
        {toolbar}
        {exercise ? (
          <ExerciseCard
            showId
            key={`${current.kind}-${currentId}`}
            exercise={exercise}
            onAnswered={(correct) => {
              setPinnedVariant(previousReps)
              setPinned(current)
              const grade = correct ? CORRECT_GRADE : WRONG_GRADE
              const question = current.kind === 'question' ? current.question : undefined
              const saved = submitReview(item, previous, grade, settings.reviewAnchor, question && ((now) => answerQuestion(question, item, grade, progress, now, settings.reviewAnchor)))
              const forms = (saved.linked ?? []).flatMap(targetName)
              setLinkedNote(forms.length ? m.linkedUpdated(forms.join('、')) : m.linkedWaiting)
              noteMastered(saved, saved.linked)
            }}
            onNext={() => setPinned(undefined)}
            note={current.kind === 'question' && reviewTargets(current.question).length ? linkedNote : undefined}
            coach={
              current.kind === 'question'
                ? ({ correct, userAnswer }) => (
                    <QuestionCoach
                      graph={graph}
                      settings={settings}
                      question={current.question}
                      passage={graph.content.passages.find((p) => p.id === current.question.passageId)}
                      userAnswer={userAnswer}
                      correct={correct}
                      onSaved={onChange}
                    />
                  )
                : undefined
            }
          />
        ) : (
          <p className="muted">{m.noExercise}</p>
        )}
      </section>
    )
  }

  const word = current.word
  const spoken = word.lexeme.form
  // 一詞多義時，正面只有詞會分不出是哪個意思，所以附上這個詞義的第一個例句當作語境
  const context = word.sense.examples[0]?.text
  const others = graph.sensesOf(word.lexeme.id).length - 1
  const front = (
    <>
      <p className="card-kicker">{languageName(word.lexeme.lang)} · {m.card}</p>
      {/* 單字卡只寫詞，不加 ①②：要分辨是哪個意思時看下面的例句 */}
      <FitText className="card-front" text={word.lexeme.form} lang={word.lexeme.lang} box=".flashcard-front" minPx={12} />
      {context && (
        <p className="card-context" lang={word.lexeme.lang}>
          {context}
        </p>
      )}
    </>
  )
  const back = (
    <>
      <ol className="sense-groups compact">
        <SenseGroup
          graph={graph}
          word={word}
          settings={settings}
          compact
          foldChips
          onNavigate={(senseId) => {
            const sense = graph.sense(senseId)
            if (sense) setPeek(startTrail({ lexemeId: sense.lexemeId, senseId }))
          }}
        />
      </ol>
      {others > 0 && <p className="muted small">{m.otherSenses(word.lexeme.form, others)}</p>}
    </>
  )

  return (
    <section className="review">
      {toolbar}
      {/* 正反面同一個大小；背面內容長就在卡片裡往下捲。換卡時用 key 重新掛上，播進場動畫 */}
      <article key={currentId} className={`flashcard${revealed ? ' revealed' : ''}${leaving ? ' leaving' : ''}`}>
        <div className="flashcard-inner">
          <div className="flashcard-face flashcard-front" aria-hidden={revealed}>
            {front}
            <CopyId id={word.sense.id} tabIndex={revealed ? -1 : 0} />
            {canSpeak() && spoken && (
              <button
                className="icon-button speak"
                aria-label={m.play(spoken)}
                title={m.playTitle}
                tabIndex={revealed ? -1 : 0}
                onClick={() => speak(spoken, word.lexeme.lang)}
              >
                <Icon name="volume" />
              </button>
            )}
          </div>
          <div className="flashcard-face flashcard-back" aria-hidden={!revealed}>
            {!phone && <div className="flashcard-back-head">
              <p className="card-kicker">{languageName(word.lexeme.lang)} · {m.card}</p>
              <CopyId id={word.sense.id} tabIndex={revealed ? 0 : -1} />
              {/* 詳細單字卡：彈出視窗裡看整個詞（所有意思、局部圖），和卡庫一樣 */}
              <button
                type="button"
                className="ghost-button small"
                tabIndex={revealed ? 0 : -1}
                onClick={() => setPeek(startTrail({ lexemeId: word.lexeme.id, senseId: word.sense.id }))}
              >
                <Icon name="expand" size={14} /> {m.details}
              </button>
            </div>}
            {phone ? (
              // 手機：和詳細頁同一套排法（app.css 的 .word-detail.with-menu）
              <div className="word-detail with-menu">
                <header className="word-header">
                  <div className="word-header-main">
                    <FitTitle form={spoken} lang={word.lexeme.lang} />
                    <div className="flashcard-back-actions">
                      {canSpeak() && (
                        <button type="button" className="icon-button word-speak" aria-label={m.play(spoken)} title={m.playTitle} tabIndex={revealed ? 0 : -1} onClick={() => speak(spoken, word.lexeme.lang)}>
                          <Icon name="volume" size={18} />
                        </button>
                      )}
                      <button type="button" className="icon-button word-speak" aria-label={m.details} title={m.details} tabIndex={revealed ? 0 : -1} onClick={() => setPeek(startTrail({ lexemeId: word.lexeme.id, senseId: word.sense.id }))}>
                        <Icon name="expand" size={18} />
                      </button>
                    </div>
                  </div>
                </header>
                {back}
              </div>
            ) : (
              back
            )}
          </div>
        </div>
      </article>
      <CardPeek
        graph={graph}
        settings={settings}
        progress={progress}
        today={today}
        trail={peek}
        onTrail={setPeek}
        onChange={onChange}
        addRequest={addRequest}
        updateSettings={updateSettings}
      />

      {revealed ? (
        <div className="rating">
          {GRADE_BUTTONS.map((grade, i) => (
            <button
              key={grade}
              className={`rate ${GRADE_CLASS[grade]}`}
              disabled={busy}
              onClick={() => void rate(grade)}
            >
              <span className="rate-label">{gradeLabels[grade]}</span>
              <span className="rate-interval">{formatInterval(review(previous, item, grade).intervalDays, m)}</span>
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
      ) : (
        <button className="primary reveal" onClick={() => setRevealed(true)}>
          {m.reveal} <kbd>Space</kbd>
        </button>
      )}
    </section>
  )
}
