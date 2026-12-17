import { useEffect, useState } from 'react'
import { buildHelpPrompt, USER_GUIDE_REL_PATH } from '../../shared/helpBridge.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { api, ApiError } from '../api.ts'
import { copyText } from '../clipboard.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import { Icon } from './Icon.tsx'
import { MarkdownView } from './MarkdownView.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'

const M = defineMessages({
  'zh-Hant': {
    title: '使用手冊與 AI 協助',
    close: '關閉',
    tabDoc: '說明文件',
    tabAi: 'AI 協助',
    loading: '載入使用手冊…',
    aiTitle: 'AI 規則協助',
    aiIntro: '會將整份使用手冊連同你的問題一起送出；支援 LLM API（雲端／本機），或免金鑰一鍵複製 Prompt 貼到外部 LLM。',
    quickQuestions: [
      '「鎖定」「封存」「複習中」有什麼差別？',
      '手動調整熟練度 Lv.0–Lv.6 會怎麼改到期日？',
      '中文形容詞翻譯為什麼不加「的」？',
    ],
    placeholder: '輸入你想問的操作或規則問題（⌘ / Ctrl + Enter 送出）…',
    askApi: '用 LLM API 詢問',
    asking: '思考中…',
    copyPrompt: '複製 Prompt',
    copyAgain: '再複製一次',
    noApi: 'LLM API 未設定，可用「複製 Prompt」貼到任意 LLM。',
    copied: '已複製完整手冊＋問題 Prompt，直接貼到任何 LLM 即可。',
    noClipboard: '無法存取剪貼簿，請手動選取下方 Prompt 複製。',
    promptTitle: '完整手冊＋問題 Prompt',
    answerTitle: 'AI 回答',
  },
  en: {
    title: 'User Guide & AI Help',
    close: 'Close',
    tabDoc: 'Guide',
    tabAi: 'AI Help',
    loading: 'Loading user guide…',
    aiTitle: 'AI Guide Assistant',
    aiIntro: 'Sends the full user guide with your question via Cloud / Local LLM API, or copies a zero-key prompt for any external LLM.',
    quickQuestions: [
      'What is the difference between Locked, Archived, and Reviewing?',
      'How do manual mastery levels Lv.0–Lv.6 set due dates?',
      'Why omit 「的」 in Chinese adjective translations?',
    ],
    placeholder: 'Ask anything about Noema rules or workflows (⌘ / Ctrl + Enter)…',
    askApi: 'Ask LLM API',
    asking: 'Thinking…',
    copyPrompt: 'Copy prompt',
    copyAgain: 'Copy again',
    noApi: 'No LLM API configured; use “Copy prompt” with any external LLM.',
    copied: 'Copied full guide + question prompt. Paste it into any LLM.',
    noClipboard: 'Clipboard unavailable; select and copy the prompt below.',
    promptTitle: 'Full guide + question prompt',
    answerTitle: 'AI Answer',
  },
})

interface Props {
  open: boolean
  onClose: () => void
}

/**
 * 介面內的使用手冊（docs/guide/user-guide.md）與三軌 Help AI 助手（參考 Mentorion 的 HelpModal）。
 * 桌面左右雙欄（左：即時讀取的手冊；右：AI 提問與 Prompt Bridge），手機以上方分頁切換。
 */
