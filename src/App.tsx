import { useCallback, useEffect, useMemo, useState } from 'react'
import { vaultErrorHints } from './vaultHints.ts'
import { ContentGraph } from '../shared/graph.ts'
import { LANGUAGES, languageName } from '../shared/languages.ts'
import { REVIEW_ANCHORS, toDateString, type ReviewAnchor } from '../shared/srs.ts'
import { api, ApiError, setApiLang, type VaultSnapshot } from './api.ts'
import { defineMessages, messagesFor, uiLangOf } from '../shared/i18n.ts'
import { useMessages } from './i18n.ts'
import { UiLangProvider } from './components/UiLangProvider.tsx'
import { THEMES, useSettings, type Settings, type Theme } from './settings.ts'
import { activeLangs, contentLangs, defaultLang } from './langs.ts'
import { FilterPicker } from './components/FilterPicker.tsx'
import { ReviewWrites, overlay } from './reviewWrites.ts'
import { buildQueue } from './reviewQueue.ts'
import { WordsView } from './modules/WordsView.tsx'
import { QuestionBankView } from './modules/QuestionBankView.tsx'
import { ReviewView } from './modules/ReviewView.tsx'
import { ReadingView } from './modules/ReadingView.tsx'
import { PracticeView } from './modules/PracticeView.tsx'
import { ExchangeView } from './modules/ExchangeView.tsx'
import { PacksView } from './modules/PacksView.tsx'
import { RoadmapView } from './modules/RoadmapView.tsx'
import { QuarantineView } from './modules/QuarantineView.tsx'
import { StatsView } from './modules/StatsView.tsx'
import { NotesDrawer } from './components/NotesDrawer.tsx'
import { Icon, type IconName } from './components/Icon.tsx'
import { IssueList } from './components/IssueList.tsx'
import { HelpModal } from './components/HelpModal.tsx'
import { SelectionActions } from './components/SelectionActions.tsx'
import { Select } from './components/Select.tsx'
import { ToastHost } from './components/ToastHost.tsx'

/**
 * 學習路線（故事）先鎖住：目前專心做單字卡。選單上照樣列出，但顯示鎖頭、不能點（作者決定）。
 * 程式與資料都保留；打開時把這裡改成 true，並把預設分頁改回 'roadmap'。
 */
const ROADMAP_ENABLED = false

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
/** 手機底部分頁列只放 4 個核心分頁，其餘收進「更多」展開選單，避免底部過擠 */
const MOBILE_PRIMARY_TABS: readonly TabId[] = ['review', 'reading', 'words', 'questions']

