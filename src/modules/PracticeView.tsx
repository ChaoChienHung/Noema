import { useEffect, useMemo, useState } from 'react'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { languageName } from '../../shared/languages.ts'
import type { PracticeSession } from '../../shared/model.ts'
import { buildPracticeReviewPrompt } from '../../shared/practiceBridge.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import type { UpdateSettings, Settings } from '../settings.ts'
import { LangPicker } from '../components/LangPicker.tsx'

interface Props {
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
}

type StudioMode = 'dialogue' | 'translation'
type HistoryFilter = 'all' | StudioMode

const MODE_LABELS: Record<StudioMode, string> = {
  dialogue: '對話練習',
  translation: '翻譯練習',
}

const SOURCE_LABELS: Record<PracticeSession['reviewSource'], string> = {
  api: 'LLM API 審核',
  bridge: 'Prompt Bridge',
  static: '離線題組',
  manual: '手動紀錄',
}

/**
 * 實戰練習模式（LLM 輔助審核）：對話與翻譯練習。
 * 不進 SM-2 排程，記錄在 progress/practice-sessions.json 作為輸出與批改歷程。
 */
export function PracticeView({ practiceSessions, settings, updateSettings, onChange }: Props) {
  const { systemLang } = settings
  // 練習的語言（只能一個，預設上次選的）；紀錄依語言篩選列出
  const learnLang = settings.lastLang
  const [mode, setMode] = useState<StudioMode>('dialogue')
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all')
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [input, setInput] = useState('')
  const [feedback, setFeedback] = useState('')
  const [reviewSource, setReviewSource] = useState<'bridge' | 'api' | 'manual'>('manual')
  const [aiStatus, setAiStatus] = useState<{ available: boolean; model?: string }>({ available: false })
  const [copied, setCopied] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    let cancelled = false
    api.aiStatus().then(
      (s) => !cancelled && setAiStatus(s),
      () => !cancelled && setAiStatus({ available: false }),
    )
    return () => {
      cancelled = true
    }
  }, [])

  const sessions = useMemo(
    () =>
      practiceSessions.filter(
        (s) => settings.langs.includes(s.lang) && (s.mode === 'dialogue' || s.mode === 'translation') && (historyFilter === 'all' || s.mode === historyFilter),
      ),
    [practiceSessions, settings.langs, historyFilter],
  )

  async function copyPrompt(): Promise<boolean> {
    if (!title.trim() || !input.trim()) {
      setError('請先填寫練習主題與你的作答／對話內容。')
      return false
    }
    const text = buildPracticeReviewPrompt({
      mode,
      learnLang,
      systemLang,
      title: title.trim(),
      prompt: prompt.trim() || undefined,
      input: input.trim(),
    })
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      setError('無法存取剪貼簿，請稍後再試或改用 LLM API 審核。')
      return false
    }
    setReviewSource('bridge')
    setCopied(true)
    setError(undefined)
    setNotice('已複製審核 Prompt，貼到任意 LLM 後可把評語貼回下方儲存。')
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  async function runAiReview() {
    if (reviewBusy || !aiStatus.available) return
    if (!title.trim() || !input.trim()) {
      setError('請先填寫練習主題與你的作答／對話內容。')
      return
    }
    setReviewBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      const res = await api.aiPracticeReview({
        mode,
        learnLang,
        systemLang,
        title: title.trim(),
        prompt: prompt.trim() || undefined,
        input: input.trim(),
      })
      setFeedback(res.feedback)
      setReviewSource('api')
      setNotice(`已由 ${aiStatus.model ?? 'LLM'} 完成審核，確認後可儲存本次紀錄。`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setReviewBusy(false)
    }
  }

  async function saveSession(e: React.FormEvent) {
    e.preventDefault()
    if (saveBusy) return
    if (!title.trim() || !input.trim()) {
      setError('請填寫練習主題與作答／對話內容再儲存。')
      return
    }
    setSaveBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      await api.savePracticeSession({
        mode,
        lang: learnLang,
        systemLang,
        title: title.trim(),
        prompt: prompt.trim() || undefined,
        input: input.trim(),
        feedback: feedback.trim(),
        reviewSource,
      })
      setTitle('')
      setPrompt('')
      setInput('')
      setFeedback('')
      setReviewSource('manual')
      setNotice('已儲存練習紀錄。')
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaveBusy(false)
    }
  }

  async function removeSession(id: string) {
    setError(undefined)
    try {
      await api.deletePracticeSession(id)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  return (
    <section className="practice-studio">
      <form className="panel" onSubmit={(e) => void saveSession(e)}>
        <div className="row spread">
          <div>
            <h2>{languageName(learnLang)} 實戰練習</h2>
            <p className="muted small">對話與翻譯練習由 LLM 輔助審核並留存紀錄，不進 SM-2 倒數。</p>
            <LangPicker label="練習的語言" value={learnLang} onChange={(lastLang) => updateSettings({ lastLang })} />
          </div>
          <div className="segmented" role="tablist" aria-label="實戰類型">
            {(['dialogue', 'translation'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={mode === m ? 'active' : ''}
                onClick={() => setMode(m)}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span>練習主題</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={mode === 'dialogue' ? '例：在咖啡店點餐與詢問 Wi-Fi' : '例：新聞短句中翻英'}
          />
        </label>

        <label className="field">
          <span>{mode === 'dialogue' ? '情境設定或對手台詞（選填）' : '原文或題目要求（選填）'}</span>
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={mode === 'dialogue' ? '店員說：Hi, what can I get for you today?' : '貼上要翻譯的原文…'}
          />
        </label>

        <label className="field">
          <span>{mode === 'dialogue' ? '我的對話內容' : '我的譯文 / 造句'}</span>
          <textarea
            rows={4}
            lang={learnLang}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`用 ${languageName(learnLang)} 寫下你的練習內容…`}
          />
        </label>

        <div className="row wrap">
          <button type="button" onClick={() => void copyPrompt()}>
            {copied ? <Icon name="check" size={16} /> : <Icon name="sparkle" size={16} />}
            {copied ? '已複製審核 Prompt' : '複製審核 Prompt（Mode A）'}
          </button>
          <OpenLlmButtons onCopy={copyPrompt} />
          <button type="button" disabled={!aiStatus.available || reviewBusy} onClick={() => void runAiReview()}>
            {reviewBusy ? 'LLM 審核中…' : aiStatus.available ? `用 LLM API 審核（${aiStatus.model}）` : 'LLM API 未設定（請改用複製 Prompt）'}
          </button>
        </div>

        <label className="field">
          <span>LLM 審核評語／回饋（可由 API 自動填入或貼回外部 AI 回覆）</span>
          <textarea
            rows={4}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="貼上或檢視修正建議、自然表達與值得加入字卡的生詞…"
          />
        </label>

        {error && <p className="error-text">{error}</p>}
        {notice && <p className="muted small">{notice}</p>}

        <div className="row">
          <button className="primary" type="submit" disabled={saveBusy}>
            {saveBusy ? '儲存中…' : '儲存本次實戰紀錄'}
          </button>
        </div>
      </form>

      <div className="panel">
        <div className="row spread">
          <h3>實戰練習紀錄（{sessions.length}）</h3>
          <div className="segmented" role="tablist" aria-label="篩選紀錄">
            {(['all', 'dialogue', 'translation'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={historyFilter === f}
                className={historyFilter === f ? 'active' : ''}
                onClick={() => setHistoryFilter(f)}
              >
                {f === 'all' ? '全部' : MODE_LABELS[f]}
              </button>
            ))}
          </div>
        </div>

        {sessions.length === 0 ? (
          <p className="muted small">還沒有實戰紀錄。</p>
        ) : (
          <div className="session-cards">
            {sessions.map((s) => (
              <details key={s.id} className="session-item">
                <summary className="session-summary">
                  <div className="session-title">
                    <span className="pill">{MODE_LABELS[s.mode as StudioMode]}</span>
                    <strong>{s.title}</strong>
                  </div>
                  <div className="row">
                    <span className="muted small">{SOURCE_LABELS[s.reviewSource]}</span>
                    <span className="muted small tabular">{s.createdAt.slice(0, 10)}</span>
                    <button
                      type="button"
                      className="link danger"
                      onClick={(e) => {
                        e.preventDefault()
                        void removeSession(s.id)
                      }}
                    >
                      刪除
                    </button>
                  </div>
                </summary>
                <div className="session-detail">
                  {s.prompt && (
                    <div>
                      <p className="muted small">情境／原文</p>
                      <p>{s.prompt}</p>
                    </div>
                  )}
                  <div>
                    <p className="muted small">我的作答</p>
                    <p lang={s.lang}>{s.input}</p>
                  </div>
                  {s.feedback && (
                    <div>
                      <p className="muted small">LLM 審核評語</p>
                      <pre className="session-feedback">{s.feedback}</pre>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
