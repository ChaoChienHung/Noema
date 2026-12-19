import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { definitionIn, sharedPronunciation, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Lexeme, ReviewState, Sense } from '../../shared/model.ts'
import { masteryOf, MAX_MASTERY_LEVEL, toDateString } from '../../shared/srs.ts'
import { senseCardState, type CardState } from '../../shared/cardState.ts'
import { CARD_STATE_LABELS, dueOf, progressMap, senseKey } from '../cardStatus.ts'
import { EnrichPanel } from '../components/EnrichPanel.tsx'
import type { SensesDeletion } from '../../shared/deleteSense.ts'
import { api, ApiError } from '../api.ts'
import { AddWord } from '../components/AddWord.tsx'
import { CardPeek } from '../components/CardPeek.tsx'
import { usePeek } from '../peek.ts'
import { Icon } from '../components/Icon.tsx'
import { Select } from '../components/Select.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { TagFilter } from '../components/TagFilter.tsx'
import { addTag, matchesTags, tagCounts, userTags } from '../../shared/tags.ts'
import { toExchangeFile } from '../wordDraft.ts'
import { startTrail } from '../bookmarks.ts'
import { contentLangs } from '../langs.ts'
import { paginate } from '../library.ts'
import { PART_OF_SPEECH_LABELS } from '../partOfSpeech.ts'
import { senseGloss, senseMark } from '../senseLabel.ts'
import { LIBRARY_VIEWS, type LibraryView, type Settings, type UpdateSettings } from '../settings.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    states: { all: '全部', locked: '鎖定', archived: '封存', reviewing: '複習中', due: '今天到期' } as Record<StateFilter, string>,
    masteries: {
      all: '全部',
      '0': 'Lv.0（未複習）',
      '1': 'Lv.1',
      '2': 'Lv.2',
      '3': 'Lv.3',
      '4': 'Lv.4',
      '5': 'Lv.5',
      '6': 'Lv.6（已熟練）',
    } as Record<MasteryFilter, string>,
    sorts: { recent: '最近新增', az: 'A–Z', due: '到期日', linksAsc: '連結最少', linksDesc: '連結最多' } as Record<Sort, string>,
    links: (n: number) => `${n} 連結`,
    bulkDone: (label: string, n: number) => `${label} ${n} 張`,
    del: '刪除',
    deleteTitle: '刪除選取的意思：連到它們的關係與複習進度一起刪，題目與文章保留',
    deleteAsk: (n: number, words: number, effects: string[]) =>
      `刪除 ${n} 個意思${words ? `（${words} 個詞沒有其他意思，整個詞一起刪）` : ''}${effects.length ? `，連同 ${effects.join('、')}` : ''}？刪了不能復原。`,
    relationsN: (n: number) => `${n} 條關係`,
    statesN: (n: number) => `${n} 筆複習進度`,
    refsN: (n: number) => `${n} 個題目、文章或練習紀錄拿掉對它們的參照`,
    confirmDelete: '確認刪除',
    cancel: '取消',
    deletedDone: '已刪除',
    peekNote: '點卡片裡的同義、翻譯等連結，可以一路看下去。',
    empty: '還沒有任何詞',
    emptyHint: '用右上角的「新增單字」加第一個詞，或載入範例內容包。',
    pickPack: '挑選內容包',
    search: '搜尋詞、定義或標籤',
    lang: '語言',
    stateLabel: '狀態',
    masteryLabel: '熟練度（閱讀）',
    speakingLabel: '熟練度（口說）',
    sortLabel: '排序',
    selectAll: (cards: number, words: number) => `全選目前結果（${cards} 張卡、${words} 個詞）`,
    clearFilters: '清除篩選',
    select: (name: string) => `選取「${name}」`,
    senses: (n: number) => `${n} 個意思`,
    viewLabel: '清單樣式',
    views: { grid: '卡片', list: '列表' } as Record<LibraryView, string>,
    noDefinition: '（還沒有定義）',
    noMatch: '沒有符合的卡。',
    pages: '分頁',
    prev: '‹ 上一頁',
    page: (i: number, n: number) => `第 ${i} / ${n} 頁`,
    next: '下一頁 ›',
    selection: '選取的卡',
    selected: (n: number) => `已選 ${n} 張`,
    addTag: '加標籤',
    addTagTitle: '把同一個標籤加到選取的每張卡',
    tagPlaceholder: '輸入或選一個標籤…',
    tagged: '已加標籤',
    startTitle: '封存的卡加入複習：新卡今天開始，手動封存的接著原本的進度',
    started: '已加入複習',
    start: '加入複習',
    archiveTitle: '複習中的卡封存，排程保留',
    archivedDone: '已封存',
    archive: '封存',
    masteredChip: '已熟練',
    count: (n: number) => (n ? `（${n}）` : ''),
    deselect: '取消選取',
    missing: '缺資料',
    due: '今天到期',
  },
  en: {
    states: { all: 'All', locked: 'Locked', archived: 'Archived', reviewing: 'Reviewing', due: 'Due today' } as Record<StateFilter, string>,
    masteries: {
      all: 'All',
      '0': 'Lv.0 (Unreviewed)',
      '1': 'Lv.1',
      '2': 'Lv.2',
      '3': 'Lv.3',
      '4': 'Lv.4',
      '5': 'Lv.5',
      '6': 'Lv.6 (Mastered)',
    } as Record<MasteryFilter, string>,
    sorts: { recent: 'Recently added', az: 'A–Z', due: 'Due date', linksAsc: 'Fewest links', linksDesc: 'Most links' } as Record<Sort, string>,
    links: (n: number) => `${n} link${n === 1 ? '' : 's'}`,
    bulkDone: (label: string, n: number) => `${label}: ${n} card${n === 1 ? '' : 's'}`,
    del: 'Delete',
    deleteTitle: 'Delete the selected meanings, with their relations and review progress; questions and passages stay',
    deleteAsk: (n: number, words: number, effects: string[]) =>
      `Delete ${n} meaning${n === 1 ? '' : 's'}${words ? ` (${words} word${words === 1 ? ' has' : 's have'} no other meaning and will be deleted too)` : ''}${effects.length ? `, along with ${effects.join(', ')}` : ''}? This can't be undone.`,
    relationsN: (n: number) => `${n} relation${n === 1 ? '' : 's'}`,
    statesN: (n: number) => `${n} review record${n === 1 ? '' : 's'}`,
    refsN: (n: number) => `references in ${n} question${n === 1 ? '' : 's'}, passage${n === 1 ? '' : 's'} or practice record${n === 1 ? '' : 's'}`,
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    deletedDone: 'Deleted',
    peekNote: 'Follow synonym, translation and other links in the card to keep exploring.',
    empty: 'No words yet',
    emptyHint: 'Add your first word with “Add word” at the top right, or load a sample content pack.',
    pickPack: 'Choose a content pack',
    search: 'Search words, definitions or tags',
    lang: 'Language',
    stateLabel: 'Status',
    masteryLabel: 'Mastery (reading)',
    speakingLabel: 'Mastery (speaking)',
    sortLabel: 'Sort',
    selectAll: (cards: number, words: number) => `Select all results (${cards} card${cards === 1 ? '' : 's'}, ${words} word${words === 1 ? '' : 's'})`,
    clearFilters: 'Clear filters',
    select: (name: string) => `Select “${name}”`,
    senses: (n: number) => `${n} meaning${n === 1 ? '' : 's'}`,
    viewLabel: 'List style',
    views: { grid: 'Cards', list: 'List' } as Record<LibraryView, string>,
    noDefinition: '(no definition yet)',
    noMatch: 'No matching cards.',
    pages: 'Pages',
    prev: '‹ Previous',
    page: (i: number, n: number) => `Page ${i} of ${n}`,
    next: 'Next ›',
    selection: 'Selected cards',
    selected: (n: number) => `${n} selected`,
    addTag: 'Add tag',
    addTagTitle: 'Add one tag to every selected card',
    tagPlaceholder: 'Type or pick a tag…',
    tagged: 'Tagged',
    startTitle: 'Add archived cards to review: new cards start today, archived ones pick up their progress',
    started: 'Added to review',
    start: 'Add to review',
    archiveTitle: 'Archive reviewing cards; their schedule is kept',
    archivedDone: 'Archived',
    archive: 'Archive',
    masteredChip: 'Mastered',
    count: (n: number) => (n ? ` (${n})` : ''),
    deselect: 'Clear selection',
    missing: 'Missing data',
    due: 'Due today',
  },
})

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  /** 記住新增卡片、補充用法時選的語言 */
  updateSettings: UpdateSettings
  /** 從其他頁或局部圖跳過來時要打開的詞義 */
  focus?: { senseId: string; nonce: number }
  onOpenPacks: () => void
  onChange: () => Promise<void>
  /** 頁首右上角的按鈕位置（新增單字） */
  actionsSlot?: HTMLElement | null
}

