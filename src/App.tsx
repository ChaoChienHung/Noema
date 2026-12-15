import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { vaultErrorHints } from './vaultHints.ts'
import { ContentGraph } from '../shared/graph.ts'
import { LANGUAGES, languageName } from '../shared/languages.ts'
import { toDateString } from '../shared/srs.ts'
import { api, ApiError, type VaultSnapshot } from './api.ts'
import { THEMES, useSettings, type Settings, type Theme } from './settings.ts'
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
import { Icon, type IconName } from './components/Icon.tsx'
import { IssueList } from './components/IssueList.tsx'
import { Select } from './components/Select.tsx'
import { useDismiss } from './components/useDismiss.ts'

const TABS: { id: TabId; label: string; icon: IconName; title: string; subtitle: string }[] = [
  { id: 'roadmap', label: '學習路線', icon: 'route', title: '學習路線', subtitle: '跟著故事一集一集往下讀：先讀劇本，再學這一集的文法，最後換你上場。' },
  { id: 'review', label: '複習', icon: 'cards', title: '複習', subtitle: '練過的內容依記憶排程回來，用不同題型再練一次。' },
  { id: 'cards', label: '字卡', icon: 'check', title: '字卡', subtitle: '所有字卡與複習狀態：標成已熟練就不再出現在複習裡。' },
  { id: 'words', label: '詞庫', icon: 'graph', title: '詞庫', subtitle: '每個詞依意思分組：同義、反義、翻譯，各有一張局部圖。' },
  { id: 'content', label: '內容', icon: 'package', title: '內容', subtitle: '加入 Noema 附帶的內容包、新增題目，或匯入、匯出你自己的 JSON 檔。' },
]
type TabId = 'roadmap' | 'review' | 'cards' | 'words' | 'content'
type StudyMode = 'sm2' | 'reading' | 'practice'

const STUDY_MODES: readonly { id: StudyMode; label: string }[] = [
  { id: 'sm2', label: 'SM-2 單題複習' },
  { id: 'reading', label: '閱讀測驗' },
  { id: 'practice', label: '實戰練習（LLM）' },
]

const THEME_META: Record<Theme, { label: string; icon: IconName }> = {
  system: { label: '系統', icon: 'monitor' },
  light: { label: '淺色', icon: 'sun' },
  dark: { label: '深色', icon: 'moon' },
}

export function App() {
  const [tab, setTab] = useState<TabId>('roadmap')
  const [studyMode, setStudyMode] = useState<StudyMode>('sm2')
  /** 要在詞庫打開的詞義；nonce 讓同一個詞義也能再點一次 */
  const [wordFocus, setWordFocus] = useState<{ senseId: string; nonce: number }>()
  const [snapshot, setSnapshot] = useState<VaultSnapshot>()
  const [error, setError] = useState<ApiError>()
  const [settings, updateSettings] = useSettings()
  const [today] = useState(() => toDateString(new Date()))
  const graph = useMemo(() => (snapshot ? new ContentGraph(snapshot.content) : undefined), [snapshot])
  const queue = useMemo(
    () => (graph && snapshot ? buildQueue(graph, snapshot.progress, settings.learnLang, settings.systemLang, today) : undefined),
    [graph, snapshot, settings.learnLang, settings.systemLang, today],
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

  const current = TABS.find((t) => t.id === tab)!
  const openTab = useCallback((id: TabId) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }, [])

  const navItems = (className: string, iconSize: number) =>
    TABS.map((t) => (
      <button
        key={t.id}
        className={t.id === tab ? `${className} active` : className}
        aria-current={t.id === tab ? 'page' : undefined}
        onClick={() => openTab(t.id)}
      >
        <span className="nav-icon">
          <Icon name={t.icon} size={iconSize} />
          {t.id === 'review' && dueTotal > 0 && <span className="nav-badge">{dueTotal}</span>}
        </span>
        <span className="nav-label">{t.label}</span>
      </button>
    ))

  return (
    <div className="app">
      <aside className="sidebar">
        <button className="brand" onClick={() => openTab('roadmap')} aria-label="Noema，回到學習路線">
          <span className="brand-dot" aria-hidden="true" />
          Noema
        </button>
        <nav className="side-nav" aria-label="主選單">
          {navItems('side-item', 18)}
        </nav>
        <SettingsMenu settings={settings} updateSettings={updateSettings} vaultPath={snapshot?.vaultPath} />
      </aside>

      <main className="main">
        <header className="page-head">
          <h1>{current.title}</h1>
          <p className="muted">{current.subtitle}</p>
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
          <div className="study-modes">
            <div className="segmented study-mode-tabs" role="tablist" aria-label="複習與練習模式">
              {STUDY_MODES.map((m) => (
                <button
                  key={m.id}
                  role="tab"
                  aria-selected={studyMode === m.id}
                  className={studyMode === m.id ? 'active' : ''}
                  onClick={() => setStudyMode(m.id)}
                >
                  {m.label}
                  {m.id === 'sm2' && dueTotal > 0 && <span className="count">{dueTotal}</span>}
                </button>
              ))}
            </div>
            {studyMode === 'sm2' && (
              <ReviewView
                graph={graph}
                queue={queue}
                progress={snapshot.progress}
                settings={settings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
                onOpenRoadmap={() => openTab('roadmap')}
              />
            )}
            {studyMode === 'reading' && (
              <ReadingView
                graph={graph}
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                onChange={reload}
                onOpenPacks={() => openTab('content')}
              />
            )}
            {studyMode === 'practice' && (
              <PracticeView
                practiceSessions={snapshot.practiceSessions}
                settings={settings}
                onChange={reload}
              />
            )}
          </div>
        )}
        {graph && tab === 'words' && (
          <WordsView graph={graph} settings={settings} focus={wordFocus} onOpenPacks={() => openTab('content')} onChange={reload} />
        )}
        {snapshot && graph && tab === 'cards' && (
          <CardsView
            graph={graph}
            progress={snapshot.progress}
            settings={settings}
            onChange={reload}
            onOpenWord={(senseId) => {
              setWordFocus({ senseId, nonce: Date.now() })
              openTab('words')
            }}
          />
        )}
        {snapshot && graph && tab === 'content' && (
          <div className="content-page">
            <PacksView snapshot={snapshot} settings={settings} onChange={reload} />
            <section className="pack-section">
              <div className="section-head">
                <h2>題目</h2>
                <p className="muted small">自己出題，或讓 AI 出題（LLM API 或複製 Prompt 再貼回）。</p>
              </div>
              <QuestionsView graph={graph} settings={settings} onChange={reload} />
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
        <span className="settings-lang">{languageName(settings.learnLang)}</span>
        <Icon name="settings" size={18} />
        <span className="visually-hidden">設定</span>
      </button>
      {open && (
        <div className="settings-panel" role="dialog" aria-label="設定">
          <div className="field">
            <span className="field-label" id="learn-lang-label">
              學習語言
            </span>
            <Select
              value={settings.learnLang}
              options={languageOptions}
              labelId="learn-lang-label"
              onChange={(v) => updateSettings({ learnLang: v })}
            />
          </div>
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
              {settings.systemLang === settings.learnLang ? '單語模式：不顯示翻譯' : '翻譯與說明用這個語言顯示'}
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