export function HelpModal({ open, onClose }: Props) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const [mobileTab, setMobileTab] = useState<'doc' | 'ai'>('doc')
  const [doc, setDoc] = useState<{ title: string; path: string; content: string }>()
  const [docError, setDocError] = useState<string>()
  const [ai, setAi] = useState<{ available: boolean; model?: string }>()
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<{ text: string; model: string }>()
  const [prompt, setPrompt] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [askError, setAskError] = useState<string>()

  useEffect(() => {
    if (!open) return
    let cancelled = false
    api.helpDoc().then(
      (d) => {
        if (!cancelled) {
          setDoc(d)
          setDocError(undefined)
        }
      },
      (err) => {
        if (!cancelled) setDocError(err instanceof Error ? err.message : String(err))
      },
    )
    api.aiStatus().then(
      (s) => {
        if (!cancelled) setAi(s)
      },
      () => {
        if (!cancelled) setAi({ available: false })
      },
    )
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null

  const trimmed = question.trim()

  async function askWithApi() {
    if (!trimmed || asking) return
    setAsking(true)
    setAskError(undefined)
    setStatus(undefined)
    try {
      const res = await api.helpAsk(trimmed)
      setAnswer({ text: res.answer, model: res.model })
      setPrompt(undefined)
    } catch (err) {
      setAskError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setAsking(false)
    }
  }

  async function copyHelpPrompt(text = doc ? buildHelpPrompt(doc.content, trimmed, uiLang) : undefined): Promise<boolean> {
    if (!text) return false
    setPrompt(text)
    setAnswer(undefined)
    setAskError(undefined)
    const ok = await copyText(text)
    setStatus(ok ? m.copied : m.noClipboard)
    return ok
  }

  return (
    <div className="modal-backdrop help-backdrop" onClick={onClose}>
      <div
        className="modal help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="help-head">
          <div className="help-head-title">
            <span className="help-head-icon">
              <Icon name="info" size={18} />
            </span>
            <div>
              <h2 id="help-modal-title">{m.title}</h2>
              <p className="muted small">{doc?.path ?? USER_GUIDE_REL_PATH}</p>
            </div>
          </div>
          <div className="help-head-actions">
            <div className="segmented small help-mobile-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={mobileTab === 'doc'} className={mobileTab === 'doc' ? 'active' : ''} onClick={() => setMobileTab('doc')}>
                {m.tabDoc}
              </button>
              <button type="button" role="tab" aria-selected={mobileTab === 'ai'} className={mobileTab === 'ai' ? 'active' : ''} onClick={() => setMobileTab('ai')}>
                {m.tabAi}
              </button>
            </div>
            <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="help-body">
          <section className={`help-doc${mobileTab === 'doc' ? ' active' : ''}`}>
            {docError ? (
              <p className="error-text">{docError}</p>
            ) : !doc ? (
              <p className="muted">{m.loading}</p>
            ) : (
              <MarkdownView content={doc.content} />
            )}
          </section>

          <aside className={`help-ai${mobileTab === 'ai' ? ' active' : ''}`}>
            <div className="help-ai-head">
              <strong>
                <Icon name="sparkle" size={15} /> {m.aiTitle}
              </strong>
              <p className="muted small">{m.aiIntro}</p>
            </div>

            <div className="help-quick">
              {m.quickQuestions.map((q) => (
                <button key={q} type="button" className="chip" onClick={() => setQuestion(q)}>
                  {q}
                </button>
              ))}
            </div>

            <textarea
              className="prose-input"
              rows={3}
              value={question}
              placeholder={m.placeholder}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  if (ai?.available) void askWithApi()
                  else if (trimmed && doc) void copyHelpPrompt()
                }
              }}
            />

            <div className="ai-actions">
              <button
                type="button"
                className="primary"
                disabled={!trimmed || asking || !ai?.available}
                title={ai?.model}
                onClick={() => void askWithApi()}
              >
                <Icon name={ai?.available ? 'sparkle' : 'lock'} size={15} />
                {asking ? m.asking : m.askApi}
              </button>
              <button type="button" disabled={!trimmed || !doc} onClick={() => void copyHelpPrompt()}>
                <Icon name="copy" size={15} /> {m.copyPrompt}
              </button>
            </div>
            {ai && !ai.available && <p className="muted small">{m.noApi}</p>}

            {status && (
              <p className="muted small" role="status">
                {status}
              </p>
            )}
            {askError && <p className="error-text small">{askError}</p>}

            {prompt && (
              <div className="help-prompt-box">
                <div className="field-label">
                  <span>{m.promptTitle}</span>
                  <button type="button" className="link small" onClick={() => void copyHelpPrompt(prompt)}>
                    {m.copyAgain}
                  </button>
                  <OpenLlmButtons onCopy={() => copyHelpPrompt(prompt)} />
                </div>
                <textarea readOnly rows={6} value={prompt} onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}

            {answer && (
              <div className="help-answer">
                <div className="help-answer-meta">
                  <span>{m.answerTitle}</span>
                  <span>{answer.model}</span>
                </div>
                <MarkdownView content={answer.text} className="markdown-view compact" />
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
