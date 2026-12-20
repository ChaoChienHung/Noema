import { QUESTION_TEXT_LABELS, questionMissing, questionTextIn } from '../../shared/questionText.ts'
import { BRIDGE } from '../bridgeMessages.ts'
import { copyText } from '../clipboard.ts'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { BLANK_PATTERN, QUESTION_TYPES, type Question } from '../../shared/model.ts'
import {
  QUESTION_TYPE_LABELS,
  QUESTION_MATERIAL_LIMIT,
  buildQuestionPrompt,
  parseQuestionReply,
  questionsFile,
  type QuestionType,
} from '../../shared/questionBridge.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { IssueList } from '../components/IssueList.tsx'
import { Select } from '../components/Select.tsx'
import { WordSensePicker } from '../components/WordSensePicker.tsx'
import { senseGloss, senseTitle } from '../senseLabel.ts'
import { useImporter } from '../importer.ts'
import { questionHint } from '../../shared/exercise.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { LangPicker } from '../components/LangPicker.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    title: '新增題目',
    intro: '手動輸入或讓 AI 出題，都會先放進下面的待匯入清單，確認後一次匯入。',
    lang: '題目的語言',
    how: '出題方式',
    ai: 'AI 新增題目',
    manual: '手動輸入',
    pending: (n: number) => `待匯入（${n} 題）`,
    clearAll: '清空',
    remove: (n: number) => `移除第 ${n} 題`,
    import: (n: number) => `匯入 ${n} 題`,
    missingBadge: '缺資料',
    missing: (lang: string, fields: string[]) => `缺${lang}的${fields.join('、')}，補上之前不會出題`,
    hint: (text: string) => `提示：${text}`,
    answer: (text: string) => `答案：${text}`,
    explanation: (text: string) => `解析：${text}`,
    generated: (n: number) => `已產生 ${n} 題，加入待匯入清單`,
    parsed: (n: number) => `已解析 ${n} 題，加入待匯入清單`,
    noWords: (lang: string) => `${lang}還沒有任何詞，先到「卡庫」新增單字或加入內容包。`,
    types: '題型',
    count: '題目數量上限',
    material: '原始素材（選填）',
    materialHint: (n: number) => `貼上文章、對話、筆記…，題目只考素材裡有的內容（最多 ${n} 字）`,
    multipleAnswers: '允許多個答案（填空、改寫題列出所有自然的寫法）',
    notesHint: '例：偏向日常對話、難度 2',
    withModel: (model?: string) => `用 ${model} 產生`,
    generating: '產生中…',
    useApi: '用 LLM API 產生',
    noApi: (file: ReactNode, url: ReactNode, model: ReactNode, key: ReactNode) => (
      <>
        LLM API 未設定：在 {file} 設定 {url}、{model}（雲端再加 {key}）後重新啟動。沒有 API 時用「複製 Prompt」。
      </>
    ),
    api: (model?: string) => `LLM API：${model}`,
    promptLabel: '出題 Prompt',
    parse: '解析成題目',
    raw: 'LLM 的原始回答',
    selectFirst: '先在句子裡選取要挖空的文字',
    added: '已加入待匯入清單',
    textField: (transform: boolean, lang: string) => `${transform ? '作答說明' : '提示'}（${lang}，選填）`,
    blankClue: (lang: string) => `必要線索（${lang}，直接顯示）`,
    blankClueHint: '例：詞根 gerak，表示帶動人們採取行動',
    extraHint: (lang: string) => `額外提示（${lang}，選填）`,
    instructionHint: '例：改成否定句',
    hintHint: '例：考「名詞」、和 skills 的搭配；作答時按「提示」才顯示',
    promptField: (transform: boolean, lang: string) => `${transform ? '原句' : '題目'}（${lang}）`,
    blank: '把選取的文字挖空',
    prompt: '題目',
    blankHint: '例：Saya {{makan}} nasi.',
    multiToggle: '允許多個答案',
    alternatives: '其他可接受的答案（一行一個）',
    optionsMulti: '選項（勾選所有正確答案，可複選）',
    optionsOne: '選項（點圓圈標出正確答案）',
    isCorrect: (n: number) => `第 ${n} 個選項是正確答案`,
    option: (n: number) => `選項 ${n}`,
    removeOption: (n: number) => `刪除選項 ${n}`,
    addOption: '＋ 新增選項',
    answerField: '答案',
    explanationField: '解析（選填）',
    sense: '目標詞彙（選填）',
    senseLabel: '目標詞彙',
    unset: '不指定',
    addToBatch: '加入待匯入清單',
  },
  en: {
    title: 'Add questions',
    intro: 'Typed or AI-made questions go into the list below first; import them together once you have checked them.',
    lang: 'Question language',
    how: 'How to add',
    ai: 'Add with AI',
    manual: 'Type them in',
    pending: (n: number) => `To import (${n})`,
    clearAll: 'Clear all',
    remove: (n: number) => `Remove question ${n}`,
    import: (n: number) => `Import ${n} question${n === 1 ? '' : 's'}`,
    missingBadge: 'Missing',
    missing: (lang: string, fields: string[]) => `Missing ${lang} ${fields.join(', ')}; not used until filled in`,
    hint: (text: string) => `Hint: ${text}`,
    answer: (text: string) => `Answer: ${text}`,
    explanation: (text: string) => `Explanation: ${text}`,
    generated: (n: number) => `Generated ${n} question${n === 1 ? '' : 's'}, added to the import list`,
    parsed: (n: number) => `Parsed ${n} question${n === 1 ? '' : 's'}, added to the import list`,
    noWords: (lang: string) => `No ${lang} words yet. Add words in Library or add a content pack first.`,
    types: 'Question types',
    count: 'Question limit',
    material: 'Source material (optional)',
    materialHint: (n: number) => `Paste an article, dialogue or notes; questions only test what it contains (up to ${n} characters)`,
    multipleAnswers: 'Allow multiple answers (fill-in and rewrite list every natural form)',
    notesHint: 'e.g. everyday conversation, difficulty 2',
    withModel: (model?: string) => `Generate with ${model}`,
    generating: 'Generating…',
    useApi: 'Generate with LLM API',
    noApi: (file: ReactNode, url: ReactNode, model: ReactNode, key: ReactNode) => (
      <>
        No LLM API is set up: set {url} and {model} in {file} (plus {key} for cloud APIs) and restart. Without an API, use “Copy prompt”.
      </>
    ),
    api: (model?: string) => `LLM API: ${model}`,
    promptLabel: 'Question prompt',
    parse: 'Parse into questions',
    raw: "LLM's raw reply",
    selectFirst: 'Select the text to blank out first',
    added: 'Added to the import list',
    textField: (transform: boolean, lang: string) => `${transform ? 'Instructions' : 'Hint'} (${lang}, optional)`,
    blankClue: (lang: string) => `Required clue (${lang}, shown immediately)`,
    blankClueHint: 'e.g. root gerak; to mobilize people to act',
    extraHint: (lang: string) => `Extra hint (${lang}, optional)`,
    instructionHint: 'e.g. Make it negative',
    hintHint: 'e.g. tests the noun and its collocation with skills; shown only when “Hint” is pressed',
    promptField: (transform: boolean, lang: string) => `${transform ? 'Original sentence' : 'Question'} (${lang})`,
    blank: 'Blank out the selection',
    prompt: 'Question',
    blankHint: 'e.g. Saya {{makan}} nasi.',
    multiToggle: 'Allow multiple answers',
    alternatives: 'Other accepted answers (one per line)',
    optionsMulti: 'Options (tick every correct answer)',
    optionsOne: 'Options (click the circle of the correct answer)',
    isCorrect: (n: number) => `Option ${n} is correct`,
    option: (n: number) => `Option ${n}`,
    removeOption: (n: number) => `Remove option ${n}`,
    addOption: '+ Add option',
    answerField: 'Answer',
    explanationField: 'Explanation (optional)',
    sense: 'Target vocabulary (optional)',
    senseLabel: 'Target vocabulary',
    unset: 'Not set',
    addToBatch: 'Add to import list',
  },
})

