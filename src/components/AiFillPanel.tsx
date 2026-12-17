import { useEffect, useState } from 'react'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { buildSenseFillPrompt, parseSenseFillReply, type SenseFill, type SenseFillCurrent } from '../../shared/senseFillBridge.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import { copyText } from '../clipboard.ts'

const M = defineMessages({
  'zh-Hant': {
    filled: '已填進表單，檢查後按「儲存」',
    working: '正在請 LLM 填寫…',
    parseFailed: '解析失敗，修正後再試一次（可以直接改下面的文字）',
    copied: '已複製 Prompt，貼到任何 LLM，再把回答貼到下面',
    noClipboard: '無法存取剪貼簿，請手動選取上面的文字複製',
    title: 'AI 填寫',
    close: '關閉 AI 填寫',
    intro: '填詞性、語體、讀音、定義、補充說明、詞根／詞源、例句與同義／反義／容易混淆（不同語言的卡另外建議翻譯）。已經寫的內容會給 LLM 參考；填進表單後檢查、按儲存才會寫入。',
    notes: '其他要求（選填）',
    notesHint: '例：例句偏商務、定義簡短一點',
    replace: '也取代已經填的欄位（不勾只填空的）',
    busy: '處理中…',
    useApi: '用 LLM API 填寫',
    copyPrompt: '複製 Prompt',
    noApi: 'LLM API 未設定，用「複製 Prompt」貼到任何 LLM。',
    step1: '1. 把 Prompt 貼到任何 LLM',
    copyAgain: '再複製一次',
    promptLabel: 'AI 填寫的 Prompt',
    step2: '2. 把 LLM 的回答整段貼回來',
    replyLabel: 'LLM 的回答',
    parse: '解析並填入',
  },
  en: {
    filled: 'Filled into the form. Check it, then click Save.',
    working: 'Asking the LLM…',
    parseFailed: "Couldn't parse it. Fix it and try again (you can edit the text below).",
    copied: 'Prompt copied. Paste it into any LLM, then paste the reply below.',
    noClipboard: "Can't access the clipboard. Select the text above and copy it yourself.",
    title: 'AI fill',
    close: 'Close AI fill',
    intro: "Fills part of speech, register, pronunciation, definition, usage note, examples, and synonyms/antonyms/easily confused words (plus suggested translations for cards in another language). What you've already written is given to the LLM as context; nothing is saved until you click Save.",
    notes: 'Other requests (optional)',
    notesHint: 'e.g. business-style examples, a shorter definition',
    replace: 'Also replace fields that are already filled (otherwise only empty ones)',
    busy: 'Working…',
    useApi: 'Fill with LLM API',
    copyPrompt: 'Copy prompt',
    noApi: 'No LLM API is set up. Use “Copy prompt” with any LLM.',
    step1: '1. Paste the prompt into any LLM',
    copyAgain: 'Copy again',
    promptLabel: 'AI fill prompt',
    step2: "2. Paste the LLM's whole reply here",
    replyLabel: "LLM's reply",
    parse: 'Parse and fill in',
  },
})

interface Props {
  graph: ContentGraph
  senseId: string
  systemLang: string
  /** 表單目前的內容（有寫的給 LLM 當參考） */
  current: SenseFillCurrent
  /** 解析好的內容；replace：也取代已經填的欄位 */
  onFill: (fill: SenseFill, replace: boolean) => void
  onClose: () => void
}

/**
 * 編輯單字卡裡的「AI 填寫」：用 LLM API（雲端或本機，/api/ai/fill）或 Prompt Bridge（複製 Prompt、貼回回答），
 * 解析後把詞性、語體、讀音、定義、用法與例句填進表單；檢查後按儲存才寫入。Prompt 與解析在 shared/senseFillBridge.ts。
 */
export function AiFillPanel({ graph, senseId, systemLang, current, onFill, onClose }: Props) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const [ai, setAi] = useState<{ available: boolean; model?: string }>()
  const [notes, setNotes] = useState('')
  const [replace, setReplace] = useState(false)
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])

  useEffect(() => {
    if (!ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [ai])

  const request = { senseId, systemLang, current, notes }
  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const apply = (fill: SenseFill) => {
    onFill(fill, replace)
    setPrompt(undefined)
    setReply('')
    report(m.filled)
  }

  async function fillWithApi() {
    setBusy(true)
    report(m.working)
    try {
      apply((await api.aiFill(request)).fill)
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parseSenseFillReply(reply)
    if (!result.ok) return report(m.parseFailed, result.issues)
    apply(result.fill)
  }

  /** 一鍵：組 Prompt、複製、打開貼回的欄位 */
  async function copyPrompt(text = prompt ?? buildSenseFillPrompt(graph, request, uiLang)): Promise<boolean> {
    if (!text) return false
    setPrompt(text)
    const ok = await copyText(text)
    report(ok ? m.copied : m.noClipboard)
    return ok
  }

  return (
    <div className="ai-fill">
      <div className="ai-fill-head">
        <strong>
          <Icon name="sparkle" size={15} /> {m.title}
        </strong>
        <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <p className="muted small">{m.intro}</p>
      <label className="field">
        <span className="field-label">{m.notes}</span>
        <input value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label className="mastered-toggle">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        {m.replace}
      </label>
      <div className="ai-actions">
        <button type="button" className="primary" disabled={busy || !ai?.available} title={ai?.model} onClick={() => void fillWithApi()}>
          <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
          {busy ? m.busy : m.useApi}
        </button>
        <button type="button" onClick={() => void copyPrompt(buildSenseFillPrompt(graph, request, uiLang))}>
          <Icon name="copy" size={15} /> {m.copyPrompt}
        </button>
        {ai && !ai.available && <p className="muted small">{m.noApi}</p>}
      </div>
      {prompt && (
        <div className="bridge">
          <div className="field">
            <span className="field-label">
              {m.step1}
              <button type="button" className="link small" onClick={() => void copyPrompt()}>
                {m.copyAgain}
              </button>
              <OpenLlmButtons onCopy={() => copyPrompt()} />
            </span>
            <textarea readOnly rows={5} value={prompt} aria-label={m.promptLabel} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="field">
            <span className="field-label">{m.step2}</span>
            <textarea rows={5} value={reply} aria-label={m.replyLabel} placeholder={'```json\n{"definition": "…", …}\n```'} onChange={(e) => setReply(e.target.value)} />
          </div>
          <button type="button" className="primary" disabled={!reply.trim()} onClick={parseReply}>
            {m.parse}
          </button>
        </div>
      )}
      {message && (
        <p className="muted small" role="status">
          {message}
        </p>
      )}
      <IssueList issues={issues} />
    </div>
  )
}
