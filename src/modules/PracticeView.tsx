import { useEffect, useMemo, useState } from 'react'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { copyText } from '../clipboard.ts'
import { languageName } from '../../shared/languages.ts'
import type { PracticeSession } from '../../shared/model.ts'
import { buildPracticeReviewPrompt } from '../../shared/practiceBridge.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import type { UpdateSettings, Settings } from '../settings.ts'
import { LangPicker } from '../components/LangPicker.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    modes: { dialogue: '對話練習', translation: '翻譯練習' } as Record<StudioMode, string>,
    sources: { api: 'LLM API 審核', bridge: 'Prompt Bridge', static: '離線題組', manual: '手動紀錄' } as Record<PracticeSession['reviewSource'], string>,
    fillFirst: '請先填寫練習主題與你的作答／對話內容。',
    noClipboard: '無法存取剪貼簿，請稍後再試或改用 LLM API 審核。',
    copiedNotice: '已複製審核 Prompt，貼到任意 LLM 後可把評語貼回下方儲存。',
    reviewed: (model: string) => `已由 ${model} 完成審核，確認後可儲存本次紀錄。`,
    fillToSave: '請填寫練習主題與作答／對話內容再儲存。',
    saved: '已儲存練習紀錄。',
    title: (lang: string) => `${lang} 實戰練習`,
    intro: '對話與翻譯練習由 LLM 輔助審核並留存紀錄，不進複習排程。',
    lang: '練習的語言',
    kind: '實戰類型',
    topic: '練習主題',
    topicHintDialogue: '例：在咖啡店點餐與詢問 Wi-Fi',
    topicHintTranslation: '例：新聞短句中翻英',
    setupDialogue: '情境設定或對手台詞（選填）',
    setupTranslation: '原文或題目要求（選填）',
    setupHintDialogue: '店員說：Hi, what can I get for you today?',
    setupHintTranslation: '貼上要翻譯的原文…',
    inputDialogue: '我的對話內容',
    inputTranslation: '我的譯文 / 造句',
    inputHint: (lang: string) => `用 ${lang} 寫下你的練習內容…`,
    copied: '已複製審核 Prompt',
    copy: '複製審核 Prompt（Mode A）',
    reviewing: 'LLM 審核中…',
    useApi: (model?: string) => `用 LLM API 審核（${model}）`,
    noApi: 'LLM API 未設定（請改用複製 Prompt）',
    feedback: 'LLM 審核評語／回饋（可由 API 自動填入或貼回外部 AI 回覆）',
    feedbackHint: '貼上或檢視修正建議、自然表達與值得加入字卡的生詞…',
    saving: '儲存中…',
    save: '儲存本次實戰紀錄',
    history: (n: number) => `實戰練習紀錄（${n}）`,
    filter: '篩選紀錄',
    all: '全部',
    none: '還沒有實戰紀錄。',
    delete: '刪除',
    setup: '情境／原文',
    answer: '我的作答',
    review: 'LLM 審核評語',
  },
  en: {
    modes: { dialogue: 'Conversation', translation: 'Translation' } as Record<StudioMode, string>,
    sources: { api: 'LLM API review', bridge: 'Prompt Bridge', static: 'Offline set', manual: 'Manual entry' } as Record<PracticeSession['reviewSource'], string>,
    fillFirst: 'Fill in the topic and your answer or conversation first.',
    noClipboard: "Can't access the clipboard. Try again later or use the LLM API review.",
    copiedNotice: 'Review prompt copied. Paste it into any LLM, then paste the feedback below to save it.',
    reviewed: (model: string) => `Reviewed by ${model}. Check it, then save this session.`,
    fillToSave: 'Fill in the topic and your answer or conversation before saving.',
    saved: 'Practice session saved.',
    title: (lang: string) => `${lang} practice`,
    intro: "Conversation and translation practice is reviewed with an LLM and kept as a record; it doesn't go into the review schedule.",
    lang: 'Practice language',
    kind: 'Practice type',
    topic: 'Topic',
    topicHintDialogue: 'e.g. Ordering at a café and asking for the Wi-Fi',
    topicHintTranslation: 'e.g. Translating short news sentences',
    setupDialogue: 'Situation or the other speaker’s lines (optional)',
    setupTranslation: 'Source text or task (optional)',
    setupHintDialogue: 'Barista: Hi, what can I get for you today?',
    setupHintTranslation: 'Paste the text to translate…',
    inputDialogue: 'My side of the conversation',
    inputTranslation: 'My translation / sentences',
    inputHint: (lang: string) => `Write your practice in ${lang}…`,
    copied: 'Review prompt copied',
    copy: 'Copy review prompt (Mode A)',
    reviewing: 'LLM reviewing…',
    useApi: (model?: string) => `Review with LLM API (${model})`,
    noApi: 'No LLM API set up (copy the prompt instead)',
    feedback: 'LLM feedback (filled in by the API, or paste a reply from an outside AI)',
    feedbackHint: 'Paste or read corrections, more natural phrasing and words worth adding as cards…',
    saving: 'Saving…',
    save: 'Save this session',
    history: (n: number) => `Practice history (${n})`,
    filter: 'Filter history',
    all: 'All',
    none: 'No practice sessions yet.',
    delete: 'Delete',
    setup: 'Situation / source',
    answer: 'My answer',
    review: 'LLM feedback',
  },
})

