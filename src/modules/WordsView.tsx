import { useMemo, useRef, useState } from 'react'
import { useToday } from '../useToday.ts'
import { definitionIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Lexeme, ReviewState, Sense } from '../../shared/model.ts'
import { masteryOf, MAX_MASTERY_LEVEL } from '../../shared/srs.ts'
import { senseCardState, type CardState } from '../../shared/cardState.ts'
import { CARD_STATE_LABELS, dueOf, progressMap, senseKey } from '../cardStatus.ts'
import { EnrichPanel } from '../components/EnrichPanel.tsx'
import type { SensesDeletion } from '../../shared/deleteSense.ts'
import { api, ApiError, type PackChanged } from '../api.ts'
import { AddWord } from '../components/AddWord.tsx'
import { CardPeek } from '../components/CardPeek.tsx'
import { usePeek } from '../peek.ts'
import { usePhone } from '../phone.ts'
import { Icon } from '../components/Icon.tsx'
import { LibraryFilters, SelectBar } from '../components/LibraryFilters.tsx'
import { Pager } from '../components/Pager.tsx'
import { LibraryWordCard } from '../components/LibraryWordCard.tsx'
import { Select } from '../components/Select.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { TagFilter } from '../components/TagFilter.tsx'
import { TagInput } from '../components/TagEditor.tsx'
import { addTag, matchesTags, tagCounts, userTags } from '../../shared/tags.ts'
import { toExchangeFile } from '../wordDraft.ts'
import { startTrail } from '../bookmarks.ts'
import { contentLangs } from '../langs.ts'
import { paginate, togglePick } from '../library.ts'
import { LIBRARY_VIEWS, type LibraryView, type Settings, type UpdateSettings } from '../settings.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    states: { all: '全部', ...CARD_STATE_LABELS['zh-Hant'], due: '今天到期' } as Record<StateFilter, string>,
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
    deleteTitle: '刪除選取的意思：複習進度一起刪；整個詞刪掉時關係留著，題目與文章保留',
    deleteAsk: (n: number, words: number, effects: string[]) =>
      `刪除 ${n} 個意思${words ? `（${words} 個詞沒有其他意思，整個詞一起刪）` : ''}${effects.length ? `，連同 ${effects.join('、')}` : ''}？刪了不能復原。`,
    relationsN: (n: number) => `${n} 條關係`,
    packChangedN: (n: number) => `其中 ${n} 張和擴充包的原版不同，你改過的內容不會保留。`,
    keptN: (n: number) => `${n} 條關係會留著。`,
    statesN: (n: number) => `${n} 筆複習進度`,
    refsN: (n: number) => `${n} 個題目、文章或練習紀錄拿掉對它們的參照`,
    confirmDelete: '確認刪除',
    cancel: '取消',
    deletedDone: '已刪除',
    peekNote: '點卡片裡的同義、翻譯等連結，可以一路看下去。',
    empty: '還沒有任何詞',
    emptyHint: '用右上角的「新增單字」加第一個詞，或載入內容包。',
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
    due: '今天到期',
  },
  en: {
    states: { all: 'All', ...CARD_STATE_LABELS.en, due: 'Due today' } as Record<StateFilter, string>,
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
    deleteTitle: 'Delete the selected meanings, with their review progress; relations of fully deleted words, questions and passages stay',
    deleteAsk: (n: number, words: number, effects: string[]) =>
      `Delete ${n} meaning${n === 1 ? '' : 's'}${words ? ` (${words} word${words === 1 ? ' has' : 's have'} no other meaning and will be deleted too)` : ''}${effects.length ? `, along with ${effects.join(', ')}` : ''}? This can't be undone.`,
    relationsN: (n: number) => `${n} relation${n === 1 ? '' : 's'}`,
    packChangedN: (n: number) => ` ${n} ${n === 1 ? 'card differs' : 'cards differ'} from the content pack original; your edits are not kept.`,
    keptN: (n: number) => ` ${n} relation${n === 1 ? ' is' : 's are'} kept.`,
    statesN: (n: number) => `${n} review record${n === 1 ? '' : 's'}`,
    refsN: (n: number) => `references in ${n} question${n === 1 ? '' : 's'}, passage${n === 1 ? '' : 's'} or practice record${n === 1 ? '' : 's'}`,
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    deletedDone: 'Deleted',
    peekNote: 'Follow synonym, translation and other links in the card to keep exploring.',
    empty: 'No words yet',
    emptyHint: 'Add your first word with “Add word” at the top right, or load a content pack.',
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
    due: 'Due today',
  },
  id: {
    states: { all: 'Semua', ...CARD_STATE_LABELS.id, due: 'Jatuh tempo hari ini' }, masteries: { all: 'Semua', '0': 'Lv.0 (Belum diulas)', '1': 'Lv.1', '2': 'Lv.2', '3': 'Lv.3', '4': 'Lv.4', '5': 'Lv.5', '6': 'Lv.6 (Dikuasai)' },
    sorts: { recent: 'Baru ditambahkan', az: 'A–Z', due: 'Tanggal jatuh tempo', linksAsc: 'Tautan paling sedikit', linksDesc: 'Tautan paling banyak' }, links: (n: number) => `${n} tautan`, bulkDone: (label: string, n: number) => `${label}: ${n} kartu`, del: 'Hapus',
    deleteTitle: 'Hapus makna yang dipilih beserta progresnya; hubungan kata yang terhapus seluruhnya, soal, dan bacaan tetap ada', deleteAsk: (n: number, words: number, effects: string[]) => `Hapus ${n} makna${words ? ` (termasuk ${words} kata tanpa makna lain)` : ''}${effects.length ? ` beserta ${effects.join(', ')}` : ''}? Tindakan ini tidak dapat dibatalkan.`, relationsN: (n: number) => `${n} hubungan`, packChangedN: (n: number) => ` ${n} kartu berbeda dari versi asli paket; suntingan Anda tidak disimpan.`, keptN: (n: number) => ` ${n} hubungan tetap disimpan.`, statesN: (n: number) => `${n} catatan ulasan`, refsN: (n: number) => `rujukan dalam ${n} soal, bacaan, atau catatan latihan`, confirmDelete: 'Konfirmasi hapus', cancel: 'Batal', deletedDone: 'Dihapus', peekNote: 'Ikuti tautan sinonim, terjemahan, dan lainnya untuk menjelajah.',
    empty: 'Belum ada kata', emptyHint: 'Tambahkan kata pertama atau muat paket konten.', pickPack: 'Pilih paket konten', search: 'Cari kata, definisi, atau tag', lang: 'Bahasa', stateLabel: 'Status', masteryLabel: 'Penguasaan (membaca)', speakingLabel: 'Penguasaan (berbicara)', sortLabel: 'Urutkan', selectAll: (cards: number, words: number) => `Pilih semua hasil (${cards} kartu, ${words} kata)`, clearFilters: 'Hapus filter', select: (name: string) => `Pilih “${name}”`, senses: (n: number) => `${n} makna`, viewLabel: 'Gaya daftar', views: { grid: 'Kartu', list: 'Daftar' }, noDefinition: '(belum ada definisi)', noMatch: 'Tidak ada kartu yang cocok.', selection: 'Kartu terpilih', selected: (n: number) => `${n} dipilih`, addTag: 'Tambah tag', addTagTitle: 'Tambahkan tag yang sama ke setiap kartu terpilih', tagPlaceholder: 'Ketik atau pilih tag…', tagged: 'Tag ditambahkan', startTitle: 'Tambahkan kartu arsip ke ulasan dan lanjutkan progresnya', started: 'Ditambahkan ke ulasan', start: 'Mulai ulasan', archiveTitle: 'Arsipkan kartu yang sedang diulas; jadwal tetap tersimpan', archivedDone: 'Diarsipkan', archive: 'Arsipkan', masteredChip: 'Dikuasai', count: (n: number) => n ? ` (${n})` : '', deselect: 'Hapus pilihan', due: 'Jatuh tempo hari ini',
  },
  ko: {
    states: { all: '전체', ...CARD_STATE_LABELS.ko, due: '오늘 복습 예정' }, masteries: { all: '전체', '0': 'Lv.0 (복습 전)', '1': 'Lv.1', '2': 'Lv.2', '3': 'Lv.3', '4': 'Lv.4', '5': 'Lv.5', '6': 'Lv.6 (숙달)' },
    sorts: { recent: '최근 추가순', az: 'A–Z', due: '복습 예정일', linksAsc: '연결 적은 순', linksDesc: '연결 많은 순' }, links: (n: number) => `연결 ${n}개`, bulkDone: (label: string, n: number) => `${label}: ${n}장`, del: '삭제',
    deleteTitle: '선택한 뜻과 복습 진도를 삭제합니다. 완전히 삭제되는 단어의 관계, 문제와 지문은 유지됩니다', deleteAsk: (n: number, words: number, effects: string[]) => `뜻 ${n}개${words ? ` (다른 뜻이 없는 단어 ${words}개 포함)` : ''}${effects.length ? ` 및 ${effects.join(', ')}` : ''}를 삭제하시겠습니까? 되돌릴 수 없습니다.`, relationsN: (n: number) => `관계 ${n}개`, packChangedN: (n: number) => ` 그중 ${n}장은 콘텐츠 팩 원본과 다르며, 수정한 내용은 보관되지 않습니다.`, keptN: (n: number) => ` 관계 ${n}개는 유지됩니다.`, statesN: (n: number) => `복습 기록 ${n}개`, refsN: (n: number) => `문제, 지문 또는 연습 기록 ${n}개의 참조`, confirmDelete: '삭제 확인', cancel: '취소', deletedDone: '삭제됨', peekNote: '카드에서 동의어와 번역 등의 링크를 따라 살펴볼 수 있습니다.',
    empty: '아직 단어가 없습니다', emptyHint: '첫 단어를 추가하거나 콘텐츠 팩을 가져오세요.', pickPack: '콘텐츠 팩 선택', search: '단어, 정의 또는 태그 검색', lang: '언어', stateLabel: '상태', masteryLabel: '숙련도 (읽기)', speakingLabel: '숙련도 (말하기)', sortLabel: '정렬', selectAll: (cards: number, words: number) => `현재 결과 모두 선택 (카드 ${cards}장, 단어 ${words}개)`, clearFilters: '필터 지우기', select: (name: string) => `“${name}” 선택`, senses: (n: number) => `뜻 ${n}개`, viewLabel: '목록 형식', views: { grid: '카드', list: '목록' }, noDefinition: '(정의 없음)', noMatch: '일치하는 카드가 없습니다.', selection: '선택한 카드', selected: (n: number) => `${n}장 선택됨`, addTag: '태그 추가', addTagTitle: '선택한 모든 카드에 같은 태그를 추가합니다', tagPlaceholder: '태그를 입력하거나 선택하세요…', tagged: '태그 추가됨', startTitle: '보관한 카드를 복습에 추가하고 진도를 이어갑니다', started: '복습에 추가됨', start: '복습에 추가', archiveTitle: '복습 중인 카드를 보관하고 일정을 유지합니다', archivedDone: '보관됨', archive: '보관', masteredChip: '숙달', count: (n: number) => n ? ` (${n})` : '', deselect: '선택 해제', due: '오늘 복습 예정',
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
  /** 打開時的狀態篩選（例：複習頁的「去補定義」只列已鎖定） */
  initialState?: StateFilter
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
export function WordsView({ graph, progress, settings, updateSettings, focus, initialState = 'all', onOpenPacks, onChange, actionsSlot }: Props) {
  const m = useMessages(M)
  const { langs, systemLang } = settings
  const available = useMemo(() => contentLangs(graph.content), [graph])
  const today = useToday()
  const [query, setQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<StateFilter>(initialState)
  const [tagFilter, setTagFilter] = useState<string[]>()
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all')
  const [speakingFilter, setSpeakingFilter] = useState<MasteryFilter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  // 手機固定用列表：兩欄的直式卡片放不下定義；勾選框平常收起來，按「選取」才出現
  const phone = usePhone()
  const [selecting, setSelecting] = useState(false)
  const view: LibraryView = phone ? 'list' : (settings.libraryView ?? 'grid')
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
      const found = w.cards.filter((c) => matchesState(c, stateFilter) && matchesMastery(c, masteryFilter, speakingFilter))
      // 貼上完整的卡片 ID：只列出那一張
      const exact = found.filter((c) => c.sense.id.toLowerCase() === q)
      const cards = exact.length ? exact : found
      if (!cards.length) continue
      if (
        q &&
        !w.lexeme.form.toLowerCase().includes(q) &&
        !exact.length &&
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
  // 用卡片 ID 找到的詞，打開時停在那個意思
  const exactId = (row: WordRow) => row.cards.find((c) => c.sense.id.toLowerCase() === query.trim().toLowerCase())?.sense.id
  const filterKey = JSON.stringify([query, stateFilter, masteryFilter, speakingFilter, sort, langs, tagFilter])
  const setPage = (n: number) => setPageState({ key: filterKey, n })
  const pageIndex = Math.min(page.key === filterKey ? page.n : 0, Math.max(0, pages.length - 1))
  const pageRows = pages[pageIndex] ?? []
  const resultIds = useMemo(() => rows.flatMap((r) => r.cards.map((c) => c.sense.id)), [rows])

  // 選取只算還在結果裡的
  const selectedIds = resultIds.filter((id) => selected.has(id))
  const cardOf = useMemo(() => new Map(words.flatMap((w) => w.cards.map((c) => [c.sense.id, c] as const))), [words])

  const toggle = (ids: string[], on: boolean) => setSelected((prev) => togglePick(prev, ids, on))
  const allSelected = resultIds.length > 0 && selectedIds.length === resultIds.length

  const goTo = (n: number) => {
    setPage(n)
    listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const pick = (status: CardState) => selectedIds.filter((id) => cardOf.get(id)?.status === status)
  const archivedPicked = pick('archived')
  const reviewingPicked = pick('reviewing')

  // 批次刪除：先問伺服器影響（dryRun），批次列變成確認列，確認後才刪
  const [deleting, setDeleting] = useState<SensesDeletion & PackChanged>()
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
      <EnrichPanel graph={graph} progress={progress} settings={settings} updateSettings={updateSettings} onChange={onChange} actionsSlot={actionsSlot} />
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

  const showLang = langs.length > 1
  const clearFilters = () => {
    setQuery('')
    setStateFilter('all')
    setMasteryFilter('all')
    setSpeakingFilter('all')
  }
  const applied = [stateFilter !== 'all', masteryFilter !== 'all', speakingFilter !== 'all', !!tagFilter, langs.length < available.length].filter(Boolean).length
  const selectAll = (
      <label className="mastered-toggle">
        <input type="checkbox" checked={allSelected} disabled={!resultIds.length} onChange={() => toggle(resultIds, !allSelected)} />
        {m.selectAll(resultIds.length, rows.length)}
      </label>
  )

  return (
    <div className="words-page library">
      {headerActions}
      <LibraryFilters
        sectionRef={listTop}
        query={query}
        onQuery={setQuery}
        placeholder={m.search}
        applied={applied}
        results={rows.length}
        onClear={() => {
          clearFilters()
          setTagFilter(undefined)
          updateSettings({ langs: undefined })
        }}
        meta={phone ? (
          <SelectBar
            cards={resultIds.length}
            words={rows.length}
            selecting={selecting}
            onSelecting={(on) => {
              setSelecting(on)
              if (!on) setSelected(new Set())
            }}
          >
            {selectAll}
          </SelectBar>
        ) : (
        <div className="library-meta">
          {selectAll}
          {(query || stateFilter !== 'all' || masteryFilter !== 'all' || speakingFilter !== 'all') && (
            <button
              type="button"
              className="link small"
              onClick={clearFilters}
            >
              {m.clearFilters}
            </button>
          )}
        </div>
        )}
      >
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
          {!phone && <div className="segmented small library-view" role="radiogroup" aria-label={m.viewLabel}>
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
          </div>}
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
      </LibraryFilters>

      {message && (
        <p className="muted small" role="status">
          {message}
        </p>
      )}

      <ul className={`library-list ${view}${selecting ? ' selecting' : ''}`}>
        {pageRows.map((row) => {
          const byId = new Map(row.cards.map((card) => [card.sense.id, card]))
          return <LibraryWordCard key={row.lexeme.id} graph={graph} lexeme={row.lexeme} senses={row.cards.map((card) => card.sense)}
            total={row.total} selected={selected} onSelect={toggle} onOpen={(senseId) => setTrail(startTrail({ lexemeId: row.lexeme.id, ...(senseId ? { senseId, only: true } : exactId(row) ? { senseId: exactId(row) } : {}) }))}
            showLang={showLang} settings={settings} tagFilter={tagFilter}
            extra={(sort === 'linksAsc' || sort === 'linksDesc') ? m.links(row.links) : undefined}
            badge={(sense) => <CardBadges card={byId.get(sense.id)!} />} />
        })}
        {rows.length === 0 && <li className="muted small library-empty">{m.noMatch}</li>}
      </ul>

      <Pager index={pageIndex} total={pages.length} onGo={goTo} />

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
            {!!confirming.packChanged && m.packChangedN(confirming.packChanged)}
            {confirming.relationsKept > 0 && m.keptN(confirming.relationsKept)}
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
            <TagInput
              className="library-bulk-tag"
              dropUp
              value={tagging}
              onChange={setTagging}
              suggestions={knownTags}
              placeholder={m.tagPlaceholder}
              onSubmit={(raw) => {
                if (raw.trim()) void applyTag(raw)
              }}
              onCancel={() => setTagging(undefined)}
            />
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

/** 一張卡的熟練度與狀態小標籤 */
function CardBadges({ card }: { card: CardRow }) {
  const m = useMessages(M)
  const states = useMessages(CARD_STATE_LABELS)
  const [label, kind] =
    card.status === 'locked'
      ? [states.locked, 'locked']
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
