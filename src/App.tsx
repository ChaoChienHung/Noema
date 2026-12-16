import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { vaultErrorHints } from './vaultHints.ts'
import { ContentGraph } from '../shared/graph.ts'
import { LANGUAGES, languageName } from '../shared/languages.ts'
import { REVIEW_ANCHORS, toDateString, type ReviewAnchor } from '../shared/srs.ts'
import { api, ApiError, type VaultSnapshot } from './api.ts'
import { THEMES, useSettings, type Settings, type Theme } from './settings.ts'
import { activeLangs, contentLangs, defaultLang } from './langs.ts'
import { FilterPicker } from './components/FilterPicker.tsx'
import { buildQueue } from './reviewQueue.ts'
import { WordsView } from './modules/WordsView.tsx'
import { ReviewView } from './modules/ReviewView.tsx'
import { ReadingView } from './modules/ReadingView.tsx'
import { PracticeView } from './modules/PracticeView.tsx'
import { ExchangeView } from './modules/ExchangeView.tsx'
import { PacksView } from './modules/PacksView.tsx'
import { CardsView } from './modules/CardsView.tsx'
import { RoadmapView } from './modules/RoadmapView.tsx'
import { QuestionsView } from './modules/QuestionsView.tsx'
import { QuarantineView } from './modules/QuarantineView.tsx'
import { StatsView } from './modules/StatsView.tsx'
import { Icon, type IconName } from './components/Icon.tsx'
import { IssueList } from './components/IssueList.tsx'
import { Select } from './components/Select.tsx'
import { useDismiss } from './components/useDismiss.ts'

/**
 * 學習路線（故事）先鎖住：目前專心做單字卡。選單上照樣列出，但顯示鎖頭、不能點（作者決定）。
 * 程式與資料都保留；打開時把這裡改成 true，並把預設分頁改回 'roadmap'。
 */
const ROADMAP_ENABLED = false

const ALL_TABS: { id: TabId; label: string; icon: IconName; title: string; subtitle: string }[] = [
  { id: 'roadmap', label: '學習路線', icon: 'route', title: '學習路線', subtitle: '跟著故事一集一集往下讀：先讀劇本，再學這一集的文法，最後換你上場。' },
  { id: 'review', label: '複習', icon: 'cards', title: '複習', subtitle: '學習中的卡依記憶排程（SM-2）回來，一題一題再練一次。' },
  { id: 'reading', label: '閱讀', icon: 'book', title: '閱讀測驗', subtitle: '以文章題組為單位作答與記分，不進 SM-2 排程。' },
  { id: 'practice', label: '實戰', icon: 'chat', title: '實戰練習', subtitle: '對話與翻譯練習，由 LLM（API 或複製 Prompt 再貼回）批改並留下紀錄。' },
  { id: 'words', label: '卡庫', icon: 'graph', title: '卡庫', subtitle: '你的單字卡：一個意思就是一張卡，從已鎖定、就緒到學習中、已熟練，有同義、反義、翻譯與局部圖。' },
  { id: 'stats', label: '統計', icon: 'stats', title: '學習統計', subtitle: '看看你的複習節奏與學習進展。' },
  { id: 'content', label: '內容', icon: 'package', title: '內容', subtitle: '內容包、題目、字母與題目卡，以及匯入、匯出你自己的 JSON 檔。' },
]
const TABS = ALL_TABS
/** 選單上列出但鎖住、不能點的分頁 */
const isLockedTab = (id: TabId) => id === 'roadmap' && !ROADMAP_ENABLED
const HOME_TAB: TabId = ROADMAP_ENABLED ? 'roadmap' : 'review'
type TabId = 'roadmap' | 'review' | 'reading' | 'practice' | 'words' | 'stats' | 'content'
/** 「待修正」不是選單上的分頁：有讀不進來的檔時，從提示列進去 */
type PageId = TabId | 'quarantine'

const QUARANTINE_PAGE = { title: '待修正', subtitle: '讀不進來的檔，以及檢查卡片後的建議。' }

const ANCHOR_LABELS: Record<ReviewAnchor, string> = { scheduled: '原訂排程日', actual: '實際複習日' }

const THEME_META: Record<Theme, { label: string; icon: IconName }> = {
  system: { label: '系統', icon: 'monitor' },
  light: { label: '淺色', icon: 'sun' },
  dark: { label: '深色', icon: 'moon' },
}

