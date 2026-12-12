import { useCallback, useEffect, useMemo, useState } from 'react'
import { ContentGraph } from '../shared/graph.ts'
import { LANGUAGES } from '../shared/languages.ts'
import { api, ApiError, type VaultSnapshot } from './api.ts'
import { useSettings } from './settings.ts'
import { ConceptsView } from './modules/ConceptsView.tsx'
import { ReviewView } from './modules/ReviewView.tsx'
import { ExchangeView } from './modules/ExchangeView.tsx'
import { IssueList } from './components/IssueList.tsx'

const TABS = [
  { id: 'review', label: '複習' },
  { id: 'concepts', label: '概念' },
  { id: 'exchange', label: '匯入 / 匯出' },
] as const
type TabId = (typeof TABS)[number]['id']

export function App() {
  const [tab, setTab] = useState<TabId>('review')
  const [snapshot, setSnapshot] = useState<VaultSnapshot>()
  const [error, setError] = useState<ApiError>()
  const [settings, updateSettings] = useSettings()
  const graph = useMemo(() => (snapshot ? new ContentGraph(snapshot.content) : undefined), [snapshot])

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

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="brand">Noema</h1>
        <nav className="tabs" aria-label="主選單">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={t.id === tab ? 'tab active' : 'tab'}
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="lang-settings">
          <label>
            <span className="muted">系統語言</span>
            <select value={settings.systemLang} onChange={(e) => updateSettings({ systemLang: e.target.value })}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="muted">學習語言</span>
            <select value={settings.learnLang} onChange={(e) => updateSettings({ learnLang: e.target.value })}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <main className="app-main">
        {error && (
          <section className="panel error">
            <p>{error.message}</p>
            <IssueList issues={error.issues} />
            <button onClick={() => void reload()}>重新載入</button>
          </section>
        )}
        {!snapshot && !error && <p className="muted">載入中…</p>}
        {snapshot && graph && tab === 'review' && (
          <ReviewView graph={graph} progress={snapshot.progress} settings={settings} onChange={reload} />
        )}
        {graph && tab === 'concepts' && <ConceptsView graph={graph} settings={settings} />}
        {snapshot && tab === 'exchange' && <ExchangeView snapshot={snapshot} onChange={reload} />}
      </main>

      {snapshot && <footer className="app-footer muted">Vault：{snapshot.vaultPath}</footer>}
    </div>
  )
}