interface Props {
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
}

type StudioMode = 'dialogue' | 'translation'
type HistoryFilter = 'all' | StudioMode


/**
 * 實戰練習模式（LLM 輔助審核）：對話與翻譯練習。
 * 不進複習排程，記錄在 progress/practice-sessions.json 作為輸出與批改歷程。
 */
export function PracticeView({ practiceSessions, settings, updateSettings, onChange }: Props) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const MODE_LABELS = m.modes
  const SOURCE_LABELS = m.sources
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
      setError(m.fillFirst)
      return false
    }
    const text = buildPracticeReviewPrompt({
      mode,
      learnLang,
      systemLang,
      title: title.trim(),
      prompt: prompt.trim() || undefined,
      input: input.trim(),
    }, uiLang)
    if (!(await copyText(text))) {
      setError(m.noClipboard)
      return false
    }
    setReviewSource('bridge')
    setCopied(true)
    setError(undefined)
    setNotice(m.copiedNotice)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  async function runAiReview() {
    if (reviewBusy || !aiStatus.available) return
    if (!title.trim() || !input.trim()) {
      setError(m.fillFirst)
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
      setNotice(m.reviewed(aiStatus.model ?? 'LLM'))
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
      setError(m.fillToSave)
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
      setNotice(m.saved)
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
            <h2>{m.title(languageName(learnLang))}</h2>
            <p className="muted small">{m.intro}</p>
            <LangPicker label={m.lang} value={learnLang} onChange={(lastLang) => updateSettings({ lastLang })} />
          </div>
          <div className="segmented" role="tablist" aria-label={m.kind}>
            {(['dialogue', 'translation'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={mode === k}
                className={mode === k ? 'active' : ''}
                onClick={() => setMode(k)}
              >
                {MODE_LABELS[k]}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span>{m.topic}</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={mode === 'dialogue' ? m.topicHintDialogue : m.topicHintTranslation}
          />
        </label>

        <label className="field">
          <span>{mode === 'dialogue' ? m.setupDialogue : m.setupTranslation}</span>
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={mode === 'dialogue' ? m.setupHintDialogue : m.setupHintTranslation}
          />
        </label>

        <label className="field">
          <span>{mode === 'dialogue' ? m.inputDialogue : m.inputTranslation}</span>
          <textarea
            rows={4}
            lang={learnLang}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={m.inputHint(languageName(learnLang))}
          />
        </label>

        <div className="row wrap">
          <button type="button" onClick={() => void copyPrompt()}>
            {copied ? <Icon name="check" size={16} /> : <Icon name="sparkle" size={16} />}
            {copied ? m.copied : m.copy}
          </button>
          <OpenLlmButtons onCopy={copyPrompt} />
          <button type="button" disabled={!aiStatus.available || reviewBusy} onClick={() => void runAiReview()}>
            {reviewBusy ? m.reviewing : aiStatus.available ? m.useApi(aiStatus.model) : m.noApi}
          </button>
        </div>

        <label className="field">
          <span>{m.feedback}</span>
          <textarea
            rows={4}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder={m.feedbackHint}
          />
        </label>

        {error && <p className="error-text">{error}</p>}
        {notice && <p className="muted small">{notice}</p>}

        <div className="row">
          <button className="primary" type="submit" disabled={saveBusy}>
            {saveBusy ? m.saving : m.save}
          </button>
        </div>
      </form>

      <div className="panel">
        <div className="row spread">
          <h3>{m.history(sessions.length)}</h3>
          <div className="segmented" role="tablist" aria-label={m.filter}>
            {(['all', 'dialogue', 'translation'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={historyFilter === f}
                className={historyFilter === f ? 'active' : ''}
                onClick={() => setHistoryFilter(f)}
              >
                {f === 'all' ? m.all : MODE_LABELS[f]}
              </button>
            ))}
          </div>
        </div>

        {sessions.length === 0 ? (
          <p className="muted small">{m.none}</p>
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
                      {m.delete}
                    </button>
                  </div>
                </summary>
                <div className="session-detail">
                  {s.prompt && (
                    <div>
                      <p className="muted small">{m.setup}</p>
                      <p>{s.prompt}</p>
                    </div>
                  )}
                  <div>
                    <p className="muted small">{m.answer}</p>
                    <p lang={s.lang}>{s.input}</p>
                  </div>
                  {s.feedback && (
                    <div>
                      <p className="muted small">{m.review}</p>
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