const M = defineMessages({
  'zh-Hant': {
    tabs: {
      roadmap: { label: '學習路線', title: '學習路線', subtitle: '跟著故事一集一集往下讀：先讀劇本，再學這一集的文法，最後換你上場。' },
      review: { label: '複習', title: '複習', subtitle: '複習中的卡依記憶排程（FSRS）回來，一題一題再練一次。' },
      reading: { label: '閱讀', title: '閱讀', subtitle: '閱讀測驗、克漏字與句子重組：一組題目一起作答與記分，答對答錯會更新題目連到的卡的熟練度（閱讀）。' },
      practice: { label: '實戰', title: '實戰練習', subtitle: '用外部 LLM 練對話與翻譯，練完貼回回饋，更新閱讀與口說的熟練度。' },
      words: { label: '卡庫', title: '卡庫', subtitle: '一個意思就是一張單字卡，管理詞條、關係與局部圖。' },
      questions: { label: '題庫', title: '題庫', subtitle: '你的練習題目：支援搜尋、依語言／題型／狀態／熟練度篩選，與手動或 AI 新增題目。' },
      stats: { label: '統計', title: '學習統計', subtitle: '看看你的複習節奏與學習進展。' },
      content: { label: '擴充', title: '擴充', subtitle: '內容包，以及匯入、匯出你自己的 JSON 檔。' },
    } satisfies Record<TabId, TabMeta>,
    quarantine: { title: '待修正', subtitle: '讀不進來的檔，以及檢查卡片後的建議。' },
    anchors: { scheduled: '原訂排程日', actual: '實際複習日' } satisfies Record<ReviewAnchor, string>,
    themes: { system: '系統', light: '淺色', dark: '深色' } satisfies Record<Theme, string>,
    lockedSoon: (label: string) => `${label}之後開放`,
    soon: '之後開放',
    due: (n: number) => `${n} 個到期`,
    home: (label: string) => `Noema，回到${label}`,
    mainNav: '主選單',
    mobileNav: '主選單（行動版）',
    needsFixing: '待修正',
    quickNotes: '隨手筆記',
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
    systemLangHint: '介面、定義、翻譯與說明都用這個語言（介面目前有中文與英文，其他語言先顯示英文）；學習語言可在各頁篩選。',
    anchor: '下次複習的基準日',
    anchorScheduled: '逾期複習時，維持原本的排程節奏。',
    anchorActual: '從實際複習的日期開始計算。',
    theme: '外觀',
  },
  en: {
    tabs: {
      roadmap: { label: 'Roadmap', title: 'Roadmap', subtitle: 'Follow the story episode by episode: read the script, learn the grammar, then take your turn.' },
      review: { label: 'Review', title: 'Review', subtitle: 'Cards you are reviewing come back on a memory schedule (FSRS), one at a time.' },
      reading: { label: 'Reading', title: 'Reading', subtitle: 'Reading comprehension, cloze and sentence building: answer and score a set at a time; your answers update the reading mastery of the cards each question links to.' },
      practice: { label: 'Practice', title: 'Practice', subtitle: 'Practise conversation and translation with an outside LLM, then paste back its feedback to update reading and speaking mastery.' },
      words: { label: 'Cards', title: 'Card library', subtitle: 'One card per meaning — manage words, relations and local graphs.' },
      questions: { label: 'Questions', title: 'Question bank', subtitle: 'Your practice questions: search, filter by language, type, status and mastery, and add questions manually or with AI.' },
      stats: { label: 'Stats', title: 'Stats', subtitle: 'Your review rhythm and progress.' },
      content: { label: 'Explore', title: 'Explore', subtitle: 'Content packs, and importing or exporting your own JSON files.' },
    },
    quarantine: { title: 'Needs fixing', subtitle: "Files that couldn't be read, and suggestions from card checks." },
    anchors: { scheduled: 'Scheduled date', actual: 'Actual review date' },
    themes: { system: 'System', light: 'Light', dark: 'Dark' },
    lockedSoon: (label: string) => `${label} is coming later`,
    soon: 'Coming later',
    due: (n: number) => `${n} due`,
    home: (label: string) => `Noema, back to ${label}`,
    mainNav: 'Main menu',
    mobileNav: 'Main menu (mobile)',
    needsFixing: 'Needs fixing',
    quickNotes: 'Quick notes',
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
    systemLangHint: 'The interface, definitions, translations and notes use this language (the interface is in Chinese or English for now; other languages show English). Filter learning languages on each page.',
    anchor: 'Next review counts from',
    anchorScheduled: 'When you review late, keep the original schedule.',
    anchorActual: 'Count from the day you actually reviewed.',
    theme: 'Appearance',
  },
})

/** 選單上列出但鎖住、不能點的分頁 */
const isLockedTab = (id: TabId) => id === 'roadmap' && !ROADMAP_ENABLED
const HOME_TAB: TabId = ROADMAP_ENABLED ? 'roadmap' : 'review'
type TabId = 'roadmap' | 'review' | 'reading' | 'practice' | 'words' | 'questions' | 'stats' | 'content'
/** 「待修正」不是選單上的分頁：有讀不進來的檔時，從提示列進去 */
type PageId = TabId | 'quarantine'

const THEME_ICONS: Record<Theme, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' }