interface Props {
  graph: ContentGraph
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  /** 反白文字出題時預帶的素材／要求 */
  initialNotes?: string
  /** 反白文字剛好對上卡庫詞義時預選的詞義 */
  initialSenseIds?: string[]
}

type Mode = 'manual' | 'ai'

/**
 * 出題：手動輸入，或讓 AI 出題（LLM API／Prompt Bridge 兩種）。
 * 三種來源都先進「待匯入」清單預覽，確認後一次送進 /api/import。
 */
export function QuestionsView({ graph, settings, updateSettings, onChange, initialNotes, initialSenseIds }: Props) {
  const m = useMessages(M)
  // 題目的語言（只能一個，預設上次選的）
  const lang = settings.lastLang
  const [mode, setMode] = useState<Mode>('ai')
  const [batch, setBatch] = useState<Question[]>([])
  const importer = useImporter(onChange, () => setBatch([]))
  const knownSenseIds = useMemo(() => new Set(graph.content.senses.map((s) => s.id)), [graph])

  const add = (questions: Question[]) => {
    setBatch((current) => [...current, ...questions])
    importer.setMessage(undefined)
  }

  return (
    <section className="panel question-studio">
      <div className="panel-head">
        <span className="panel-icon">
          <Icon name="sparkle" />
        </span>
        <div>
          <h2>{m.title}</h2>
          <p className="muted small">
            {m.intro}
          </p>
        </div>
      </div>
      <LangPicker label={m.lang} value={lang} onChange={(lastLang) => updateSettings({ lastLang })} />

      <div className="segmented" role="tablist" aria-label={m.how}>
        {(
          [
            ['ai', m.ai],
            ['manual', m.manual],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => setMode(id)}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'ai' ? (
        <AiComposer
          key={lang}
          lang={lang}
          graph={graph}
          settings={settings}
          knownSenseIds={knownSenseIds}
          initialNotes={initialNotes}
          initialSenseIds={initialSenseIds}
          onAdd={add}
        />
      ) : (
        <ManualComposer key={lang} lang={lang} graph={graph} settings={settings} knownSenseIds={knownSenseIds} onAdd={add} />
      )}

      {batch.length > 0 && (
        <div className="question-batch">
          <div className="row spread">
            <h3>{m.pending(batch.length)}</h3>
            <button className="link" onClick={() => setBatch([])}>
              {m.clearAll}
            </button>
          </div>
          <ol className="question-list">
            {batch.map((q, i) => (
              <li key={`${q.id}-${i}`} className="question-preview">
                <QuestionPreview question={q} graph={graph} settings={settings} />
                <button
                  className="icon-button"
                  aria-label={m.remove(i + 1)}
                  onClick={() => setBatch((current) => current.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ol>
          <div className="row">
            <button className="primary" onClick={() => void importer.preview(questionsFile(batch))}>
              {m.import(batch.length)}
            </button>
          </div>
        </div>
      )}
      <ImportResult importer={importer} />
    </section>
  )
}

/** 題目預覽：填空題的空格顯示標準答案，選擇題標出正解。 */
function QuestionPreview({ question: q, graph, settings }: { question: Question; graph: ContentGraph; settings: Settings }) {
  const m = useMessages(M)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const textLabels = useMessages(QUESTION_TEXT_LABELS)
  const parts = q.type === 'fill_in_blank' ? q.prompt.split(BLANK_PATTERN) : [q.prompt]
  const words = q.senseIds.map((id) => graph.word(id)).filter((w) => w !== undefined)
  // 說明文字顯示目前系統語言的版本；沒有就標缺資料
  const lang = settings.systemLang
  const missing = questionMissing(q, lang)
  const instruction = questionTextIn(q, 'instruction', lang)
  const hint = questionHint(q, lang)
  const explanation = questionTextIn(q, 'explanation', lang)
  return (
    <div className="question-body">
      <div className="tags">
        <span className="tag accent">{typeLabels[q.type]}</span>
        {words.map((w) => (
          <span key={w.sense.id} className="tag" title={senseGloss(graph, w, settings)}>
            {senseTitle(graph, w)}
          </span>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="small missing-note">
          <span className="badge danger">{m.missingBadge}</span> {m.missing(languageName(settings.systemLang), missing.map((f) => textLabels[f]))}
        </p>
      )}
      {q.type === 'transform' && instruction && <p className="muted small">{instruction}</p>}
      {hint && <p className="muted small">{m.hint(hint)}</p>}
      <p lang={q.lang}>
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <mark key={i} className="blank-answer" title={part.split('|').slice(1).join(' / ') || undefined}>
              {part.split('|')[0]}
            </mark>
          ) : (
            part
          ),
        )}
      </p>
      {q.options && (
        <ul className="question-options" lang={q.lang}>
          {q.options.map((o) => (
            <li key={o} className={o === q.answer || q.answers?.includes(o) ? 'correct' : ''}>
              {(o === q.answer || q.answers?.includes(o)) && <Icon name="check" size={14} />} {o}
            </li>
          ))}
        </ul>
      )}
      {q.type === 'transform' && q.answer && (
        <p className="small" lang={q.lang}>
          {m.answer(q.answer.split('|').join(' ／ '))}
        </p>
      )}
      {explanation && <p className="muted small">{m.explanation(explanation)}</p>}
    </div>
  )
}

interface ComposerProps {
  /** 題目的語言 */
  lang: string
  graph: ContentGraph
  settings: Settings
  knownSenseIds: ReadonlySet<string>
  initialNotes?: string
  initialSenseIds?: string[]
  onAdd: (questions: Question[]) => void
}

/** 這個語言的詞義（一個意思一個），依詞排序；subtitle 用來分辨同形的詞義。 */
function useLearnSenses(graph: ContentGraph, settings: Settings, lang: string) {
  return useMemo(
    () =>
      graph
        .words(lang)
        .map((w) => ({ id: w.sense.id, label: senseTitle(graph, w), subtitle: senseGloss(graph, w, settings) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [graph, settings, lang],
  )
}

function AiComposer({ lang, graph, settings, knownSenseIds, initialNotes, initialSenseIds, onAdd }: ComposerProps) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const uiLang = useUiLang()
  const senses = useLearnSenses(graph, settings, lang)
  const [selected, setSelected] = useState<string[]>(() => initialSenseIds ?? [])
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'fill_in_blank'])
  const [count, setCount] = useState(5)
  const [notes, setNotes] = useState(() => initialNotes ?? '')
  const [material, setMaterial] = useState('')
  const [multipleAnswers, setMultipleAnswers] = useState(false)
  const [ai, setAi] = useState<{ available: boolean; model?: string }>()
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [rawReply, setRawReply] = useState<string>()

  useEffect(() => {
    api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [])

  const ready = (selected.length > 0 || !!notes.trim() || !!material.trim()) && types.length > 0 && count >= 1
  // 標籤先不在出題時給（作者 2026-12-19）；之後在題庫加
  const tags: string[] = []
  const request = { senseIds: selected, types, count, learnLang: lang, systemLang: settings.systemLang, notes, material, multipleAnswers }

  const report = (text: string | undefined, list: ValidationIssue[] = [], raw?: string) => {
    setMessage(text)
    setIssues(list)
    setRawReply(raw)
  }

  async function generateWithApi() {
    setBusy(true)
    report(b.working)
    try {
      const { file } = await api.aiQuestions({ ...request, tags })
      onAdd(file.questions)
      report(m.generated(file.questions.length))
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [], err instanceof ApiError ? err.reply : undefined)
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parseQuestionReply(reply, { learnLang: lang, systemLang: settings.systemLang, knownSenseIds, tags })
    if (!result.ok) {
      report(b.parseFailed, result.issues)
      return
    }
    onAdd(result.questions)
    setReply('')
    report(m.parsed(result.questions.length))
  }

  /** 一鍵：組 Prompt、複製、打開貼回的欄位 */
  async function copyPrompt(text = prompt): Promise<boolean> {
    if (!text) return false
    setPrompt(text)
    const ok = await copyText(text)
    report(ok ? b.copied : b.noClipboard)
    return ok
  }

  return (
    <div className="ai-composer">
      <label className="field question-material">
        <span className="field-label">{m.material}</span>
        <textarea
          rows={7}
          maxLength={QUESTION_MATERIAL_LIMIT}
          value={material}
          placeholder={m.materialHint(QUESTION_MATERIAL_LIMIT)}
          onChange={(e) => setMaterial(e.target.value)}
        />
      </label>
      {senses.length === 0 ? (
        <p className="muted small">{m.noWords(languageName(lang))}</p>
      ) : (
        <WordSensePicker graph={graph} settings={settings} lang={lang} selected={selected} onChange={setSelected} />
      )}

      <div className="field">
        <span className="field-label">{m.types}</span>
        <div className="pills">
          {QUESTION_TYPES.map((t) => (
            <button
              key={t}
              className={types.includes(t) ? 'pill active' : 'pill'}
              aria-pressed={types.includes(t)}
              onClick={() => setTypes((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}
            >
              {typeLabels[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="ai-options">
        <label className="field">
          <span className="field-label">{m.count}</span>
          <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
        </label>
        <label className="field wide">
          <span className="field-label">{b.notes}</span>
          <input value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {(types.includes('fill_in_blank') || types.includes('transform')) && (
          <label className="mastered-toggle wide">
            <input type="checkbox" checked={multipleAnswers} onChange={(e) => setMultipleAnswers(e.target.checked)} />
            {m.multipleAnswers}
          </label>
        )}
      </div>

      <div className="ai-actions">
        <button
          className="primary"
          disabled={!ready || busy || !ai?.available}
          onClick={() => void generateWithApi()}
          title={ai?.available ? m.withModel(ai.model) : undefined}
        >
          <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
          {busy ? m.generating : m.useApi}
        </button>
        <button disabled={!ready} onClick={() => void copyPrompt(buildQuestionPrompt(graph, request, uiLang))}>
          <Icon name="copy" size={15} /> {b.copyPrompt}
        </button>
        {ai && !ai.available && (
          <p className="muted small">
            {m.noApi(<code>.env.local</code>, <code>NOEMA_AI_BASE_URL</code>, <code>NOEMA_AI_MODEL</code>, <code>NOEMA_AI_API_KEY</code>)}
          </p>
        )}
        {ai?.available && <p className="muted small">{m.api(ai.model)}</p>}
      </div>

      {prompt && (
        <div className="bridge">
          <div className="field">
            <span className="field-label">
              {b.step1}
              <button className="link small" onClick={() => void copyPrompt()}>
                {b.copyAgain}
              </button>
              <OpenLlmButtons onCopy={() => copyPrompt()} />
            </span>
            <textarea readOnly rows={8} value={prompt} aria-label={m.promptLabel} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="field">
            <span className="field-label">{b.step2}</span>
            <textarea rows={8} value={reply} aria-label={b.reply} placeholder={'```json\n{"format": "noema", "version": 1, "questions": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
          </div>
          <button className="primary" disabled={!reply.trim()} onClick={parseReply}>
            {m.parse}
          </button>
        </div>
      )}

      {message && (
        <p className="message" role="status">
          {message}
        </p>
      )}
      <IssueList issues={issues} />
      {rawReply && (
        <details className="paste">
          <summary>{m.raw}</summary>
          <textarea readOnly rows={8} value={rawReply} />
        </details>
      )}
    </div>
  )
}

const NO_SENSE = ''

function ManualComposer({ lang, graph, settings, knownSenseIds, onAdd }: ComposerProps) {
  const m = useMessages(M)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const senses = useLearnSenses(graph, settings, lang)
  const [type, setType] = useState<QuestionType>('fill_in_blank')
  const [instruction, setInstruction] = useState('')
  const [extraHint, setExtraHint] = useState('')
  const [prompt, setPrompt] = useState('')
  const [options, setOptions] = useState(['', '', '', ''])
  const [correct, setCorrect] = useState(0)
  /** 多選題：所有正確選項的位置 */
  const [corrects, setCorrects] = useState<number[]>([])
  const [answer, setAnswer] = useState('')
  /** 允許多個答案：填空與改寫題的其他可接受寫法（一行一個），存檔時用 | 接在標準答案後面 */
  const [multi, setMulti] = useState(false)
  const [alternatives, setAlternatives] = useState('')
  const [explanation, setExplanation] = useState('')
  const [senseId, setSenseId] = useState(NO_SENSE)
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [message, setMessage] = useState<string>()
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const learn = lang

  /** 把選取的文字包成 {{答案}} */
  function blankSelection() {
    const el = promptRef.current
    if (!el || el.selectionStart === el.selectionEnd) {
      setMessage(m.selectFirst)
      return
    }
    const selected = prompt.slice(el.selectionStart, el.selectionEnd)
    if (selected.includes('{{') || selected.includes('}}')) return
    setPrompt(prompt.slice(0, el.selectionStart) + `{{${selected.trim()}}}` + prompt.slice(el.selectionEnd))
    setMessage(undefined)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const cleaned = options.map((o) => o.trim())
    const extra = multi ? alternatives.split('\n').map((a) => a.trim()).filter(Boolean) : []
    const withAlternatives = (main: string) => [main, ...extra.filter((a) => a !== main)].join('|')
    // 填空：其他寫法接在第一個空格的答案後面（{{threw off|put off}}）
    const blankPrompt = extra.length ? prompt.trim().replace(/\{\{([^}]*)\}\}/, (_, inner: string) => `{{${withAlternatives(inner.trim())}}}`) : prompt.trim()
    const question = {
      type,
      prompt: type === 'fill_in_blank' ? blankPrompt : prompt.trim(),
      // 改寫題寫作答說明；其他題型的作答說明由題型統一，這一欄是提示
      ...(instruction.trim() ? (type === 'transform' || type === 'fill_in_blank' ? { instruction: instruction.trim() } : { hint: instruction.trim() }) : {}),
      ...(type === 'fill_in_blank' && extraHint.trim() ? { hint: extraHint.trim() } : {}),
      ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      ...(type === 'mcq' ? { options: cleaned.filter(Boolean), answer: cleaned[correct] } : {}),
      ...(type === 'multi_select'
        ? { options: cleaned.filter(Boolean), answers: corrects.map((i) => cleaned[i]).filter(Boolean) }
        : {}),
      ...(type === 'transform' ? { answer: extra.length ? withAlternatives(answer.trim()) : answer.trim() } : {}),
      senseIds: senseId ? [senseId] : [],
    }
    const result = parseQuestionReply([question], { learnLang: learn, systemLang: settings.systemLang, knownSenseIds, source: 'manual' })
    if (!result.ok) {
      setIssues(result.issues.map((i) => ({ ...i, path: i.path.replace(/^第 1 題 · /, '') })))
      setMessage(undefined)
      return
    }
    onAdd(result.questions)
    setIssues([])
    setMessage(m.added)
    setPrompt('')
    setInstruction('')
    setExtraHint('')
    setOptions(['', '', '', ''])
    setCorrect(0)
    setCorrects([])
    setAnswer('')
    setAlternatives('')
    setExplanation('')
  }

  return (
    <form className="manual-composer" onSubmit={submit}>
      <div className="pills" role="radiogroup" aria-label={m.types}>
        {QUESTION_TYPES.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? 'pill active' : 'pill'} onClick={() => setType(t)}>
            {typeLabels[t]}
          </button>
        ))}
      </div>

      <label className="field">
        <span className="field-label">
          {type === 'fill_in_blank' ? m.blankClue(languageName(settings.systemLang)) : m.textField(type === 'transform', languageName(settings.systemLang))}
        </span>
        <input
          value={instruction}
          placeholder={type === 'fill_in_blank' ? m.blankClueHint : type === 'transform' ? m.instructionHint : m.hintHint}
          required={type === 'fill_in_blank'}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </label>

      {type === 'fill_in_blank' && (
        <label className="field">
          <span className="field-label">{m.extraHint(languageName(settings.systemLang))}</span>
          <input value={extraHint} placeholder={m.hintHint} onChange={(e) => setExtraHint(e.target.value)} />
        </label>
      )}

      <div className="field">
        <span className="field-label">
          {m.promptField(type === 'transform', languageName(learn))}
          {type === 'fill_in_blank' && (
            <button type="button" className="link small" onMouseDown={(e) => e.preventDefault()} onClick={blankSelection}>
              {m.blank}
            </button>
          )}
        </span>
        <textarea
          ref={promptRef}
          rows={3}
          lang={learn}
          required
          value={prompt}
          aria-label={m.prompt}
          placeholder={type === 'fill_in_blank' ? m.blankHint : ''}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </div>

      {(type === 'mcq' || type === 'multi_select') && (
        <fieldset className="field mcq-options">
          <legend className="field-label">{type === 'multi_select' ? m.optionsMulti : m.optionsOne}</legend>
          {options.map((o, i) => (
            <div key={i} className="mcq-option">
              {type === 'multi_select' ? (
                <input
                  type="checkbox"
                  checked={corrects.includes(i)}
                  onChange={() => setCorrects((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b)))}
                  aria-label={m.isCorrect(i + 1)}
                />
              ) : (
                <input type="radio" name="correct" checked={correct === i} onChange={() => setCorrect(i)} aria-label={m.isCorrect(i + 1)} />
              )}
              <input
                lang={learn}
                value={o}
                aria-label={m.option(i + 1)}
                onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {options.length > 2 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={m.removeOption(i + 1)}
                  onClick={() => {
                    setOptions(options.filter((_, j) => j !== i))
                    setCorrect((c) => (c === i ? 0 : c > i ? c - 1 : c))
                    setCorrects((cur) => cur.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)))
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          ))}
          {options.length < 6 && (
            <button type="button" className="link small" onClick={() => setOptions([...options, ''])}>
              {m.addOption}
            </button>
          )}
        </fieldset>
      )}

      {type === 'transform' && (
        <label className="field">
          <span className="field-label">{m.answerField}</span>
          <input lang={learn} required value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </label>
      )}

      {(type === 'fill_in_blank' || type === 'transform') && (
        <label className="mastered-toggle">
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          {m.multiToggle}
        </label>
      )}
      {multi && (type === 'fill_in_blank' || type === 'transform') && (
        <label className="field">
          <span className="field-label">{m.alternatives}</span>
          <textarea rows={2} lang={learn} value={alternatives} onChange={(e) => setAlternatives(e.target.value)} />
        </label>
      )}

      <label className="field">
        <span className="field-label">{m.explanationField}</span>
        <input value={explanation} onChange={(e) => setExplanation(e.target.value)} />
      </label>

      <div className="field">
        <span className="field-label">{m.sense}</span>
        <Select
          value={senseId}
          onChange={setSenseId}
          ariaLabel={m.senseLabel}
          options={[{ value: NO_SENSE, label: m.unset }, ...senses.map((c) => ({ value: c.id, label: c.label, hint: c.subtitle }))]}
        />
      </div>

      <div className="row">
        <button className="primary" type="submit">
          {m.addToBatch}
        </button>
      </div>
      {message && (
        <p className="message" role="status">
          {message}
        </p>
      )}
      <IssueList issues={issues} />
    </form>
  )
}
