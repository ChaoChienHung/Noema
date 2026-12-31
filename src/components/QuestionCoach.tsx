import { useEffect, useRef, useState } from 'react'
import { toExchangeFile, type ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { SENTENCE_BUILDING_TAG } from '../../shared/exercise.ts'
import { emptyContent, QUESTION_TYPES, type Passage, type Question } from '../../shared/model.ts'
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../shared/questionBridge.ts'
import {
  buildExplainPrompt,
  buildSimilarPrompt,
  FOLLOWUP_LIMIT,
  parseExplainReply,
  parseSimilarReply,
  SIMILAR_LIMIT,
  similarTypes,
  type SimilarRequest,
} from '../../shared/questionCoach.ts'
import { api, ApiError } from '../api.ts'
import { BRIDGE } from '../bridgeMessages.ts'
import { copyText } from '../clipboard.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { MarkdownView } from './MarkdownView.tsx'
import { Modal } from './Modal.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { QuestionSetRunner, type QuestionSet } from './QuestionSetRunner.tsx'

const M = defineMessages({
  'zh-Hant': {
    explain: 'AI 解析',
    similar: '延伸練習',
    explainTitle: 'AI 解析這一題',
    similarTitle: '同考點延伸練習',
    similarSubtitle: '先作答，答完再勾選要存哪些進題庫。',
    followup: '想問的（選填）',
    followupHint: '例：為什麼不能用 lend？',
    useApi: '用 LLM API 解析',
    useApiSimilar: '用 LLM API 出題',
    working: '正在請 LLM 回答…',
    withModel: (model?: string) => (model ? `使用 ${model}` : ''),
    showExplain: '顯示解析',
    count: '題目數量上限',
    types: '題型',
    typesFixed: '句子重組固定出同一種題型。',
    begin: '開始作答',
    runTitle: '延伸練習',
    generated: (n: number) => `出了 ${n} 題，開始作答吧。`,
  },
  en: {
    explain: 'AI explanation',
    similar: 'Follow-up practice',
    explainTitle: 'AI explanation',
    similarTitle: 'Follow-up practice on this point',
    similarSubtitle: 'Answer them first, then tick which ones to save to your bank.',
    followup: 'Your question (optional)',
    followupHint: "e.g. Why can't I use “lend”?",
    useApi: 'Explain with LLM API',
    useApiSimilar: 'Generate with LLM API',
    working: 'Asking the LLM…',
    withModel: (model?: string) => (model ? `Using ${model}` : ''),
    showExplain: 'Show explanation',
    count: 'Question limit',
    types: 'Question types',
    typesFixed: 'Sentence building always uses the same type.',
    begin: 'Start answering',
    runTitle: 'Follow-up practice',
    generated: (n: number) => `Got ${n} question${n === 1 ? '' : 's'}. Start answering.`,
  },
})

type AiStatus = { available: boolean; model?: string }

interface Props {
  graph: ContentGraph
  settings: Settings
  question: Question
  passage?: Passage
  /** 學習者的作答，寫成一行 */
  userAnswer: string
  correct: boolean
  /** 存了類似題之後重新載入內容 */
  onSaved: () => Promise<void>
}

/**
 * 作答後的兩個 AI 按鈕：解析這一題、延伸練習。
 * 三軌共用 shared/questionCoach.ts：LLM API（雲端或本機，沒設定時鎖住）或複製 Prompt 貼回（Prompt Bridge，零 Key）。
 */
export function QuestionCoach(props: Props) {
  const m = useMessages(M)
  const [open, setOpen] = useState<'explain' | 'similar'>()
  const [ai, setAi] = useState<AiStatus>()
  useEffect(() => {
    if (open && !ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [open, ai])
  return (
    <div className="coach-actions">
      <button type="button" className="small" onClick={() => setOpen('explain')}>
        <Icon name="sparkle" size={14} /> {m.explain}
      </button>
      <button type="button" className="small" onClick={() => setOpen('similar')}>
        <Icon name="plus" size={14} /> {m.similar}
      </button>
      <Modal open={open === 'explain'} onClose={() => setOpen(undefined)} title={m.explainTitle} className="coach-modal">
        <ExplainPanel {...props} ai={ai} />
      </Modal>
      <Modal open={open === 'similar'} onClose={() => setOpen(undefined)} title={m.similarTitle} subtitle={m.similarSubtitle} className="coach-modal wide">
        <SimilarPanel {...props} ai={ai} />
      </Modal>
    </div>
  )
}

/** Prompt Bridge 的兩個步驟：Prompt（再複製、開 Web App）與貼回的回答 */
function BridgeSteps({
  prompt,
  reply,
  onReply,
  onCopy,
  parseLabel,
  onParse,
}: {
  prompt: string
  reply: string
  onReply: (text: string) => void
  onCopy: () => Promise<boolean>
  parseLabel: string
  onParse: () => void
}) {
  const b = useMessages(BRIDGE)
  return (
    <div className="bridge">
      <div className="field">
        <span className="field-label">
          {b.step1}
          <button type="button" className="link small" onClick={() => void onCopy()}>
            {b.copyAgain}
          </button>
          <OpenLlmButtons onCopy={onCopy} />
        </span>
        <textarea readOnly rows={6} value={prompt} aria-label="Prompt" onFocus={(e) => e.currentTarget.select()} />
      </div>
      <label className="field">
        <span className="field-label">{b.step2}</span>
        <textarea rows={6} value={reply} aria-label={b.reply} onChange={(e) => onReply(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" className="primary" disabled={!reply.trim()} onClick={onParse}>
          {parseLabel}
        </button>
      </div>
    </div>
  )
}

function useBridgeState() {
  const b = useMessages(BRIDGE)
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const copy = async (text = prompt): Promise<boolean> => {
    if (!text) return false
    setPrompt(text)
    const ok = await copyText(text)
    report(ok ? b.copied : b.noClipboard)
    return ok
  }
  const fail = (err: unknown) => report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
  return { prompt, reply, setReply, busy, setBusy, message, issues, report, copy, fail }
}

function ExplainPanel({ graph, settings, question, passage, userAnswer, correct, ai }: Props & { ai?: AiStatus }) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const uiLang = useUiLang()
  const s = useBridgeState()
  const [followup, setFollowup] = useState('')
  const [explanation, setExplanation] = useState<string>()
  const resultRef = useRef<HTMLDivElement>(null)
  // 解析出來時捲到它（Prompt Bridge 的兩個步驟在上面，視窗通常要捲）
  useEffect(() => {
    if (explanation) resultRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [explanation])
  const request = { question, passage, userAnswer, correct, systemLang: settings.systemLang, followup: followup.trim() || undefined }

  async function withApi() {
    s.setBusy(true)
    s.report(m.working)
    try {
      const res = await api.aiExplain(request)
      setExplanation(res.explanation)
      s.report(undefined)
    } catch (err) {
      s.fail(err)
    } finally {
      s.setBusy(false)
    }
  }

  function parse() {
    const result = parseExplainReply(s.reply)
    if (!result.ok) {
      s.report(b.parseFailed, result.issues)
      return
    }
    setExplanation(result.text)
    s.report(undefined)
  }

  return (
    <div className="coach-panel">
      <label className="field">
        <span className="field-label">{m.followup}</span>
        <textarea rows={2} maxLength={FOLLOWUP_LIMIT} value={followup} placeholder={m.followupHint} onChange={(e) => setFollowup(e.target.value)} />
      </label>
      <CoachActions
        ai={ai}
        busy={s.busy}
        apiLabel={m.useApi}
        onApi={() => void withApi()}
        onCopy={() => void s.copy(buildExplainPrompt(graph, request, uiLang))}
      />
      {s.prompt && <BridgeSteps prompt={s.prompt} reply={s.reply} onReply={s.setReply} onCopy={() => s.copy()} parseLabel={m.showExplain} onParse={parse} />}
      {s.message && (
        <p className="message" role="status">
          {s.message}
        </p>
      )}
      <IssueList issues={s.issues} />
      {explanation && (
        <div ref={resultRef} className="panel coach-explanation">
          <MarkdownView content={explanation} />
        </div>
      )}
    </div>
  )
}

/** LLM API 按鈕（沒設定時鎖住並說明）與複製 Prompt */
function CoachActions({ ai, busy, apiLabel, onApi, onCopy, disabled }: { ai?: AiStatus; busy: boolean; apiLabel: string; onApi: () => void; onCopy: () => void; disabled?: boolean }) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  return (
    <div className="ai-actions">
      <button type="button" className="primary llm-direct" disabled={disabled || busy || !ai?.available} onClick={onApi} title={ai?.available ? m.withModel(ai.model) : undefined}>
        <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
        {busy ? m.working : apiLabel}
      </button>
      <button type="button" disabled={disabled} onClick={onCopy}>
        <Icon name="copy" size={15} /> {b.copyPrompt}
      </button>
      {ai && !ai.available && <p className="muted small llm-direct">{b.noApi}</p>}
    </div>
  )
}

function SimilarPanel({ graph, settings, question, passage, userAnswer, correct, ai, onSaved }: Props & { ai?: AiStatus }) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const uiLang = useUiLang()
  const s = useBridgeState()
  const [count, setCount] = useState(3)
  /** 句子重組固定出改寫題（詞塊），不能換題型 */
  const fixedTypes = question.tags.includes(SENTENCE_BUILDING_TAG)
  const [types, setTypes] = useState<QuestionType[]>(() => similarTypes({ question }))
  const [notes, setNotes] = useState('')
  const [run, setRun] = useState<{ set: QuestionSet; key: number }>()
  const request: SimilarRequest = { question, passage, userAnswer, correct, systemLang: settings.systemLang, count, types, notes: notes.trim() || undefined }
  const knownSenseIds = new Set(graph.content.senses.map((x) => x.id))

  const start = (questions: Question[]) => {
    setRun({ set: { questions }, key: Date.now() })
    s.report(m.generated(questions.length))
  }

  async function withApi() {
    s.setBusy(true)
    s.report(m.working)
    try {
      const res = await api.aiSimilar(request)
      start(res.file.questions)
    } catch (err) {
      s.fail(err)
    } finally {
      s.setBusy(false)
    }
  }

  function parse() {
    const result = parseSimilarReply(s.reply, request, knownSenseIds, graph)
    if (!result.ok) {
      s.report(b.parseFailed, result.issues)
      return
    }
    s.setReply('')
    start(result.questions)
  }

  if (run) {
    return (
      <QuestionSetRunner
        key={run.key}
        set={run.set}
        graph={graph}
        settings={settings}
        title={m.runTitle}
        ephemeral
        onBack={() => setRun(undefined)}
        onSaveSelected={async (set) => {
          await api.importContent(toExchangeFile({ ...emptyContent(), questions: set.questions }))
        }}
        onSaved={onSaved}
      />
    )
  }

  return (
    <div className="coach-panel">
      <div className="ai-options">
        <label className="field">
          <span className="field-label">{m.count}</span>
          <input type="number" min={1} max={SIMILAR_LIMIT} value={count} onChange={(e) => setCount(Math.max(1, Math.min(SIMILAR_LIMIT, Number(e.target.value) || 1)))} />
        </label>
        <label className="field wide">
          <span className="field-label">{b.notes}</span>
          <input value={notes} maxLength={FOLLOWUP_LIMIT} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <div className="field">
        <span className="field-label">{m.types}</span>
        {fixedTypes ? (
          <p className="muted small">{m.typesFixed}</p>
        ) : (
          <div className="pills">
            {QUESTION_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className={types.includes(t) ? 'pill active' : 'pill'}
                aria-pressed={types.includes(t)}
                onClick={() => setTypes((cur) => (cur.includes(t) ? (cur.length > 1 ? cur.filter((x) => x !== t) : cur) : [...cur, t]))}
              >
                {typeLabels[t]}
              </button>
            ))}
          </div>
        )}
      </div>
      <CoachActions
        ai={ai}
        busy={s.busy}
        apiLabel={m.useApiSimilar}
        onApi={() => void withApi()}
        onCopy={() => void s.copy(buildSimilarPrompt(graph, request, uiLang))}
      />
      {s.prompt && <BridgeSteps prompt={s.prompt} reply={s.reply} onReply={s.setReply} onCopy={() => s.copy()} parseLabel={m.begin} onParse={parse} />}
      {s.message && (
        <p className="message" role="status">
          {s.message}
        </p>
      )}
      <IssueList issues={s.issues} />
    </div>
  )
}