/** 狀態篩選：三個卡片狀態（鎖定 → 封存 → 複習中）＋今天到期 */
const STATE_FILTERS = ['all', 'locked', 'archived', 'reviewing', 'due'] as const
type StateFilter = (typeof STATE_FILTERS)[number]

/** 熟練度篩選：全部或 0–6 階（6 = 已熟練） */
const MASTERY_FILTERS = ['all', '0', '1', '2', '3', '4', '5', '6'] as const
type MasteryFilter = (typeof MASTERY_FILTERS)[number]

const SORTS = ['recent', 'az', 'due', 'linksAsc', 'linksDesc'] as const
type Sort = (typeof SORTS)[number]

/** 一個詞義（一張單字卡） */
interface CardRow {
  sense: Sense
  status: CardState
  /** 讀的熟練度 0–6（6 = 已熟練，FSRS 推得）；只是標記 */
  level: number
  /** 說的熟練度 0–6（實戰練習的回饋或手動設定） */
  speaking: number
  due: boolean
  dueDate?: string
}

/** 清單的一列：一個詞，底下是符合篩選的意思 */
interface WordRow {
  lexeme: Lexeme
  cards: CardRow[]
  /** 這個詞一共幾個意思（篩選後可能只列出其中幾個） */
  total: number
  /** 這個詞所有意思的被連結總數（關係＋題目＋文章） */
  links: number
}

