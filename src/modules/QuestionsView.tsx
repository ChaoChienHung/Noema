import { QUESTION_TEXT_LABELS, questionMissing, questionTextIn } from '../../shared/questionText.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { BLANK_PATTERN, QUESTION_TYPES, type Question } from '../../shared/model.ts'
import {
  QUESTION_TYPE_LABELS,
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

interface Props {
  graph: ContentGraph
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
}

type Mode = 'manual' | 'ai'

/**
 * 出題：手動輸入，或讓 AI 出題（LLM API／Prompt Bridge 兩種）。
 * 三種來源都先進「待匯入」清單預覽，確認後一次送進 /api/import。
 */
export function QuestionsView({ graph, settings, updateSettings, onChange }: Props) {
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
          <h2>新增題目</h2>
          <p className="muted small">
            手動輸入或讓 AI 出題，都會先放進下面的待匯入清單，確認後一次匯入。
          </p>
        </div>
      </div>
      <LangPicker label="題目的語言" value={lang} onChange={(lastLang) => updateSettings({ lastLang })} />

      <div className="segmented" role="tablist" aria-label="出題方式">
        {(
          [
            ['ai', 'AI 新增題目'],
            ['manual', '手動輸入'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => setMode(id)}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'ai' ? (
        <AiComposer key={lang} lang={lang} graph={graph} settings={settings} knownSenseIds={knownSenseIds} onAdd={add} />
      ) : (
        <ManualComposer key={lang} lang={lang} graph={graph} settings={settings} knownSenseIds={knownSenseIds} onAdd={add} />
      )}

      {batch.length > 0 && (
        <div className="question-batch">
          <div className="row spread">
            <h3>待匯入（{batch.length} 題）</h3>
            <button className="link" onClick={() => setBatch([])}>
              清空
            </button>
          </div>
          <ol className="question-list">
            {batch.map((q, i) => (
              <li key={`${q.id}-${i}`} className="question-preview">
                <QuestionPreview question={q} graph={graph} settings={settings} />
                <button
                  className="icon-button"
                  aria-label={`移除第 ${i + 1} 題`}
                  onClick={() => setBatch((current) => current.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
          </ol>
          <div className="row">
            <button className="primary" onClick={() => void importer.preview(questionsFile(batch))}>
              匯入 {batch.length} 題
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
        <span className="tag accent">{QUESTION_TYPE_LABELS[q.type]}</span>
        {words.map((w) => (
          <span key={w.sense.id} className="tag" title={senseGloss(graph, w, settings)}>
            {senseTitle(graph, w)}
          </span>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="small missing-note">
          <span className="badge danger">缺資料</span> 缺{languageName(settings.systemLang)}的{missing.map((f) => QUESTION_TEXT_LABELS[f]).join('、')}，補上之前不會出題
        </p>
      )}
      {q.type === 'transform' && instruction && <p className="muted small">{instruction}</p>}
      {hint && <p className="muted small">提示：{hint}</p>}
      <p lang={q.lang}>
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <mark key={i} className="blank-answer" title={part.split('|').slice(1).join('、') || undefined}>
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
          答案：{q.answer.split('|').join(' ／ ')}
        </p>
      )}
      {explanation && <p className="muted small">解析：{explanation}</p>}
    </div>
  )
}

interface ComposerProps {
  /** 題目的語言 */
  lang: string
  graph: ContentGraph
  settings: Settings
  knownSenseIds: ReadonlySet<string>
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

function AiComposer({ lang, graph, settings, knownSenseIds, onAdd }: ComposerProps) {
  const senses = useLearnSenses(graph, settings, lang)
  const [selected, setSelected] = useState<string[]>([])
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'fill_in_blank'])
  const [count, setCount] = useState(5)
  const [notes, setNotes] = useState('')
  const [tag, setTag] = useState('')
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

  const ready = selected.length > 0 && types.length > 0 && count >= 1
  const tags = tag.trim() ? [tag.trim()] : []
  const request = { senseIds: selected, types, count, learnLang: lang, systemLang: settings.systemLang, notes }

  const report = (text: string | undefined, list: ValidationIssue[] = [], raw?: string) => {
    setMessage(text)
    setIssues(list)
    setRawReply(raw)
  }

  async function generateWithApi() {
    setBusy(true)
    report('正在請 LLM 出題…')
    try {
      const { file } = await api.aiQuestions({ ...request, tags })
      onAdd(file.questions)
      report(`已產生 ${file.questions.length} 題，加入待匯入清單`)
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [], err instanceof ApiError ? err.reply : undefined)
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parseQuestionReply(reply, { learnLang: lang, systemLang: settings.systemLang, knownSenseIds, tags })
    if (!result.ok) {
      report('解析失敗，修正後再試一次（可以直接改下面的文字）', result.issues)
      return
    }
    onAdd(result.questions)
    setReply('')
    report(`已解析 ${result.questions.length} 題，加入待匯入清單`)
  }

  async function copyPrompt(): Promise<boolean> {
    if (!prompt) return false
    try {
      await navigator.clipboard.writeText(prompt)
      report('已複製 Prompt，貼到任何 LLM（Gemini、ChatGPT、Claude…），再把回答貼到下面')
      return true
    } catch {
      report('無法存取剪貼簿，請手動選取上面的文字複製')
      return false
    }
  }

  return (
    <div className="ai-composer">
      {senses.length === 0 ? (
        <p className="muted small">{languageName(lang)}還沒有任何詞，先到「卡庫」新增單字或加入內容包。</p>
      ) : (
        <WordSensePicker graph={graph} settings={settings} lang={lang} selected={selected} onChange={setSelected} />
      )}

      <div className="field">
        <span className="field-label">題型</span>
        <div className="pills">
          {QUESTION_TYPES.map((t) => (
            <button
              key={t}
              className={types.includes(t) ? 'pill active' : 'pill'}
              aria-pressed={types.includes(t)}
              onClick={() => setTypes((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}
            >
              {QUESTION_TYPE_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="ai-options">
        <label className="field">
          <span className="field-label">題數</span>
          <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
        </label>
        <label className="field">
          <span className="field-label">標籤（選填）</span>
          <input value={tag} placeholder="例：week-3" onChange={(e) => setTag(e.target.value)} />
        </label>
        <label className="field wide">
          <span className="field-label">其他要求（選填）</span>
          <input value={notes} placeholder="例：偏向日常對話、難度 2" onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>

      <div className="ai-actions">
        <button
          className="primary"
          disabled={!ready || busy || !ai?.available}
          onClick={() => void generateWithApi()}
          title={ai?.available ? `用 ${ai.model} 產生` : undefined}
        >
          <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
          {busy ? '產生中…' : '用 LLM API 產生'}
        </button>
        <button disabled={!ready} onClick={() => setPrompt(buildQuestionPrompt(graph, request))}>
          產生 Prompt
        </button>
        {ai && !ai.available && (
          <p className="muted small">
            LLM API 未設定：在 <code>.env.local</code> 設定 <code>NOEMA_AI_BASE_URL</code>、<code>NOEMA_AI_MODEL</code>（雲端再加{' '}
            <code>NOEMA_AI_API_KEY</code>）後重新啟動。沒有 API 時用「產生 Prompt」。
          </p>
        )}
        {ai?.available && <p className="muted small">LLM API：{ai.model}</p>}
      </div>

      {prompt && (
        <div className="bridge">
          <div className="field">
            <span className="field-label">
              1. 複製 Prompt，貼到任何 LLM
              <button className="link small" onClick={() => void copyPrompt()}>
                複製
              </button>
              <OpenLlmButtons onCopy={copyPrompt} />
            </span>
            <textarea readOnly rows={8} value={prompt} aria-label="出題 Prompt" onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="field">
            <span className="field-label">2. 把 LLM 的回答整段貼回來（可以含 ```json 區塊）</span>
            <textarea rows={8} value={reply} aria-label="LLM 的回答" placeholder={'```json\n{"format": "noema", "version": 1, "questions": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
          </div>
          <button className="primary" disabled={!reply.trim()} onClick={parseReply}>
            解析成題目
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
          <summary>LLM 的原始回答</summary>
          <textarea readOnly rows={8} value={rawReply} />
        </details>
      )}
    </div>
  )
}

const NO_SENSE = ''

function ManualComposer({ lang, graph, settings, knownSenseIds, onAdd }: ComposerProps) {
  const senses = useLearnSenses(graph, settings, lang)
  const [type, setType] = useState<QuestionType>('fill_in_blank')
  const [instruction, setInstruction] = useState('')
  const [prompt, setPrompt] = useState('')
  const [options, setOptions] = useState(['', '', '', ''])
  const [correct, setCorrect] = useState(0)
  /** 多選題：所有正確選項的位置 */
  const [corrects, setCorrects] = useState<number[]>([])
  const [answer, setAnswer] = useState('')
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
      setMessage('先在句子裡選取要挖空的文字')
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
    const question = {
      type,
      prompt: prompt.trim(),
      // 改寫題寫作答說明；其他題型的作答說明由題型統一，這一欄是提示
      ...(instruction.trim() ? (type === 'transform' ? { instruction: instruction.trim() } : { hint: instruction.trim() }) : {}),
      ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      ...(type === 'mcq' ? { options: cleaned.filter(Boolean), answer: cleaned[correct] } : {}),
      ...(type === 'multi_select'
        ? { options: cleaned.filter(Boolean), answers: corrects.map((i) => cleaned[i]).filter(Boolean) }
        : {}),
      ...(type === 'transform' ? { answer: answer.trim() } : {}),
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
    setMessage('已加入待匯入清單')
    setPrompt('')
    setOptions(['', '', '', ''])
    setCorrect(0)
    setCorrects([])
    setAnswer('')
    setExplanation('')
  }

  return (
    <form className="manual-composer" onSubmit={submit}>
      <div className="pills" role="radiogroup" aria-label="題型">
        {QUESTION_TYPES.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? 'pill active' : 'pill'} onClick={() => setType(t)}>
            {QUESTION_TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      <label className="field">
        <span className="field-label">
          {type === 'transform' ? '作答說明' : '提示'}（{languageName(settings.systemLang)}，選填）
        </span>
        <input
          value={instruction}
          placeholder={type === 'transform' ? '例：改成否定句' : '例：考「名詞」、和 skills 的搭配；作答時按「提示」才顯示'}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </label>

      <div className="field">
        <span className="field-label">
          {type === 'transform' ? '原句' : '題目'}（{languageName(learn)}）
          {type === 'fill_in_blank' && (
            <button type="button" className="link small" onMouseDown={(e) => e.preventDefault()} onClick={blankSelection}>
              把選取的文字挖空
            </button>
          )}
        </span>
        <textarea
          ref={promptRef}
          rows={3}
          lang={learn}
          required
          value={prompt}
          aria-label="題目"
          placeholder={type === 'fill_in_blank' ? '例：Saya {{makan}} nasi.（多種寫法用 | 分隔：{{is not|isn\'t}}）' : ''}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </div>

      {(type === 'mcq' || type === 'multi_select') && (
        <fieldset className="field mcq-options">
          <legend className="field-label">{type === 'multi_select' ? '選項（勾選所有正確答案，可複選）' : '選項（點圓圈標出正確答案）'}</legend>
          {options.map((o, i) => (
            <div key={i} className="mcq-option">
              {type === 'multi_select' ? (
                <input
                  type="checkbox"
                  checked={corrects.includes(i)}
                  onChange={() => setCorrects((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b)))}
                  aria-label={`第 ${i + 1} 個選項是正確答案`}
                />
              ) : (
                <input type="radio" name="correct" checked={correct === i} onChange={() => setCorrect(i)} aria-label={`第 ${i + 1} 個選項是正確答案`} />
              )}
              <input
                lang={learn}
                value={o}
                aria-label={`選項 ${i + 1}`}
                onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {options.length > 2 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`刪除選項 ${i + 1}`}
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
              ＋ 新增選項
            </button>
          )}
        </fieldset>
      )}

      {type === 'transform' && (
        <label className="field">
          <span className="field-label">答案（多種寫法用 | 分隔）</span>
          <input lang={learn} required value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </label>
      )}

      <label className="field">
        <span className="field-label">解析（選填）</span>
        <input value={explanation} onChange={(e) => setExplanation(e.target.value)} />
      </label>

      <div className="field">
        <span className="field-label">考的詞（選填）</span>
        <Select
          value={senseId}
          onChange={setSenseId}
          ariaLabel="考的詞"
          options={[{ value: NO_SENSE, label: '不指定' }, ...senses.map((c) => ({ value: c.id, label: c.label, hint: c.subtitle }))]}
        />
      </div>

      <div className="row">
        <button className="primary" type="submit">
          加入待匯入清單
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