export function App() {
  const [tab, setTab] = useState<PageId>(HOME_TAB)
  const [snapshot, setSnapshot] = useState<VaultSnapshot>()
  const [error, setError] = useState<ApiError>()
  const [rawSettings, updateSettings] = useSettings()
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null)
  // 右邊的篩選欄：語言＋這一頁自己的篩選（頁面用 portal 放進 railSlot）
  const [railSlot, setRailSlot] = useState<HTMLDivElement | null>(null)
  const [today] = useState(() => toDateString(new Date()))
  const graph = useMemo(() => (snapshot ? new ContentGraph(snapshot.content) : undefined), [snapshot])
  // 同時學好幾個語言：語言篩選（複習、卡庫、內容共用）與只能選一個語言時的預設
  const available = useMemo(() => (snapshot ? contentLangs(snapshot.content) : []), [snapshot])
  const settings: Settings = useMemo(
    () => ({ ...rawSettings, langs: activeLangs(rawSettings, available), lastLang: defaultLang(rawSettings, available) }),
    [rawSettings, available],
  )
  const queue = useMemo(
    () => (graph && snapshot ? buildQueue(graph, snapshot.progress, settings.langs, settings.systemLang, today) : undefined),
    [graph, snapshot, settings.langs, settings.systemLang, today],
  )
  const dueTotal = queue ? queue.dueExercises.length + queue.dueWords.length : 0

  useEffect(() => {
    if (settings.theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', settings.theme)
  }, [settings.theme])

  const reload = useCallback(async () => {
    try {
      setSnapshot(await api.loadVault())
      setError(undefined)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(String(err)))
    }
  }, [])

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

  const current = TABS.find((t) => t.id === tab) ?? QUARANTINE_PAGE
  /** 有右邊篩選欄的頁（卡庫自己有兩欄，語言篩選放在詞清單上面） */
  const hasRail = tab === 'review' || tab === 'reading' || tab === 'practice' || tab === 'content'
  const quarantined = (snapshot?.quarantine.length ?? 0) + (snapshot?.reviews.reduce((n, r) => n + r.findings.length, 0) ?? 0)
  const openTab = useCallback((id: PageId) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }, [])

  const navItems = (className: string, iconSize: number) =>
    TABS.map((t) => (
      <button
        key={t.id}
        className={`${className}${t.id === tab ? ' active' : ''}${isLockedTab(t.id) ? ' locked' : ''}`}
        aria-current={t.id === tab ? 'page' : undefined}
        disabled={isLockedTab(t.id)}
        title={isLockedTab(t.id) ? `${t.label}之後開放` : undefined}
        onClick={() => openTab(t.id)}
      >
        <span className="nav-icon">
          <Icon name={t.icon} size={iconSize} />
        </span>
        <span className="nav-label">{t.label}</span>
        {isLockedTab(t.id) && (
          <span className="nav-lock" aria-label="之後開放">
            <Icon name="lock" size={12} />
          </span>
        )}
        {t.id === 'review' && dueTotal > 0 && (
          <span className="nav-badge" aria-label={`${dueTotal} 個到期`}>
            {dueTotal > 99 ? '99+' : dueTotal}
          </span>
        )}
      </button>
    ))

  return (
    <div className="app">
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => openTab(HOME_TAB)}
          aria-label={`Noema，回到${TABS.find((t) => t.id === HOME_TAB)!.label}`}
        >
          <span className="brand-dot" aria-hidden="true" />
          Noema
        </button>
        <nav className="side-nav" aria-label="主選單">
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
              <span className="nav-label">待修正</span>
              <span className="nav-badge warn">{quarantined}</span>
            </button>
          )}
        </nav>
        <SettingsMenu settings={settings} updateSettings={updateSettings} vaultPath={snapshot?.vaultPath} />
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

        {error && (
          <section className="panel error">
            <p>{error.message}</p>
            {vaultErrorHints(error.message, error.issues).map((h) => (
              <div key={h.cause} className="vault-hint">
                <p>
                  <strong>可能原因：</strong>
                  {h.cause}
                </p>
                <p>
                  <strong>怎麼修：</strong>
                  {h.fix}
                </p>
              </div>
            ))}
            <IssueList issues={error.issues} />
            <button onClick={() => void reload()}>重新載入</button>
          </section>
        )}
        {!snapshot && !error && <p className="muted">載入中…</p>}
        {quarantined > 0 && tab !== 'quarantine' && (
          <button className="quarantine-banner" onClick={() => openTab('quarantine')}>
            <span>
              {snapshot!.quarantine.length > 0 ? (
                <>
                  有 <strong>{snapshot!.quarantine.length}</strong> 個檔讀不進來，其他內容照常使用。
                </>
              ) : (
                <>
                  卡片檢查有 <strong>{quarantined}</strong> 個建議等你看。
                </>
              )}
            </span>
            <span className="quarantine-banner-go">前往修正</span>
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
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                updateSettings={updateSettings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
              />
            )}
            {snapshot && tab === 'practice' && (
              <PracticeView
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
            {snapshot && tab === 'stats' && <StatsView progress={snapshot.progress} today={today} />}
            {snapshot && graph && tab === 'content' && (
              <div className="content-page">
                <PacksView snapshot={snapshot} settings={settings} onChange={reload} />
                <section className="pack-section">
                  <div className="section-head">
                    <h2>題目</h2>
                    <p className="muted small">自己出題，或讓 AI 出題（LLM API 或複製 Prompt 再貼回）。</p>
                  </div>
                  <QuestionsView graph={graph} settings={settings} updateSettings={updateSettings} onChange={reload} />
                </section>
                <section className="pack-section">
                  <div className="section-head">
                    <h2>字母與題目卡</h2>
                    <p className="muted small">複習狀態；標成已熟練就不再出現在複習裡。單字卡在「卡庫」。</p>
                  </div>
                  <CardsView graph={graph} progress={snapshot.progress} settings={settings} onChange={reload} />
                </section>
                <section className="pack-section">
                  <div className="section-head">
                    <h2>匯入 / 匯出</h2>
                    <p className="muted small">內容與進度都是你自己的 JSON 檔。</p>
                  </div>
                  <ExchangeView snapshot={snapshot} onChange={reload} />
                </section>
              </div>
            )}
          </div>
          {hasRail && snapshot && (
            <aside className="filter-rail" aria-label="篩選">
              {available.length > 1 && (
                <FilterPicker
                  label="語言"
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

      <nav className="tabbar" aria-label="主選單（行動版）">
        {navItems('tabbar-item', 20)}
      </nav>
    </div>
  )
}

type UpdateSettings = ReturnType<typeof useSettings>[1]

/** 側欄底部的設定：按鈕顯示目前的學習語言，展開後選語言與外觀。 */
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
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(ref, open, close)
  const languageOptions = LANGUAGES.map((l) => ({ value: l.code, label: l.name }))

  return (
    <div className="settings-menu" ref={ref}>
      <button
        className={open ? 'settings-trigger open' : 'settings-trigger'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="settings-lang">{languageName(settings.systemLang)}</span>
        <Icon name="settings" size={18} />
        <span className="visually-hidden">設定</span>
      </button>
      {open && (
        <div className="settings-panel" role="dialog" aria-label="設定">
          <div className="field">
            <span className="field-label" id="system-lang-label">
              系統語言
            </span>
            <Select
              value={settings.systemLang}
              options={languageOptions}
              labelId="system-lang-label"
              onChange={(v) => updateSettings({ systemLang: v })}
            />
            <span className="field-hint">
              定義、翻譯與說明使用此語言；學習語言可在各頁篩選。
            </span>
          </div>
          <div className="field">
            <span className="field-label">下次複習的基準日</span>
            <div className="pills anchor-pills" role="radiogroup" aria-label="下次複習的基準日">
              {REVIEW_ANCHORS.map((a) => (
                <button
                  key={a}
                  role="radio"
                  aria-checked={settings.reviewAnchor === a}
                  className={settings.reviewAnchor === a ? 'pill active' : 'pill'}
                  onClick={() => updateSettings({ reviewAnchor: a })}
                >
                  {ANCHOR_LABELS[a]}
                </button>
              ))}
            </div>
            <span className="field-hint">
              {settings.reviewAnchor === 'scheduled' ? '逾期複習時，維持原本的排程節奏。' : '從實際複習的日期開始計算。'}
            </span>
          </div>
          <div className="field">
            <span className="field-label">外觀</span>
            <div className="pills" role="radiogroup" aria-label="外觀">
              {THEMES.map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={settings.theme === t}
                  className={settings.theme === t ? 'pill active' : 'pill'}
                  onClick={() => updateSettings({ theme: t })}
                >
                  <Icon name={THEME_META[t].icon} size={15} />
                  {THEME_META[t].label}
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
      )}
    </div>
  )
}