export function App() {
  const [tab, setTab] = useState<PageId>(HOME_TAB)
  const [snapshot, setSnapshot] = useState<VaultSnapshot>()
  const [sync, setSync] = useState<{ pending: number; error?: string }>({ pending: 0 })
  const [writes] = useState(() => new ReviewWrites(
    state => setSnapshot(old => old && { ...old, progress: overlay(old.progress, [state]) }),
    (pending, error) => setSync({ pending, error }),
  ))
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
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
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
  const [today] = useState(() => toDateString(new Date()))
  const content = snapshot?.content
  const graph = useMemo(() => content && new ContentGraph(content), [content])
  // 同時學好幾個語言：語言篩選（複習、卡庫、內容共用）與只能選一個語言時的預設
  const available = useMemo(() => (content ? contentLangs(content) : []), [content])
  const settings: Settings = useMemo(
    () => ({ ...rawSettings, langs: activeLangs(rawSettings, available), lastLang: defaultLang(rawSettings, available) }),
    [rawSettings, available],
  )
  const queue = useMemo(
    () => (graph && snapshot ? buildQueue(graph, snapshot.progress, settings.langs, settings.systemLang, today) : undefined),
    [graph, snapshot, settings.langs, settings.systemLang, today],
  )
  const dueTotal = queue ? queue.dueExercises.length + queue.dueWords.length : 0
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
  }, [settings.theme])

  const reload = useCallback(async () => {
    try {
      // 讀取期間若已有評分落盤，舊快照可能缺那一筆。
      let revision = writes.revision
      let fresh = await api.loadVault()
      while (revision !== writes.revision) {
        revision = writes.revision
        fresh = await api.loadVault()
      }
      setSnapshot({ ...fresh, progress: overlay(fresh.progress, writes.pending()) })
      setError(undefined)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(String(err)))
    }
  }, [writes])

  useEffect(() => {
    let cancelled = false
    api.loadVault().then(
      (s) => !cancelled && setSnapshot(s),
      (err) => !cancelled && setError(err instanceof ApiError ? err : new ApiError(String(err))),
    )
    return () => {
      cancelled = true
    }
  }, [])

  const current = TABS.find((t) => t.id === tab) ?? m.quarantine
  /** 有右邊篩選欄的頁（卡庫自己有兩欄，語言篩選放在詞清單上面） */
  // 內容包打開成整頁時，只留內容包頁（它有自己的側欄）
  const [openPack, setOpenPack] = useState<string>()
  const hasRail = tab === 'review' || tab === 'reading' || tab === 'practice' || (tab === 'content' && !openPack)
  const quarantined = (snapshot?.quarantine.length ?? 0) + (snapshot?.reviews.reduce((n, r) => n + r.findings.length, 0) ?? 0)
  const openTab = useCallback((id: PageId) => {
    setTab(id)
    setOpenPack(undefined)
    setMoreOpen(false)
    window.scrollTo({ top: 0 })
  }, [])

  const renderNavButton = (t: (typeof TABS)[number], className: string, iconSize: number) => (
    <button
      key={t.id}
      className={`${className}${t.id === tab ? ' active' : ''}${isLockedTab(t.id) ? ' locked' : ''}`}
      aria-current={t.id === tab ? 'page' : undefined}
      disabled={isLockedTab(t.id)}
      title={isLockedTab(t.id) ? m.lockedSoon(t.label) : undefined}
      onClick={() => openTab(t.id)}
    >
      <span className="nav-icon">
        <Icon name={t.icon} size={iconSize} />
      </span>
      <span className="nav-label">{t.label}</span>
      {isLockedTab(t.id) && (
        <span className="nav-lock" aria-label={m.soon}>
          <Icon name="lock" size={12} />
        </span>
      )}
      {t.id === 'review' && dueTotal > 0 && (
        <span className="nav-badge" aria-label={m.due(dueTotal)}>
          {dueTotal > 99 ? '99+' : dueTotal}
        </span>
      )}
    </button>
  )

  const navItems = (className: string, iconSize: number) => TABS.map((t) => renderNavButton(t, className, iconSize))
  const mobilePrimary = TABS.filter((t) => MOBILE_PRIMARY_TABS.includes(t.id))
  const mobileMore = TABS.filter((t) => !MOBILE_PRIMARY_TABS.includes(t.id))
  const moreActive = moreOpen || mobileMore.some((t) => t.id === tab) || tab === 'quarantine'

  return (
    <UiLangProvider systemLang={settings.systemLang}>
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
            className={notesOpen ? 'side-item active' : 'side-item'}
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
            <p className="muted">{current.subtitle}</p>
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
            {snapshot && graph && tab === 'quarantine' && (
              <QuarantineView
                files={snapshot.quarantine}
                reviews={snapshot.reviews}
                graph={graph}
                settings={settings}
                onChange={reload}
              />
            )}
            {snapshot && tab === 'roadmap' && (
              <RoadmapView
                snapshot={snapshot}
                settings={settings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
                onOpenReview={() => openTab('review')}
              />
            )}
            {snapshot && graph && queue && tab === 'review' && (
              <ReviewView
                submitReview={writes.submit}
                railSlot={railSlot}
                updateSettings={updateSettings}
                graph={graph}
                queue={queue}
                progress={snapshot.progress}
                settings={settings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
                onOpenWords={() => openTab('words')}
              />
            )}
            {snapshot && graph && tab === 'reading' && (
              <ReadingView
                graph={graph}
                progress={snapshot.progress}
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
              />
            )}
            {snapshot && graph && tab === 'practice' && (
              <PracticeView
                graph={graph}
                progress={snapshot.progress}
                onOpenWord={() => openTab('words')}
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
              />
            )}
            {snapshot && graph && tab === 'words' && (
              <WordsView
                graph={graph}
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
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                actionsSlot={actionsSlot}
              />
            )}
            {snapshot && tab === 'stats' && <StatsView progress={snapshot.progress} today={today} />}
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
              {available.length > 1 && (
                <FilterPicker
                  label={m.language}
                  options={available.map((l) => ({ value: l, label: languageName(l) }))}
                  selected={settings.langs}
                  onChange={(langs) => updateSettings({ langs })}
                  onSelectAll={() => updateSettings({ langs: undefined })}
                />
              )}
              <div className="rail-slot" ref={setRailSlot} />
            </aside>
          )}
        </div>
      </main>
      <ToastHost />

      <nav className="tabbar" aria-label={m.mobileNav}>
        {mobilePrimary.map((t) => renderNavButton(t, 'tabbar-item', 20))}
        <button
          type="button"
          className={moreActive ? 'tabbar-item active' : 'tabbar-item'}
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span className="nav-icon">
            <Icon name="more" size={20} />
          </span>
          <span className="nav-label">{m.more}</span>
        </button>
      </nav>
      {moreOpen && (
        <div className="tabbar-more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="tabbar-more-menu" role="menu" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="tabbar-more-item"
              onClick={() => {
                setMoreOpen(false)
                setNotesOpen(true)
              }}
            >
              <Icon name="note" size={18} />
              <span>{m.quickNotes}</span>
            </button>
            {mobileMore.map((t) => renderNavButton(t, 'tabbar-more-item', 18))}
            {quarantined > 0 && (
              <button type="button" className="tabbar-more-item" onClick={() => openTab('quarantine')}>
                <Icon name="alert" size={18} />
                <span>{m.needsFixing}</span>
                <span className="nav-badge warn">{quarantined}</span>
              </button>
            )}
          </div>
        </div>
      )}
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
    </UiLangProvider>
  )
}

type UpdateSettings = ReturnType<typeof useSettings>[1]

/** 側欄底部的設定：與「說明手冊」對齊的圖示＋文字按鈕，點開為置中彈出視窗（語言、排程基準日、外觀）。 */
function SettingsMenu({
  settings,
  updateSettings,
  vaultPath,
}: {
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
        className={open ? 'side-item active' : 'side-item'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="nav-icon">
          <Icon name="settings" size={18} />
        </span>
        <span className="nav-label">{m.settings}</span>
      </button>
      {open && (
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
              {vaultPath && (
                <p className="vault-path" title={vaultPath}>
                  Vault · {vaultPath}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
