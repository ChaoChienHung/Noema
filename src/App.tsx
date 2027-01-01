import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { vaultErrorHints } from './vaultHints.ts'
import { ContentGraph } from '../shared/graph.ts'
import { LANGUAGES, languageName } from '../shared/languages.ts'
import { REVIEW_ANCHORS, toDateString, type ReviewAnchor } from '../shared/srs.ts'
import { api, ApiError, setApiLang, type VaultSnapshot } from './api.ts'
import { defineMessages, messagesFor, uiLangOf } from '../shared/i18n.ts'
import { useMessages } from './i18n.ts'
import { useToday } from './useToday.ts'
import { offline } from './offline.ts'
import { OfflineAlert, OfflineBadge, OfflineSettings } from './components/OfflineSettings.tsx'
import { UiLangProvider } from './components/UiLangProvider.tsx'
import { THEMES, useSettings, type Settings, type Theme } from './settings.ts'
import { activeLangs, contentLangs, defaultLang } from './langs.ts'
import { FilterPicker } from './components/FilterPicker.tsx'
import { ReviewWrites, overlay, type SubmitReview } from './reviewWrites.ts'
import { withAnswer } from '../shared/senseReview.ts'
import { buildQueue } from './reviewQueue.ts'
import { WordsView } from './modules/WordsView.tsx'
import { QuestionBankView } from './modules/QuestionBankView.tsx'
import { ReviewView } from './modules/ReviewView.tsx'
import { ReadingView } from './modules/ReadingView.tsx'
import type { ReadingKind } from '../shared/readingBridge.ts'
import { PracticeView } from './modules/PracticeView.tsx'
import { isStudioPage, type StudioPage } from './studioPages.ts'
import { ExchangeView } from './modules/ExchangeView.tsx'
import { PacksView } from './modules/PacksView.tsx'
import { ChaptersView } from './modules/ChaptersView.tsx'
import { GrammarView } from './modules/GrammarView.tsx'
import { RoadmapView } from './modules/RoadmapView.tsx'
import { QuarantineView } from './modules/QuarantineView.tsx'
import { StatsView } from './modules/StatsView.tsx'
import { NotesDrawer } from './components/NotesDrawer.tsx'
import { NotesToggle } from './notesToggle.ts'
import { Icon, type IconName } from './components/Icon.tsx'
import { IssueList } from './components/IssueList.tsx'
import { HelpModal } from './components/HelpModal.tsx'
import { SelectionActions } from './components/SelectionActions.tsx'
import { Select } from './components/Select.tsx'
import { ToastHost } from './components/ToastHost.tsx'
import { usePhone } from './phone.ts'

/** 故事重寫好之前，篇章裡的「故事」鎖住（作者決定）；舊的故事畫面留在 RoadmapView。 */
const STORY_ENABLED = false

type TabMeta = { label: string; title: string; subtitle: string }
const TAB_ICONS: Record<TabId, IconName> = {
  roadmap: 'route',
  review: 'cards',
  reading: 'book',
  practice: 'chat',
  words: 'graph',
  questions: 'list',
  stats: 'stats',
  content: 'package',
}
const TAB_ORDER: TabId[] = ['roadmap', 'review', 'reading', 'practice', 'words', 'questions', 'stats', 'content']
/** 手機底部分頁列只放核心分頁，其餘列在「更多」頁，避免底部過擠；閱讀與實戰在手機上合成「練習」一格 */
const MOBILE_PRIMARY_TABS: readonly TabId[] = ['review', 'roadmap', 'reading']
const STUDIO_TABS: readonly PageId[] = ['reading', 'practice']