/** 估計詞的字寬（em）：全形字約 1em、其他約 0.6em，讓卡片標題依字長縮小 */
const formEm = (form: string) =>
  Math.max(1, [...form].reduce((sum, ch) => sum + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/u.test(ch) ? 1 : 0.6), 0))

const matchesState = (card: CardRow, filter: StateFilter) =>
  filter === 'all' || (filter === 'due' ? card.due : card.status === filter)

/** 讀、說兩個熟練度篩選都要符合 */
const matchesMastery = (card: CardRow, read: MasteryFilter, speak: MasteryFilter) =>
  (read === 'all' || card.level === Number(read)) && (speak === 'all' || card.speaking === Number(speak))

/**
 * 卡庫（參考 Mentorion 的題庫）：上面是搜尋與篩選（語言、狀態、排序），下面是一整欄的清單。
 * 一列是一個詞；有好幾個意思的詞底下每個意思一列。點詞打開它所有的意思，點一個意思只看那一個，都是彈出視窗。
 * 詞與意思都可以勾選（勾詞＝勾它列出的所有意思），選了之後下方出現動作列：加入複習、封存。
 * 一頁固定 20 張卡。狀態規則見 shared/cardState.ts 與 docs/design/card-library-design.md。
 */
export function WordsView({ graph, progress, settings, updateSettings, focus, onOpenPacks, onChange, actionsSlot }: Props) {
  const m = useMessages(M)
  const { langs, systemLang } = settings
  const available = useMemo(() => contentLangs(graph.content), [graph])
  const [today] = useState(() => toDateString(new Date()))
  const [query, setQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [tagFilter, setTagFilter] = useState<string[]>()
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all')
  const [speakingFilter, setSpeakingFilter] = useState<MasteryFilter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const view: LibraryView = settings.libraryView ?? 'grid'
  // 頁碼跟著篩選：篩選一變就回到第一頁
  const [page, setPageState] = useState({ key: '', n: 0 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  // 彈出視窗的書籤棧：空的時候關著
  const { trail, setTrail, addRequest } = usePeek(graph)
  const [focusSeen, setFocusSeen] = useState<number>()
  const listTop = useRef<HTMLDivElement>(null)

  // 外面要求打開某個詞義時（每次 nonce 不同），打開它所在的詞
  if (focus && focus.nonce !== focusSeen) {
    setFocusSeen(focus.nonce)
    const sense = graph.sense(focus.senseId)
    if (sense) setTrail(startTrail({ lexemeId: sense.lexemeId, senseId: sense.id }))
  }

  // 卡庫只列已註冊的詞：新增別的詞時順帶出現的詞（未註冊）從連結點了再新增（shared/placeholders.ts）
  const lexemes = useMemo(() => graph.content.lexemes.filter((l) => !graph.isUnregistered(l.id)), [graph])

  // 每個詞的所有意思（單字卡）與狀態
  const words = useMemo(() => {
    const states = progressMap(progress)
    return lexemes.map((lexeme) => ({
      lexeme,
      cards: graph.sensesOf(lexeme.id).map((sense): CardRow => {
        const state = states.get(senseKey(sense.id))
        const status = senseCardState(state, graph.missing(sense.id, systemLang).length > 0)
        const reviewing = status === 'reviewing'
        return {
          sense,
          status,
          level: masteryOf(state),
          speaking: state?.speaking ?? 0,
          due: reviewing && dueOf(state, today),
          dueDate: reviewing ? state?.dueDate : undefined,
        }
      }),
    }))
  }, [lexemes, graph, progress, systemLang, today])

  const langWords = useMemo(() => words.filter((w) => langs.includes(w.lexeme.lang)), [words, langs])
  // 標籤標在詞義（一張卡）上；篩選、數量都以卡計算，詞只留下符合的意思
  const tagOptions = useMemo(() => tagCounts(langWords.flatMap((w) => w.cards.map((c) => c.sense.tags))), [langWords])
  const untagged = useMemo(
    () => langWords.reduce((n, w) => n + w.cards.filter((c) => !userTags(c.sense.tags).length).length, 0),
    [langWords],
  )
  const inLang = useMemo(
    () =>
      langWords
        .map((w) => ({ ...w, cards: w.cards.filter((c) => matchesTags(c.sense.tags, tagFilter)) }))
        .filter((w) => w.cards.length),
    [langWords, tagFilter],
  )
  // 卡片右上角只放一個標籤（排序後）：有標籤篩選時放符合篩選的第一個，否則放第一個（全部標籤在滑鼠提示與詳情裡）
  const cornerTag = (tags: readonly string[]) => {
    const own = [...userTags(tags)].sort((a, b) => a.localeCompare(b))
    return (tagFilter && own.find((t) => tagFilter.includes(t))) || own[0]
  }

  const stateCounts = useMemo(
    () =>
      Object.fromEntries(
        STATE_FILTERS.map((f) => [f, inLang.reduce((n, w) => n + w.cards.filter((c) => matchesState(c, f) && matchesMastery(c, masteryFilter, speakingFilter)).length, 0)]),
      ) as Record<StateFilter, number>,
    [inLang, masteryFilter, speakingFilter],
  )

  const masteryCounts = useMemo(
    () =>
      Object.fromEntries(
        MASTERY_FILTERS.map((f) => [f, inLang.reduce((n, w) => n + w.cards.filter((c) => matchesState(c, stateFilter) && matchesMastery(c, f, speakingFilter)).length, 0)]),
      ) as Record<MasteryFilter, number>,
    [inLang, stateFilter, speakingFilter],
  )

  const speakingCounts = useMemo(
    () =>
      Object.fromEntries(
        MASTERY_FILTERS.map((f) => [f, inLang.reduce((n, w) => n + w.cards.filter((c) => matchesState(c, stateFilter) && matchesMastery(c, masteryFilter, f)).length, 0)]),
      ) as Record<MasteryFilter, number>,
    [inLang, stateFilter, masteryFilter],
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list: WordRow[] = []
    for (const w of inLang) {
      const cards = w.cards.filter((c) => matchesState(c, stateFilter) && matchesMastery(c, masteryFilter, speakingFilter))
      if (!cards.length) continue
      if (
        q &&
        !w.lexeme.form.toLowerCase().includes(q) &&
        !w.cards.some((c) => c.sense.tags.some((t) => t.toLowerCase().includes(q))) &&
        !w.cards.some((c) => definitionIn({ lexeme: w.lexeme, sense: c.sense }, systemLang)?.toLowerCase().includes(q))
      )
        continue
      list.push({ lexeme: w.lexeme, cards, total: w.cards.length, links: graph.lexemeLinkCount(w.lexeme.id) })
    }
    const firstDue = (r: WordRow) => r.cards.map((c) => c.dueDate ?? '9999').sort()[0]
    if (sort === 'az') list.sort((a, b) => a.lexeme.form.localeCompare(b.lexeme.form))
    else if (sort === 'due') list.sort((a, b) => firstDue(a).localeCompare(firstDue(b)) || a.lexeme.form.localeCompare(b.lexeme.form))
    else if (sort === 'linksAsc') list.sort((a, b) => a.links - b.links || a.lexeme.form.localeCompare(b.lexeme.form))
    else if (sort === 'linksDesc') list.sort((a, b) => b.links - a.links || a.lexeme.form.localeCompare(b.lexeme.form))
    else list.sort((a, b) => b.lexeme.createdAt.localeCompare(a.lexeme.createdAt))
    return list
  }, [inLang, query, stateFilter, masteryFilter, speakingFilter, sort, systemLang, graph])

  const pages = useMemo(() => paginate(rows), [rows])
  const filterKey = JSON.stringify([query, stateFilter, masteryFilter, speakingFilter, sort, langs, tagFilter])
  const setPage = (n: number) => setPageState({ key: filterKey, n })
  const pageIndex = Math.min(page.key === filterKey ? page.n : 0, Math.max(0, pages.length - 1))
  const pageRows = pages[pageIndex] ?? []
  const resultIds = useMemo(() => rows.flatMap((r) => r.cards.map((c) => c.sense.id)), [rows])

  // 選取只算還在結果裡的
  const selectedIds = resultIds.filter((id) => selected.has(id))
  const cardOf = useMemo(() => new Map(words.flatMap((w) => w.cards.map((c) => [c.sense.id, c] as const))), [words])

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  const allSelected = resultIds.length > 0 && selectedIds.length === resultIds.length

  const goTo = (n: number) => {
    setPage(n)
    listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const pick = (status: CardState) => selectedIds.filter((id) => cardOf.get(id)?.status === status)
  const archivedPicked = pick('archived')
  const reviewingPicked = pick('reviewing')

  // 批次刪除：先問伺服器影響（dryRun），批次列變成確認列，確認後才刪
  const [deleting, setDeleting] = useState<SensesDeletion>()
  async function askDelete() {
    setBusy(true)
    try {
      setDeleting((await api.deleteSenses(selectedIds, true)).impact)
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  // 選取改了就不算數（確認的永遠是現在選的這些）
  const confirming =
    deleting && deleting.senseIds.length === selectedIds.length && deleting.senseIds.every((id) => selected.has(id)) ? deleting : undefined
  const confirmDelete = (ids: string[]) =>
    bulk(m.deletedDone, async () => {
      const { impact } = await api.deleteSenses(ids)
      setDeleting(undefined)
      return impact.senseIds.length
    })

  async function bulk(label: string, run: () => Promise<number>) {
    setBusy(true)
    try {
      const n = await run()
      setMessage(m.bulkDone(label, n))
      setSelected(new Set())
      await onChange()
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const items = (ids: string[]) => ids.map((itemId) => ({ itemType: 'sense' as const, itemId }))

  // 批次加標籤：選取的卡都加上同一個標籤（已經有的不動），一次經匯入寫回
  const [tagging, setTagging] = useState<string>()
  const knownTags = useMemo(() => tagCounts(graph.content.senses.map((s) => s.tags)).map((t) => t.tag), [graph])
  const applyTag = (tag: string) =>
    bulk(m.tagged, async () => {
      const senses = selectedIds
        .map((id) => graph.sense(id))
        .filter((s): s is Sense => !!s)
        .filter((s) => addTag(s.tags, tag).length !== s.tags.length)
        .map((s) => ({ ...s, tags: addTag(s.tags, tag) }))
      setTagging(undefined)
      if (!senses.length) return 0
      await api.importContent(toExchangeFile({ lexemes: [], senses, relations: [] }), {
        resolutions: Object.fromEntries(senses.map((s) => [`senses:${s.id}`, 'incoming' as const])),
      })
      return senses.length
    })

  const headerActions = (
    <>
      <AddWord
        graph={graph}
        progress={progress}
        settings={settings}
        actionsSlot={actionsSlot}
        onCardLang={(lastLang) => updateSettings({ lastLang })}
        onChange={onChange}
        onOpenWord={(lexemeId) => setTrail(startTrail({ lexemeId }))}
      />
      <EnrichPanel graph={graph} settings={settings} updateSettings={updateSettings} onChange={onChange} actionsSlot={actionsSlot} />
    </>
  )

  const peek = (
    <CardPeek
      graph={graph}
      settings={settings}
      progress={progress}
      today={today}
      trail={trail}
      onTrail={setTrail}
      onChange={onChange}
      addRequest={addRequest}
      updateSettings={updateSettings}
      note={m.peekNote}
    />
  )

  if (!lexemes.length) {
    return (
      <div className="words-page">
        {headerActions}
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="graph" size={28} />
          </span>
          <h2>{m.empty}</h2>
          <p className="muted">{m.emptyHint}</p>
          <button className="primary" onClick={onOpenPacks}>
            {m.pickPack}
          </button>
        </div>
        {peek}
      </div>
    )
  }

  const gloss = (lexeme: Lexeme, sense: Sense) =>
    senseGloss(graph, { lexeme, sense }, settings) ||
    // 系統語言的翻譯詞沒有定義：列出它是哪些詞的翻譯
    graph
      .translations(sense.id)
      .map((t) => t.lexeme.form)
      .join('、')
  const showLang = langs.length > 1

  return (
    <div className="words-page library">
      {headerActions}
      <section className="panel library-filters" ref={listTop}>
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder={m.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="library-filter-row">
          {available.length > 1 && (
            <FilterPicker
              label={m.lang}
              options={available.map((l) => ({ value: l, label: languageName(l) }))}
              selected={langs}
              onChange={(next) => updateSettings({ langs: next })}
              onSelectAll={() => updateSettings({ langs: undefined })}
            />
          )}
          <TagFilter tags={tagOptions} untagged={untagged} selected={tagFilter} onChange={setTagFilter} />
          <div className="filter-picker">
            <span className="filter-picker-label">{m.stateLabel}</span>
            <Select
              className="library-select"
              ariaLabel={m.stateLabel}
              value={stateFilter}
              options={STATE_FILTERS.map((f) => ({ value: f, label: m.states[f], hint: String(stateCounts[f]) }))}
              onChange={(v) => setStateFilter(v as StateFilter)}
            />
          </div>
          <div className="filter-picker">
            <span className="filter-picker-label">{m.sortLabel}</span>
            <Select
              className="library-select"
              ariaLabel={m.sortLabel}
              value={sort}
              options={SORTS.map((s) => ({ value: s, label: m.sorts[s] }))}
              onChange={(v) => setSort(v as Sort)}
            />
          </div>
          <div className="segmented small library-view" role="radiogroup" aria-label={m.viewLabel}>
            {LIBRARY_VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                aria-label={m.views[v]}
                title={m.views[v]}
                className={view === v ? 'active' : ''}
                onClick={() => updateSettings({ libraryView: v })}
              >
                <Icon name={v} size={16} />
              </button>
            ))}
          </div>
        </div>
        <div className="library-filter-row">
          <div className="filter-picker">
            <span className="filter-picker-label">{m.masteryLabel}</span>
            <Select
              className="library-select"
              ariaLabel={m.masteryLabel}
              value={masteryFilter}
              options={MASTERY_FILTERS.map((f) => ({ value: f, label: m.masteries[f], hint: String(masteryCounts[f]) }))}
              onChange={(v) => setMasteryFilter(v as MasteryFilter)}
            />
          </div>
          <div className="filter-picker">
            <span className="filter-picker-label">{m.speakingLabel}</span>
            <Select
              className="library-select"
              ariaLabel={m.speakingLabel}
              value={speakingFilter}
              options={MASTERY_FILTERS.map((f) => ({ value: f, label: m.masteries[f], hint: String(speakingCounts[f]) }))}
              onChange={(v) => setSpeakingFilter(v as MasteryFilter)}
            />
          </div>
        </div>
        <div className="library-meta">
          <label className="mastered-toggle">
            <input type="checkbox" checked={allSelected} disabled={!resultIds.length} onChange={() => toggle(resultIds, !allSelected)} />
            {m.selectAll(resultIds.length, rows.length)}
          </label>
          {(query || stateFilter !== 'all' || masteryFilter !== 'all' || speakingFilter !== 'all') && (
            <button
              type="button"
              className="link small"
              onClick={() => {
                setQuery('')
                setStateFilter('all')
                setMasteryFilter('all')
                setSpeakingFilter('all')
              }}
            >
              {m.clearFilters}
            </button>
          )}
        </div>
      </section>

      {message && (
        <p className="muted small" role="status">
          {message}
        </p>
      )}

      <ul className={`library-list ${view}`}>
        {pageRows.map((row) => {
          const ids = row.cards.map((c) => c.sense.id)
          const picked = ids.filter((id) => selected.has(id)).length
          // 卡片右上角的標籤：這張卡列出的所有意思的標籤合起來，照同一個規則只放一個
          const rowTags = [...new Set(row.cards.flatMap((c) => c.sense.tags))]
          const single = row.total === 1
          const only = single ? row.cards[0] : undefined
          const commonPron = sharedPronunciation(row.cards.map((c) => c.sense))
          return (
            <li key={row.lexeme.id} className={picked ? 'library-word picked' : 'library-word'}>
              <div className="library-row">
                <input
                  type="checkbox"
                  aria-label={m.select(row.lexeme.form)}
                  checked={picked === ids.length}
                  ref={(el) => {
                    if (el) el.indeterminate = picked > 0 && picked < ids.length
                  }}
                  onChange={() => toggle(ids, picked < ids.length)}
                />
                {cornerTag(rowTags) && (
                  <span className="tag user-tag library-corner-tag" title={userTags(rowTags).join('、')}>
                    {cornerTag(rowTags)}
                  </span>
                )}
                <button type="button" className="library-open" onClick={() => setTrail(startTrail({ lexemeId: row.lexeme.id }))}>
                  <span className="library-title">
                    <FitTitle text={row.lexeme.form} lang={row.lexeme.lang} />
                    {commonPron && (
                      <span className="muted small library-word-pron" style={{ '--form-em': formEm(commonPron) } as CSSProperties}>
                        {commonPron}
                      </span>
                    )}
                    {(showLang || only?.sense.partOfSpeech) && (
                      <span className="library-badges">
                        {showLang && <span className="badge">{languageName(row.lexeme.lang)}</span>}
                        {only && <PosTag sense={only.sense} />}
                      </span>
                    )}
                    {!single && <span className="muted small">{m.senses(row.total)}</span>}
                    {(sort === 'linksAsc' || sort === 'linksDesc') && <span className="muted small">{m.links(row.links)}</span>}
                  </span>
                  {only && (
                    <span className="library-gloss">
                      {gloss(row.lexeme, only.sense) || m.noDefinition}
                    </span>
                  )}
                </button>
                {only && <CardBadges card={only} />}
              </div>
              {!single && (
                <ul className="library-senses">
                  {row.cards.map((card) => (
                    <li key={card.sense.id} className={selected.has(card.sense.id) ? 'library-row sense picked' : 'library-row sense'}>
                      <input
                        type="checkbox"
                        aria-label={m.select(`${row.lexeme.form}${senseMark(graph, card.sense.id)}`)}
                        checked={selected.has(card.sense.id)}
                        onChange={(e) => toggle([card.sense.id], e.target.checked)}
                      />
                      <button
                        type="button"
                        className="library-open"
                        onClick={() => setTrail(startTrail({ lexemeId: row.lexeme.id, senseId: card.sense.id, only: true }))}
                      >
                        <span className="sense-mark">{senseMark(graph, card.sense.id)}</span>
                        <PosTag sense={card.sense} />
                        {card.sense.pronunciation && <span className="muted small library-pron">{card.sense.pronunciation}</span>}
                        <span className="library-gloss">
                          {gloss(row.lexeme, card.sense) || m.noDefinition}
                        </span>
                      </button>
                      <CardBadges card={card} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
        {rows.length === 0 && <li className="muted small library-empty">{m.noMatch}</li>}
      </ul>

      {pages.length > 1 && (
        <nav className="library-pages" aria-label={m.pages}>
          <button type="button" className="ghost-button" disabled={pageIndex === 0} onClick={() => goTo(pageIndex - 1)}>
            {m.prev}
          </button>
          <span className="muted small">
            {m.page(pageIndex + 1, pages.length)}
          </span>
          <button type="button" className="ghost-button" disabled={pageIndex >= pages.length - 1} onClick={() => goTo(pageIndex + 1)}>
            {m.next}
          </button>
        </nav>
      )}

      {selectedIds.length > 0 && confirming && (
        <div className="library-bulk confirm" role="alertdialog" aria-label={m.confirmDelete}>
          <span className="library-bulk-count">
            {m.deleteAsk(
              confirming.senseIds.length,
              confirming.lexemesDeleted,
              [
                confirming.relations && m.relationsN(confirming.relations),
                confirming.reviewStates && m.statesN(confirming.reviewStates),
                confirming.questions + confirming.passages + confirming.practiceSessions &&
                  m.refsN(confirming.questions + confirming.passages + confirming.practiceSessions),
              ].filter((x): x is string => !!x),
            )}
          </span>
          <button type="button" disabled={busy} onClick={() => setDeleting(undefined)}>
            {m.cancel}
          </button>
          <button type="button" className="danger" disabled={busy} onClick={() => void confirmDelete(confirming.senseIds)}>
            {m.confirmDelete}
          </button>
        </div>
      )}
      {selectedIds.length > 0 && !confirming && (
        <div className="library-bulk" role="toolbar" aria-label={m.selection}>
          <span className="library-bulk-count">{m.selected(selectedIds.length)}</span>
          <button
            type="button"
            disabled={busy || !archivedPicked.length}
            title={m.startTitle}
            onClick={() => void bulk(m.started, async () => (await api.startReview(items(archivedPicked))).started)}
          >
            {m.start}{m.count(archivedPicked.length)}
          </button>
          <button
            type="button"
            disabled={busy || !reviewingPicked.length}
            title={m.archiveTitle}
            onClick={() => void bulk(m.archivedDone, async () => (await api.archiveMany(items(reviewingPicked))).changed)}
          >
            {m.archive}{m.count(reviewingPicked.length)}
          </button>
          {tagging === undefined ? (
            <button type="button" disabled={busy} title={m.addTagTitle} onClick={() => setTagging('')}>
              <Icon name="plus" size={13} /> {m.addTag}
            </button>
          ) : (
            <form
              className="tag-add-form library-bulk-tag"
              onSubmit={(e) => {
                e.preventDefault()
                if (tagging.trim()) void applyTag(tagging)
              }}
            >
              <input
                autoFocus
                list="library-known-tags"
                value={tagging}
                placeholder={m.tagPlaceholder}
                onChange={(e) => setTagging(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setTagging(undefined)
                }}
                onBlur={() => {
                  if (!tagging.trim()) setTagging(undefined)
                }}
              />
              <datalist id="library-known-tags">
                {knownTags.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </form>
          )}
          <button type="button" className="library-bulk-delete" disabled={busy} title={m.deleteTitle} onClick={() => void askDelete()}>
            <Icon name="trash" size={14} /> {m.del}{m.count(selectedIds.length)}
          </button>
          <button type="button" className="icon-button library-bulk-close" aria-label={m.deselect} onClick={() => setSelected(new Set())}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {peek}
    </div>
  )
}

/** 卡片標題佔卡片內寬的比例：一般同一個字級，量到塞不下這個寬度才縮小 */
const TITLE_BOX = 0.78
const TITLE_MIN_PX = 12

/**
 * 詞的標題：先用 CSS 的字級（卡片模式 1.5rem）一行排出來量實際寬度，超過固定框才把字級縮到剛好塞得下；
 * 縮到 12px 還塞不下才允許斷行。卡片寬度變了（ResizeObserver）會重算。
 */
function FitTitle({ text, lang }: { text: string; lang: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const card = el?.closest<HTMLElement>('.library-list.grid .library-word')
    if (!el || !card) return
    const fit = () => {
      el.style.fontSize = ''
      el.style.whiteSpace = 'nowrap'
      const base = parseFloat(getComputedStyle(el).fontSize)
      const box = card.clientWidth * TITLE_BOX
      const natural = el.scrollWidth
      if (natural <= box) return
      const size = (base * box) / natural
      el.style.fontSize = `${Math.max(TITLE_MIN_PX, size)}px`
      if (size < TITLE_MIN_PX) el.style.whiteSpace = 'normal'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(card)
    return () => observer.disconnect()
  }, [text])
  return (
    <span ref={ref} className="library-form" lang={lang}>
      {text}
    </span>
  )
}

/** 詞性小標籤（有填才顯示）：放在語言旁邊或意思編號後面，不放進定義裡 */
function PosTag({ sense }: { sense: Sense }) {
  const pos = useMessages(PART_OF_SPEECH_LABELS)
  return sense.partOfSpeech ? <span className="badge pos-badge">{pos[sense.partOfSpeech]}</span> : null
}

/** 一張卡的熟練度與狀態小標籤 */
function CardBadges({ card }: { card: CardRow }) {
  const m = useMessages(M)
  const states = useMessages(CARD_STATE_LABELS)
  const [label, kind] =
    card.status === 'locked'
      ? [m.missing, 'locked']
      : card.due
        ? [m.due, 'due']
        : [states[card.status], card.status]
  return (
    <span className="card-badges">
      {card.status !== 'locked' && (
        <span className={card.level >= MAX_MASTERY_LEVEL ? 'level-badge mastered' : 'level-badge'}>Lv.{card.level}</span>
      )}
      <span className={`state-chip ${kind}`}>{label}</span>
    </span>
  )
}
