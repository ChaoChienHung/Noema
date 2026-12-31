import { useEffect, useState } from 'react'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { buildSenseFillPrompt, parseSenseFillReply, type SenseFill, type SenseFillCurrent } from '../../shared/senseFillBridge.ts'
import { buildWordFillPrompt, parseWordFillReply, type WordFill, type WordFillRequest } from '../../shared/wordFillBridge.ts'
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
    wordIntro: '檢查拼寫、填詞根／詞源；定義和例句在每個意思自己的編輯裡填。填進表單後檢查、按儲存才會寫入。',
    wordNotesHint: '例：說明每個詞綴的意思',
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
    wordIntro: 'Checks the spelling and fills in the root / etymology. Definitions and examples are filled in from each meaning. Nothing is written until you check the form and save.',
    wordNotesHint: 'e.g. explain what each affix means',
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

interface FillProps<T> {
  /** 說明與「其他要求」的例子；沒給用單字卡的 */
  intro?: string
  notesHint?: string
  /** 貼回欄位的格式示意 */
  replySample: string
  buildPrompt: (notes: string) => string | undefined
  parse: (reply: string) => { ok: true; fill: T } | { ok: false; issues: ValidationIssue[] }
  callApi: (notes: string) => Promise<T>
  /** 解析好的內容；replace：也取代已經填的欄位 */
  onFill: (fill: T, replace: boolean) => void
  onClose: () => void
}

interface SenseProps {
  graph: ContentGraph
  senseId: string
  systemLang: string
  /** 表單目前的內容（有寫的給 LLM 當參考） */
  current: SenseFillCurrent
  onFill: (fill: SenseFill, replace: boolean) => void
  onClose: () => void
}

/** 編輯一個意思的「AI 填寫」：詞性、語體、讀音、定義、用法與例句。Prompt 與解析在 shared/senseFillBridge.ts。 */
export function AiFillPanel({ graph, senseId, systemLang, current, onFill, onClose }: SenseProps) {
  const uiLang = useUiLang()
  const request = (notes: string) => ({ senseId, systemLang, current, notes })
  return (
    <FillPanel
      replySample={'```json\n{"definition": "…", …}\n```'}
      buildPrompt={(notes) => buildSenseFillPrompt(graph, request(notes), uiLang)}
      parse={parseSenseFillReply}
      callApi={async (notes) => (await api.aiFill(request(notes))).fill}
      onFill={onFill}
      onClose={onClose}
    />
  )
}

/** 編輯詞條的「AI 填寫」：拼寫與詞根／詞源。Prompt 與解析在 shared/wordFillBridge.ts。 */
export function AiWordFillPanel({ graph, onFill, onClose, ...base }: { graph: ContentGraph; onFill: (fill: WordFill, replace: boolean) => void; onClose: () => void } & Omit<WordFillRequest, 'notes'>) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  return (
    <FillPanel
      intro={m.wordIntro}
      notesHint={m.wordNotesHint}
      replySample={'```json\n{"form": "…", "etymology": "…"}\n```'}
      buildPrompt={(notes) => buildWordFillPrompt(graph, { ...base, notes }, uiLang)}
      parse={parseWordFillReply}
      callApi={async (notes) => (await api.aiFillWord({ ...base, notes })).fill}
      onFill={onFill}
      onClose={onClose}
    />
  )
}

/**
 * 「AI 填寫」共用的面板：用 LLM API（雲端或本機）或 Prompt Bridge（複製 Prompt、貼回回答），
 * 解析後填進表單；檢查後按儲存才寫入。
 */
function FillPanel<T>({ intro, notesHint, replySample, buildPrompt, parse, callApi, onFill, onClose }: FillProps<T>) {
  const m = useMessages(M)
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

  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const apply = (fill: T) => {
    onFill(fill, replace)
    setPrompt(undefined)
    setReply('')
    report(m.filled)
  }

  async function fillWithApi() {
    setBusy(true)
    report(m.working)
    try {
      apply(await callApi(notes))
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parse(reply)
    if (!result.ok) return report(m.parseFailed, result.issues)
    apply(result.fill)
  }

  /** 一鍵：組 Prompt、複製、打開貼回的欄位 */
  async function copyPrompt(text = prompt ?? buildPrompt(notes)): Promise<boolean> {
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
      <p className="muted small">{intro ?? m.intro}</p>
      <label className="field">
        <span className="field-label">{m.notes}</span>
        <input value={notes} placeholder={notesHint ?? m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label className="mastered-toggle">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        {m.replace}
      </label>
      <div className="ai-actions">
        <button type="button" className="primary llm-direct" disabled={busy || !ai?.available} title={ai?.model} onClick={() => void fillWithApi()}>
          <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
          {busy ? m.busy : m.useApi}
        </button>
        <button type="button" onClick={() => void copyPrompt(buildPrompt(notes))}>
          <Icon name="copy" size={15} /> {m.copyPrompt}
        </button>
        {ai && !ai.available && <p className="muted small llm-direct">{m.noApi}</p>}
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
            <textarea rows={5} value={reply} aria-label={m.replyLabel} placeholder={replySample} onChange={(e) => setReply(e.target.value)} />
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