const M = defineMessages({
  'zh-Hant': {
    tabs: {
      roadmap: { label: '篇章', title: '篇章', subtitle: '學文法、讀故事，練過的會照熟練度複習。' },
      review: { label: '複習', title: '複習', subtitle: '複習中的卡依記憶排程（FSRS）回來，一題一題再練一次。' },
      reading: { label: '閱讀', title: '閱讀', subtitle: '閱讀測驗、克漏字與句子重組：一組題目一起作答與記分，答對答錯會更新題目連到的卡的熟練度（閱讀）。' },
      practice: { label: '實戰', title: '實戰練習', subtitle: '和 AI 練對話與翻譯，和朋友用情境卡或你演我猜練習，或玩填字遊戲複習。' },
      words: { label: '卡庫', title: '卡庫', subtitle: '一個意思就是一張單字卡，管理詞條、關係與局部圖。' },
      questions: { label: '題庫', title: '題庫', subtitle: '你的練習題目：支援搜尋、依語言／題型／狀態／熟練度篩選，與手動或 AI 新增題目。' },
      stats: { label: '統計', title: '學習統計', subtitle: '看看你的複習節奏與學習進展。' },
      content: { label: '擴充', title: '擴充', subtitle: '內容包，以及匯入、匯出你自己的 JSON 檔。' },
    } satisfies Record<TabId, TabMeta>,
    quarantine: { title: '待修正', subtitle: '讀不進來的檔，以及檢查卡片後的建議。' },
    anchors: { scheduled: '原訂排程日', actual: '實際複習日' } satisfies Record<ReviewAnchor, string>,
    themes: { system: '系統', light: '淺色', dark: '深色' } satisfies Record<Theme, string>,
    due: (n: number) => `${n} 個到期`,
    home: (label: string) => `Noema，回到${label}`,
    mainNav: '主選單',
    mobileNav: '主選單（行動版）',
    needsFixing: '待修正',
    quickNotes: '隨手筆記',
    notesTab: '筆記', studio: '練習',
    more: '更多',
    guide: '說明手冊',
    close: '關閉',
    cause: '可能原因：',
    fix: '怎麼修：',
    savingReviews: '複習進度尚未同步', retryReview: '重試', skipReview: '放棄這一筆並重新同步',
    reload: '重新載入',
    loading: '載入中…',
    unreadable: (n: number) => (
      <>
        有 <strong>{n}</strong> 個檔讀不進來，其他內容照常使用。
      </>
    ),
    suggestions: (n: number) => (
      <>
        卡片檢查有 <strong>{n}</strong> 個建議等你看。
      </>
    ),
    goFix: '前往修正',
    exchange: '匯入 / 匯出',
    exchangeHint: '內容與進度都是你自己的 JSON 檔。',
    filters: '篩選',
    language: '語言',
    settings: '設定',
    systemLang: '系統語言',
    systemLangHint: '介面、定義、翻譯與說明都用這個語言（介面支援中文、英文，印尼文與韓文仍有部分內容顯示英文）；學習語言可在各頁篩選。',
    anchor: '下次複習的基準日',
    anchorScheduled: '逾期複習時，維持原本的排程節奏。',
    anchorActual: '從實際複習的日期開始計算。',
    theme: '外觀',
  },
  en: {
    tabs: {
      roadmap: { label: 'Chapters', title: 'Chapters', subtitle: 'Learn grammar and follow stories; what you practise comes back by mastery.' },
      review: { label: 'Review', title: 'Review', subtitle: 'Cards you are reviewing come back on a memory schedule (FSRS), one at a time.' },
      reading: { label: 'Reading', title: 'Reading', subtitle: 'Reading comprehension, cloze and sentence building: answer and score a set at a time; your answers update the reading mastery of the cards each question links to.' },
      practice: { label: 'Practice', title: 'Practice', subtitle: 'Talk and translate with an AI, practise with a friend using scene cards or charades, or review with a crossword.' },
      words: { label: 'Cards', title: 'Card library', subtitle: 'One card per meaning — manage words, relations and local graphs.' },
      questions: { label: 'Questions', title: 'Question bank', subtitle: 'Your practice questions: search, filter by language, type, status and mastery, and add questions manually or with AI.' },
      stats: { label: 'Stats', title: 'Stats', subtitle: 'Your review rhythm and progress.' },
      content: { label: 'Explore', title: 'Explore', subtitle: 'Content packs, and importing or exporting your own JSON files.' },
    },
    quarantine: { title: 'Needs fixing', subtitle: "Files that couldn't be read, and suggestions from card checks." },
    anchors: { scheduled: 'Scheduled date', actual: 'Actual review date' },
    themes: { system: 'System', light: 'Light', dark: 'Dark' },
    due: (n: number) => `${n} due`,
    home: (label: string) => `Noema, back to ${label}`,
    mainNav: 'Main menu',
    mobileNav: 'Main menu (mobile)',
    needsFixing: 'Needs fixing',
    quickNotes: 'Quick notes',
    notesTab: 'Notes', studio: 'Practice',
    more: 'More',
    guide: 'User guide',
    close: 'Close',
    cause: 'Likely cause: ',
    fix: 'How to fix: ',
    savingReviews: 'Review changes pending', retryReview: 'Retry', skipReview: 'Discard this rating and resync',
    reload: 'Reload',
    loading: 'Loading…',
    unreadable: (n: number) => (
      <>
        <strong>{n}</strong> file{n === 1 ? '' : 's'} couldn't be read. Everything else works as usual.
      </>
    ),
    suggestions: (n: number) => (
      <>
        Card checks have <strong>{n}</strong> suggestion{n === 1 ? '' : 's'} for you.
      </>
    ),
    goFix: 'Fix them',
    exchange: 'Import / Export',
    exchangeHint: 'Your content and progress are your own JSON files.',
    filters: 'Filters',
    language: 'Language',
    settings: 'Settings',
    systemLang: 'System language',
    systemLangHint: 'The interface, definitions, translations and notes use this language (Indonesian and Korean interface translations are still incomplete). Filter learning languages on each page.',
    anchor: 'Next review counts from',
    anchorScheduled: 'When you review late, keep the original schedule.',
    anchorActual: 'Count from the day you actually reviewed.',
    theme: 'Appearance',
  },
  id: {
    tabs: {
      roadmap: { label: 'Bab', title: 'Bab', subtitle: 'Pelajari tata bahasa dan ikuti cerita; yang sudah dilatih diulas sesuai penguasaan.' },
      review: { label: 'Ulasan', title: 'Ulasan', subtitle: 'Tinjau kartu satu per satu sesuai jadwal ingatan (FSRS).' },
      reading: { label: 'Bacaan', title: 'Bacaan', subtitle: 'Kerjakan pemahaman bacaan, teks rumpang, dan susun kalimat.' },
      practice: { label: 'Latihan', title: 'Latihan', subtitle: 'Berlatih dengan AI, bersama teman lewat kartu situasi atau tebak gaya, atau mengulas dengan teka-teki silang.' },
      words: { label: 'Kartu', title: 'Koleksi kartu', subtitle: 'Satu kartu untuk setiap makna; kelola kata dan hubungannya.' },
      questions: { label: 'Soal', title: 'Bank soal', subtitle: 'Cari, saring, dan tambahkan soal latihan.' },
      stats: { label: 'Statistik', title: 'Statistik belajar', subtitle: 'Lihat ritme dan kemajuan belajar Anda.' },
      content: { label: 'Jelajahi', title: 'Jelajahi', subtitle: 'Paket konten serta impor dan ekspor berkas JSON.' },
    },
    quarantine: { title: 'Perlu diperbaiki', subtitle: 'Berkas yang tidak terbaca dan saran pemeriksaan kartu.' },
    anchors: { scheduled: 'Tanggal terjadwal', actual: 'Tanggal ulasan' }, themes: { system: 'Sistem', light: 'Terang', dark: 'Gelap' },
    due: (n: number) => `${n} jatuh tempo`,
    home: (label: string) => `Noema, kembali ke ${label}`, mainNav: 'Menu utama', mobileNav: 'Menu utama (ponsel)',
    needsFixing: 'Perlu diperbaiki', quickNotes: 'Catatan cepat', notesTab: 'Catatan', studio: 'Latihan', more: 'Lainnya', guide: 'Panduan pengguna', close: 'Tutup', cause: 'Kemungkinan penyebab: ', fix: 'Cara memperbaiki: ',
    savingReviews: 'Perubahan ulasan belum disinkronkan', retryReview: 'Coba lagi', skipReview: 'Buang penilaian ini dan sinkronkan ulang',
    reload: 'Muat ulang', loading: 'Memuat…', unreadable: (n: number) => <><strong>{n}</strong> berkas tidak terbaca. Konten lain tetap tersedia.</>,
    suggestions: (n: number) => <>Ada <strong>{n}</strong> saran pemeriksaan kartu.</>, goFix: 'Perbaiki',
    exchange: 'Impor / Ekspor', exchangeHint: 'Konten dan progres Anda adalah berkas JSON milik Anda.', filters: 'Filter', language: 'Bahasa', settings: 'Pengaturan',
    systemLang: 'Bahasa sistem', systemLangHint: 'Bahasa untuk antarmuka, definisi, terjemahan, dan penjelasan. Sebagian terjemahan antarmuka masih menggunakan bahasa Inggris.',
    anchor: 'Dasar ulasan berikutnya', anchorScheduled: 'Jika ulasan terlambat, pertahankan jadwal semula.', anchorActual: 'Hitung dari tanggal ulasan sebenarnya.', theme: 'Tampilan',
  },
  ko: {
    tabs: {
      roadmap: { label: '챕터', title: '챕터', subtitle: '문법을 배우고 이야기를 읽으며, 연습한 내용은 숙련도에 따라 복습합니다.' },
      review: { label: '복습', title: '복습', subtitle: '기억 일정(FSRS)에 따라 카드를 하나씩 복습합니다.' },
      reading: { label: '읽기', title: '읽기', subtitle: '독해, 빈칸 채우기와 문장 배열을 연습합니다.' },
      practice: { label: '실전', title: '실전 연습', subtitle: 'AI와 회화·번역을 연습하고, 친구와 상황 카드나 몸으로 말해요를 하거나, 십자말풀이로 복습합니다.' },
      words: { label: '카드', title: '카드 보관함', subtitle: '뜻마다 카드 한 장으로 단어와 관계를 관리합니다.' },
      questions: { label: '문제', title: '문제 보관함', subtitle: '연습 문제를 검색하고 분류하거나 추가합니다.' },
      stats: { label: '통계', title: '학습 통계', subtitle: '복습 현황과 학습 진도를 확인하세요.' },
      content: { label: '확장', title: '확장', subtitle: '콘텐츠 팩과 JSON 파일 가져오기 및 내보내기.' },
    },
    quarantine: { title: '수정 필요', subtitle: '읽을 수 없는 파일과 카드 검토 제안.' },
    anchors: { scheduled: '예정된 날짜', actual: '실제 복습일' }, themes: { system: '시스템', light: '라이트', dark: '다크' },
    due: (n: number) => `복습 예정 ${n}개`,
    home: (label: string) => `Noema, ${label}(으)로 돌아가기`, mainNav: '주 메뉴', mobileNav: '주 메뉴 (모바일)',
    needsFixing: '수정 필요', quickNotes: '빠른 메모', notesTab: '메모', studio: '연습', more: '더 보기', guide: '사용 설명서', close: '닫기', cause: '가능한 원인: ', fix: '해결 방법: ',
    savingReviews: '복습 변경 사항이 동기화되지 않음', retryReview: '다시 시도', skipReview: '이 평가를 버리고 다시 동기화',
    reload: '새로고침', loading: '불러오는 중…', unreadable: (n: number) => <><strong>{n}</strong>개 파일을 읽을 수 없습니다. 다른 콘텐츠는 사용할 수 있습니다.</>,
    suggestions: (n: number) => <>카드 검토 제안이 <strong>{n}</strong>개 있습니다.</>, goFix: '수정하기',
    exchange: '가져오기 / 내보내기', exchangeHint: '콘텐츠와 진도는 각각 JSON 파일로 저장됩니다.', filters: '필터', language: '언어', settings: '설정',
    systemLang: '시스템 언어', systemLangHint: '인터페이스, 정의, 번역과 설명에 사용할 언어입니다. 일부 인터페이스 번역은 아직 영어로 표시됩니다.',
    anchor: '다음 복습 기준일', anchorScheduled: '늦게 복습해도 원래 일정을 유지합니다.', anchorActual: '실제 복습일부터 계산합니다.', theme: '화면 테마',
  },
})

const HOME_TAB: TabId = 'review'
type TabId = 'roadmap' | 'review' | 'reading' | 'practice' | 'words' | 'questions' | 'stats' | 'content'
/** 「待修正」不是選單上的分頁：有讀不進來的檔時，從提示列進去 */
/** more：手機的「更多」頁，列出不在底部分頁列的頁面與工具 */
type PageId = TabId | 'quarantine' | 'more'

const THEME_ICONS: Record<Theme, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' }

export function App() {
  const phone = usePhone()
  const [picked, setTab] = useState<PageId>(HOME_TAB)
  // 「更多」只有手機有：畫面變寬時側欄已經列出全部
  const tab = picked === 'more' && !phone ? HOME_TAB : picked
  const [snapshot, setSnapshot] = useState<VaultSnapshot>()
  const [sync, setSync] = useState<{ pending: number; error?: string }>({ pending: 0 })
  const [writes] = useState(() => new ReviewWrites(
    states => setSnapshot(old => old && { ...old, progress: overlay(old.progress, states) }),
    (pending, error) => setSync({ pending, error }),
  ))
  const submitReview: SubmitReview = useCallback((item, previous, grade, anchor, answerAt) => {
    const saved = writes.submit(item, previous, grade, anchor, answerAt)
    // 題庫的答對率先加上這一次；重新讀取後以複習紀錄為準
    if (item.itemType === 'question') setSnapshot(old => old && { ...old, answers: withAnswer(old.answers, item, grade, toDateString(new Date())) })
    return saved
  }, [writes])
  useEffect(() => {
    if (!sync.pending) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [sync.pending])
  const [error, setError] = useState<ApiError>()
  const [helpOpen, setHelpOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const notesToggle = useMemo(() => ({ open: notesOpen, toggle: () => setNotesOpen((v) => !v) }), [notesOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 中文等輸入法開著時 key 可能不是「.」，改看實體按鍵；key 是英文字母時不算（別種鍵盤配置，例：Dvorak）
      const period = e.key === '.' || (e.code === 'Period' && !/^[a-z]$/i.test(e.key))
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && period) {
        e.preventDefault()
        setNotesOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [rawSettings, updateSettings] = useSettings()
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null)
  // 右邊的篩選欄：語言＋這一頁自己的篩選（頁面用 portal 放進 railSlot）
  const [railSlot, setRailSlot] = useState<HTMLDivElement | null>(null)
  const today = useToday()
  const content = snapshot?.content
  const graph = useMemo(() => content && new ContentGraph(content), [content])
  // 同時學好幾個語言：語言篩選（複習、卡庫、內容共用）與只能選一個語言時的預設
  const available = useMemo(() => (content ? contentLangs(content) : []), [content])
  const settings: Settings = useMemo(
    () => ({ ...rawSettings, langs: activeLangs(rawSettings, available), lastLang: defaultLang(rawSettings, available) }),
    [rawSettings, available],
  )
  const queue = useMemo(
    () => (graph && snapshot ? buildQueue(graph, snapshot.progress, settings.langs, settings.systemLang, today, snapshot.answers) : undefined),
    [graph, snapshot, settings.langs, settings.systemLang, today],
  )
  const dueTotal = queue?.reviewCounts.due ?? 0
  // 介面語言跟著系統語言；API 請求也帶著它（伺服器訊息與 AI Prompt）
  const m = messagesFor(M, settings.systemLang)
  setApiLang(settings.systemLang)
  useEffect(() => {
    document.documentElement.lang = uiLangOf(settings.systemLang)
  }, [settings.systemLang])
  const TABS = TAB_ORDER.map((id) => ({ id, icon: TAB_ICONS[id], ...m.tabs[id] }))

  useEffect(() => {
    if (settings.theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', settings.theme)
    // 瀏覽器與狀態列的底色跟著頁面底色（--bg-page），顏色仍只定義在 tokens.css
    const sync = () => {
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (!meta) {
        meta = document.createElement('meta')
        meta.name = 'theme-color'
        document.head.append(meta)
      }
      meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg-page').trim()
    }
    sync()
    const dark = window.matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', sync)
    return () => dark.removeEventListener('change', sync)
  }, [settings.theme])

  // 連續編輯會同時有好幾次重新讀取：比已套用的還早開始的那次，資料較舊，不能蓋回去
  const reloads = useRef({ started: 0, applied: 0 })
  const reload = useCallback(async () => {
    const turn = ++reloads.current.started
    try {
      // 讀取期間若已有評分落盤，舊快照可能缺那一筆。
      let revision = writes.revision
      let fresh = await api.loadVault()
      while (revision !== writes.revision) {
        revision = writes.revision
        fresh = await api.loadVault()
      }
      if (turn < reloads.current.applied) return
      reloads.current.applied = turn
      setSnapshot({ ...fresh, progress: overlay(fresh.progress, writes.pending()) })
      setError(undefined)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(String(err)))
    }
  }, [writes])

  useEffect(() => {
    let cancelled = false
    api.loadVault(true).then(
      (s) => !cancelled && setSnapshot(s),
      (err) => !cancelled && setError(err instanceof ApiError ? err : new ApiError(String(err))),
    )
    return () => {
      cancelled = true
    }
  }, [])

  // 離線的裝置：打開、回到前景、網路恢復時自動同步；同步帶回新資料就換上
  useEffect(() => {
    const sync = () => {
      if (offline.enabled && document.visibilityState === 'visible') void offline.sync()
    }
    offline.onFresh = () => {
      if (!offline.enabled) return
      const turn = ++reloads.current.started
      void offline.snapshot().then((fresh) => {
        if (!fresh || turn < reloads.current.applied) return
        reloads.current.applied = turn
        setSnapshot({ ...fresh, progress: overlay(fresh.progress, writes.pending()) })
        setError(undefined)
      })
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('online', sync)
    return () => {
      offline.onFresh = undefined
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('online', sync)
    }
  }, [writes])

  /** 閱讀與實戰選了哪個模式；沒選時是模式卡 */
  const [drill, setDrill] = useState<ReadingKind | StudioPage>()
  const studio = phone && STUDIO_TABS.includes(tab)
  const current = studio ? { title: m.studio, subtitle: '' } : tab === 'more' ? { title: m.more, subtitle: '' } : (TABS.find((t) => t.id === tab) ?? m.quarantine)
  /** 有右邊篩選欄的頁（卡庫自己有兩欄，語言篩選放在詞清單上面） */
  // 內容包打開成整頁時，只留內容包頁（它有自己的側欄）
  const [openPack, setOpenPack] = useState<string>()
  const hasRail = tab === 'review' || (tab === 'content' && !openPack)
  const quarantined = (snapshot?.quarantine.length ?? 0) + (snapshot?.reviews.reduce((n, r) => n + r.findings.length, 0) ?? 0)
  /** 從別頁帶著狀態篩選打開卡庫；一般切換分頁時清掉 */
  const [wordsState, setWordsState] = useState<'locked'>()
  const openTab = useCallback((id: PageId) => {
    setTab(id)
    setDrill(undefined)
    setWordsState(undefined)
    setOpenPack(undefined)
    window.scrollTo({ top: 0 })
  }, [])

  const renderNavButton = (t: (typeof TABS)[number], className: string, iconSize: number) => (
    <button
      key={t.id}
      className={`${className}${t.id === tab ? ' active' : ''}`}
      aria-current={t.id === tab ? 'page' : undefined}
      onClick={() => openTab(t.id)}
    >
      <span className="nav-icon">
        <Icon name={t.icon} size={iconSize} />
      </span>
      <span className="nav-label">{t.label}</span>
      {t.id === 'review' && dueTotal > 0 && (
        <span className="nav-badge" aria-label={m.due(dueTotal)}>
          {dueTotal > 99 ? '99+' : dueTotal}
        </span>
      )}
    </button>
  )

  const navItems = (className: string, iconSize: number) => TABS.map((t) => renderNavButton(t, className, iconSize))
  const mobilePrimary = MOBILE_PRIMARY_TABS.flatMap((id) => TABS.filter((t) => t.id === id))
  const langFilter = available.length > 1 && (
    <FilterPicker
      label={m.language}
      options={available.map((l) => ({ value: l, label: languageName(l) }))}
      selected={settings.langs}
      onChange={(langs) => updateSettings({ langs })}
      onSelectAll={() => updateSettings({ langs: undefined })}
    />
  )
  const pickDrill = (id: PageId, mode: ReadingKind | StudioPage | undefined) => {
    setTab(id)
    setDrill(mode)
    window.scrollTo({ top: 0 })
  }
  const mobileMore = TABS.filter((t) => !MOBILE_PRIMARY_TABS.includes(t.id) && t.id !== 'practice')
  const moreActive = tab === 'more' || mobileMore.some((t) => t.id === tab) || tab === 'quarantine'

  return (
    <UiLangProvider systemLang={settings.systemLang}>
    <NotesToggle value={notesToggle}>
    <div className="app">
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => openTab(HOME_TAB)}
          aria-label={m.home(m.tabs[HOME_TAB].label)}
        >
          <span className="brand-dot" aria-hidden="true" />
          Noema
        </button>
        <OfflineBadge />
        <nav className="side-nav" aria-label={m.mainNav}>
          {navItems('side-item', 18)}
          {quarantined > 0 && (
            <button
              className={tab === 'quarantine' ? 'side-item quarantine-item active' : 'side-item quarantine-item'}
              aria-current={tab === 'quarantine' ? 'page' : undefined}
              onClick={() => openTab('quarantine')}
            >
              <span className="nav-icon">
                <Icon name="alert" size={18} />
              </span>
              <span className="nav-label">{m.needsFixing}</span>
              <span className="nav-badge warn">{quarantined}</span>
            </button>
          )}
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className={notesOpen ? 'side-item side-notes active' : 'side-item side-notes'}
            aria-expanded={notesOpen}
            onClick={() => setNotesOpen((v) => !v)}
          >
            <span className="nav-icon">
              <Icon name="note" size={18} />
            </span>
            <span className="nav-label">{m.quickNotes}</span>
          </button>
          <button type="button" className="side-item side-info" onClick={() => setHelpOpen(true)}>
            <span className="nav-icon">
              <Icon name="info" size={18} />
            </span>
            <span className="nav-label">{m.guide}</span>
          </button>
          <SettingsMenu settings={settings} updateSettings={updateSettings} vaultPath={snapshot?.vaultPath} />
        </div>
      </aside>

      <main className="main">
        <header className="page-head">
          <div className="page-head-text">
            <h1>{current.title}</h1>
            {current.subtitle && <p className="muted">{current.subtitle}</p>}
          </div>
          {/* 這一頁的主要動作（例如卡庫的「新增單字」），由頁面用 portal 放進來 */}
          <div className="page-actions" ref={setActionsSlot} />
        </header>

        {sync.error && (
          <section role="alert" className="panel error">
            <p>{m.savingReviews} ({sync.pending}) · {writes.pending()[0]?.itemId} · {sync.error}</p>
            <button onClick={writes.retry}>{m.retryReview}</button>
            <button onClick={() => { writes.skipFailed(); void reload() }}>{m.skipReview}</button>
          </section>
        )}
        <OfflineAlert />
        {error && (
          <section className="panel error">
            <p>{error.message}</p>
            {vaultErrorHints(error.message, error.issues, uiLangOf(settings.systemLang)).map((h) => (
              <div key={h.cause} className="vault-hint">
                <p>
                  <strong>{m.cause}</strong>
                  {h.cause}
                </p>
                <p>
                  <strong>{m.fix}</strong>
                  {h.fix}
                </p>
              </div>
            ))}
            <IssueList issues={error.issues} />
            <button onClick={() => void reload()}>{m.reload}</button>
          </section>
        )}
        {!snapshot && !error && <p className="muted">{m.loading}</p>}
        {quarantined > 0 && tab !== 'quarantine' && (
          <button className="quarantine-banner" onClick={() => openTab('quarantine')}>
            <span>
              {snapshot!.quarantine.length > 0 ? m.unreadable(snapshot!.quarantine.length) : m.suggestions(quarantined)}
            </span>
            <span className="quarantine-banner-go">{m.goFix}</span>
          </button>
        )}
        <div className={hasRail ? 'page-body with-rail' : 'page-body'}>
          <div className="page-main">
            {tab === 'more' && (
              <div className="more-page">
                <section>
                  {mobileMore.map((t) => (
                    <button key={t.id} type="button" className="more-item" onClick={() => openTab(t.id)}>
                      <Icon name={t.icon} size={20} />
                      <span className="more-item-text">
                        <strong>{t.label}</strong>
                        <span className="muted small">{t.subtitle}</span>
                      </span>
                      <Icon name="chevronDown" size={16} className="more-item-go" />
                    </button>
                  ))}
                  {quarantined > 0 && (
                    <button type="button" className="more-item" onClick={() => openTab('quarantine')}>
                      <Icon name="alert" size={20} />
                      <span className="more-item-text">
                        <strong>{m.needsFixing}</strong>
                        <span className="muted small">{m.quarantine.subtitle}</span>
                      </span>
                      <span className="nav-badge warn">{quarantined}</span>
                    </button>
                  )}
                </section>
                <section>
                  <button type="button" className="more-item" onClick={() => setHelpOpen(true)}>
                    <Icon name="info" size={20} />
                    <strong>{m.guide}</strong>
                  </button>
                  <SettingsMenu className="more-item" settings={settings} updateSettings={updateSettings} vaultPath={snapshot?.vaultPath} />
                </section>
              </div>
            )}
            {snapshot && graph && tab === 'quarantine' && (
              <QuarantineView
                files={snapshot.quarantine}
                reviews={snapshot.reviews}
                graph={graph}
                settings={settings}
                onChange={reload}
              />
            )}
            {snapshot && graph && tab === 'roadmap' && (
              <ChaptersView
                grammar={
                  <GrammarView
                    snapshot={snapshot}
                    graph={graph}
                    settings={settings}
                    updateSettings={updateSettings}
                    onChange={reload}
                    onOpenReview={() => openTab('review')}
                  />
                }
                story={
                  STORY_ENABLED && (
                    <RoadmapView
                      snapshot={snapshot}
                      settings={settings}
                      onChange={reload}
                      onOpenPacks={() => openTab('content')}
                      onOpenReview={() => openTab('review')}
                    />
                  )
                }
              />
            )}
            {snapshot && graph && queue && tab === 'review' && (
              <ReviewView
                submitReview={submitReview}
                railSlot={railSlot}
                updateSettings={updateSettings}
                graph={graph}
                queue={queue}
                progress={snapshot.progress}
                settings={settings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
                onOpenWords={() => openTab('words')}
                onOpenLocked={() => {
                  openTab('words')
                  setWordsState('locked')
                }}
              />
            )}
            {snapshot && graph && (studio ? !isStudioPage(drill) : tab === 'reading') && (
              <ReadingView
                mode={isStudioPage(drill) ? undefined : drill}
                onMode={(mode) => pickDrill('reading', mode)}
                langFilter={langFilter}
                graph={graph}
                progress={snapshot.progress}
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
              />
            )}
            {snapshot && graph && (studio ? !drill || isStudioPage(drill) : tab === 'practice') && (
              <PracticeView
                mode={isStudioPage(drill) ? drill : undefined}
                onMode={(mode) => pickDrill('practice', mode)}
                graph={graph}
                progress={snapshot.progress}
                onOpenWord={() => openTab('words')}
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                submitReview={submitReview}
              />
            )}
            {snapshot && graph && tab === 'words' && (
              <WordsView
                graph={graph}
                initialState={wordsState}
                progress={snapshot.progress}
                settings={settings}
                updateSettings={updateSettings}
                actionsSlot={actionsSlot}
                onOpenPacks={() => openTab('content')}
                onChange={reload}
              />
            )}
            {snapshot && graph && tab === 'questions' && (
              <QuestionBankView
                graph={graph}
                progress={snapshot.progress}
                answers={snapshot.answers}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                actionsSlot={actionsSlot}
              />
            )}
            {snapshot && graph && tab === 'stats' && (
              <StatsView graph={graph} progress={snapshot.progress} settings={settings} updateSettings={updateSettings} today={today} onChange={reload} />
            )}
            {snapshot && graph && tab === 'content' && (
              <div className="content-page">
                <PacksView snapshot={snapshot} settings={settings} onChange={reload} open={openPack} onOpen={setOpenPack} />
                {!openPack && <section className="pack-section">
                  <div className="section-head">
                    <h2>{m.exchange}</h2>
                    <p className="muted small">{m.exchangeHint}</p>
                  </div>
                  <ExchangeView snapshot={snapshot} onChange={reload} />
                </section>}
              </div>
            )}
          </div>
          {hasRail && snapshot && (
            <aside className="filter-rail" aria-label={m.filters}>
              {langFilter}
              <div className="rail-slot" ref={setRailSlot} />
            </aside>
          )}
        </div>
      </main>
      <ToastHost />

      <nav className="tabbar" aria-label={m.mobileNav}>
        {mobilePrimary.map((t) => renderNavButton(t.id === 'reading' ? { ...t, id: tab === 'practice' ? tab : t.id, icon: 'edit', label: m.studio } : t, 'tabbar-item', 20))}
        {/* 不是換頁：在目前這一頁上面彈出筆記 */}
        <button
          type="button"
          className={notesOpen ? 'tabbar-item active' : 'tabbar-item'}
          aria-label={m.quickNotes}
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen((v) => !v)}
        >
          <span className="nav-icon">
            <Icon name="note" size={20} />
          </span>
          <span className="nav-label">{m.notesTab}</span>
        </button>
        <button
          type="button"
          className={moreActive ? 'tabbar-item active' : 'tabbar-item'}
          aria-current={tab === 'more' ? 'page' : undefined}
          onClick={() => openTab('more')}
        >
          <span className="nav-icon">
            <Icon name="more" size={20} />
          </span>
          <span className="nav-label">{m.more}</span>
        </button>
      </nav>
      <NotesDrawer open={notesOpen} onClose={() => setNotesOpen(false)} />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      {snapshot && graph && (
        <SelectionActions
          graph={graph}
          progress={snapshot.progress}
          settings={settings}
          updateSettings={updateSettings}
          onChange={reload}
          onOpenWord={() => openTab('words')}
        />
      )}
    </div>
    </NotesToggle>
    </UiLangProvider>
  )
}

type UpdateSettings = ReturnType<typeof useSettings>[1]

/** 側欄底部的設定：與「說明手冊」對齊的圖示＋文字按鈕，點開為置中彈出視窗（語言、排程基準日、外觀）。 */
function SettingsMenu({
  settings,
  updateSettings,
  vaultPath,
  className = 'side-item',
}: {
  className?: string
  settings: Settings
  updateSettings: UpdateSettings
  vaultPath?: string
}) {
  const [open, setOpen] = useState(false)
  const languageOptions = LANGUAGES.map((l) => ({ value: l.code, label: l.name }))
  const m = useMessages(M)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        className={open ? `${className} active` : className}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="nav-icon">
          <Icon name="settings" size={18} />
        </span>
        <span className="nav-label">{m.settings}</span>
      </button>
      {/* 放到 body：手機的頂部列有 backdrop-filter，會變成 position: fixed 的定位基準，視窗會跑出畫面 */}
      {open && createPortal(
        <div className="modal-backdrop settings-backdrop" onClick={() => setOpen(false)}>
          <div
            className="modal settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="settings-modal-head">
              <div className="settings-modal-title">
                <span className="help-head-icon">
                  <Icon name="settings" size={18} />
                </span>
                <h2 id="settings-modal-title">{m.settings}</h2>
              </div>
              <button type="button" className="icon-button" aria-label={m.close} onClick={() => setOpen(false)}>
                <Icon name="close" size={18} />
              </button>
            </header>
            <div className="settings-modal-body">
              <div className="field">
                <span className="field-label" id="system-lang-label">
                  {m.systemLang}
                </span>
                <Select
                  value={settings.systemLang}
                  options={languageOptions}
                  labelId="system-lang-label"
                  onChange={(v) => updateSettings({ systemLang: v })}
                />
                <span className="field-hint">{m.systemLangHint}</span>
              </div>
              <div className="field">
                <span className="field-label">{m.anchor}</span>
                <div className="pills anchor-pills" role="radiogroup" aria-label={m.anchor}>
                  {REVIEW_ANCHORS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={settings.reviewAnchor === a}
                      className={settings.reviewAnchor === a ? 'pill active' : 'pill'}
                      onClick={() => updateSettings({ reviewAnchor: a })}
                    >
                      {m.anchors[a]}
                    </button>
                  ))}
                </div>
                <span className="field-hint">
                  {settings.reviewAnchor === 'scheduled' ? m.anchorScheduled : m.anchorActual}
                </span>
              </div>
              <div className="field">
                <span className="field-label">{m.theme}</span>
                <div className="pills" role="radiogroup" aria-label={m.theme}>
                  {THEMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={settings.theme === t}
                      className={settings.theme === t ? 'pill active' : 'pill'}
                      onClick={() => updateSettings({ theme: t })}
                    >
                      <Icon name={THEME_ICONS[t]} size={15} />
                      {m.themes[t]}
                    </button>
                  ))}
                </div>
              </div>
              <OfflineSettings />
              {vaultPath && (
                <p className="vault-path" title={vaultPath}>
                  Vault · {vaultPath}
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
