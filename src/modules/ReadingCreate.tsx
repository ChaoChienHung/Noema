import { useState } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { BLANK_PATTERN, type Passage, type Question, type ReviewState } from '../../shared/model.ts'
import type { QuestionType } from '../../shared/questionBridge.ts'
import { questionTextIn } from '../../shared/questionText.ts'
import { buildBuildingSet, buildClozeSet, clozePool, buildReadingPrompt, buildReadingSet, parseBuildingReply, parseReadingReply, type ReadingKind } from '../../shared/readingBridge.ts'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { WordTargetPicker } from '../components/WordTargetPicker.tsx'
import { targetText, type WordTarget } from '../wordTargets.ts'
import { copyText } from '../clipboard.ts'
import { Icon } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { Select } from '../components/Select.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { senseIdsOf } from '../../shared/questionLinks.ts'

export type { ReadingKind }
/** 一組練習：閱讀測驗、克漏字有文章；句子重組沒有 */
export interface ReadingSet {
  passage?: Passage
  questions: Question[]
}
type SetResult = { ok: true; passage?: Passage; questions: Question[] } | { ok: false; issues: ValidationIssue[] }

interface BuildDraft {
  prompt: string
  answer: string
  explanation: string
  /** 這題考的單字（AI 生成時選定的詞） */
  senseIds?: string[]
}
const emptyBuild = (): BuildDraft => ({ prompt: '', answer: '', explanation: '' })

const M = defineMessages({
  'zh-Hant': {
    passageGroup: '文章',
    questionGroup: '題目',
    clozeGroup: '挖空',
    newPassage: '新文章',
    oldPassage: '既有文章',
    pickPassage: '選一篇文章',
    noPassages: '還沒有可以用的文章。',
    lang: '文章的語言',
    title: '文章標題',
    titleHint: '例：At the Café',
    body: '文章內容',
    bodyHint: (lang: string) => `貼上${lang}短文…`,
    clozeBody: '文章（要挖空的地方寫成 {{答案}}，可接受的寫法用 | 分隔）',
    clozeHint: 'I {{went|walked}} to the market and {{bought}} some fruit.',
    explanation: '解析（選填）',
    nth: (n: number) => `第 ${n} 題`,
    type: '題型',
    types: { mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '簡答題' } as Record<QuestionType, string>,
    prompt: '題目',
    blankPrompt: '題目（答案寫成 {{答案}}）',
    options: '選項',
    option: (n: number) => `選項 ${n}`,
    addOption: '＋ 選項',
    removeOption: (n: number) => `刪除選項 ${n}`,
    isCorrect: (n: number) => `第 ${n} 個選項是正確答案`,
    answer: '答案（可接受的寫法用 | 分隔）',
    addQuestion: '新增題目',
    situation: '情境（例：對方說的話）',
    situationHint: 'What did you do last weekend?',
    chunks: '答案（用 / 切成詞塊；其他排法用 | 接著寫）',
    chunksHint: 'I / went hiking / with / my friends',
    removeQuestion: (n: number) => `刪除第 ${n} 題`,
    ai: 'AI 生成',
    closeAi: '收起 AI 生成',
    aiHint: '複製 Prompt 給 LLM，把回答的 JSON 貼回來，就會填進表單，檢查後再作答或儲存。',
    aiMaterial: (cloze: boolean): string =>
      cloze ? '有填文章就由 AI 挖空這篇；沒填就由 AI 寫一篇。標題可以留空。' : '有填文章就照它出題；沒填就由 AI 寫一篇。標題可以留空。',
    notes: '其他要求（選填）',
    notesHint: '例：職場情境、一定要用到 negotiate、程度 B2',
    distractorCount: '誘餌詞數',
    decoys: '誘餌詞（選填，以逗號分隔）',
    decoysHint: '放進詞庫、但哪一格都不對的詞，例：walk, sold',
    count: (cloze: boolean): string => (cloze ? '空格數' : '題數'),
    copy: '複製 Prompt',
    copied: '已複製',
    noClipboard: '無法存取剪貼簿，請稍後再試。',
    paste: '貼回 LLM 的 JSON',
    fill: '填進表單',
    filled: '已填進表單，檢查一下再作答或儲存。',
    tryFirst: '直接作答',
    save: '存進題庫',
    saved: '已儲存。',
    issue: (path: string, msg: string) => `${path}：${msg}`,
  },
  en: {
    passageGroup: 'Passage',
    questionGroup: 'Questions',
    clozeGroup: 'Blanks',
    newPassage: 'New passage',
    oldPassage: 'Existing passage',
    pickPassage: 'Choose a passage',
    noPassages: 'No passages to use yet.',
    lang: 'Passage language',
    title: 'Title',
    titleHint: 'e.g. At the Café',
    body: 'Passage',
    bodyHint: (lang: string) => `Paste a short text in ${lang}…`,
    clozeBody: 'Passage (write each blank as {{answer}}, alternatives separated by |)',
    clozeHint: 'I {{went|walked}} to the market and {{bought}} some fruit.',
    explanation: 'Explanation (optional)',
    nth: (n: number) => `Question ${n}`,
    type: 'Type',
    types: { mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Short answer' } as Record<QuestionType, string>,
    prompt: 'Question',
    blankPrompt: 'Question (write the answer as {{answer}})',
    options: 'Options',
    option: (n: number) => `Option ${n}`,
    addOption: '+ Option',
    removeOption: (n: number) => `Remove option ${n}`,
    isCorrect: (n: number) => `Option ${n} is correct`,
    answer: 'Answer (alternatives separated by |)',
    addQuestion: 'Add question',
    situation: 'Situation (e.g. what the other person says)',
    situationHint: 'What did you do last weekend?',
    chunks: 'Answer (split into chunks with /; other orders after |)',
    chunksHint: 'I / went hiking / with / my friends',
    removeQuestion: (n: number) => `Remove question ${n}`,
    ai: 'Generate with AI',
    closeAi: 'Close AI generation',
    aiHint: 'Copy the prompt to an LLM and paste its JSON back; it fills the form so you can check it before answering or saving.',
    aiMaterial: (cloze: boolean): string =>
      cloze ? 'If you fill in a passage, AI blanks it out; otherwise AI writes one. The title is optional.' : 'If you fill in a passage, AI writes questions on it; otherwise AI writes one. The title is optional.',
    notes: 'Other requests (optional)',
    notesHint: 'e.g. workplace setting, must use “negotiate”, B2 level',
    distractorCount: 'Distractors',
    decoys: 'Distractors (optional, comma-separated)',
    decoysHint: 'Words in the bank that fit no blank, e.g. walk, sold',
    count: (cloze: boolean) => (cloze ? 'Blanks' : 'Questions'),
    copy: 'Copy prompt',
    copied: 'Copied',
    noClipboard: "Can't access the clipboard. Try again later.",
    paste: "Paste the LLM's JSON",
    fill: 'Fill the form',
    filled: 'Filled in. Check it before answering or saving.',
    tryFirst: 'Answer now',
    save: 'Save to bank',
    saved: 'Saved.',
    issue: (path: string, msg: string) => `${path}: ${msg}`,
  },
})

interface Draft {
  type: QuestionType
  prompt: string
  options: string[]
  /** mcq：正確選項的位置；multi_select：所有正確選項的位置 */
  correct: number[]
  answer: string
  explanation: string
  /** 這題考的單字（AI 生成時選定的詞） */
  senseIds?: string[]
  testedWords?: string[]
}

const emptyDraft = (type: QuestionType = 'mcq'): Draft => ({ type, prompt: '', options: ['', '', ''], correct: [0], answer: '', explanation: '' })

function draftFrom(q: Question, systemLang: string): Draft {
  const options = q.options ?? ['', '', '']
  const correct =
    q.type === 'mcq' ? [Math.max(0, options.indexOf(q.answer ?? ''))] : q.type === 'multi_select' ? options.flatMap((o, i) => ((q.answers ?? []).includes(o) ? [i] : [])) : [0]
  return { type: q.type, prompt: q.prompt, options, correct, answer: q.type === 'transform' ? (q.answer ?? '') : '', explanation: questionTextIn(q, 'explanation', systemLang) ?? '', senseIds: senseIdsOf(q), testedWords: q.testedWords }
}

function toQuestion(d: Draft): Record<string, unknown> {
  const options = d.options.map((o) => o.trim())
  const base = { type: d.type, prompt: d.prompt.trim(), senseIds: d.senseIds ?? [], testedWords: d.testedWords, ...(d.explanation.trim() ? { explanation: d.explanation.trim() } : {}) }
  if (d.type === 'mcq') return { ...base, options, answer: options[d.correct[0] ?? 0] }
  if (d.type === 'multi_select') return { ...base, options, answers: d.correct.map((i) => options[i]) }
  if (d.type === 'transform') return { ...base, answer: d.answer.trim() }
  return base
}

interface Props {
  kind: ReadingKind
  /** 可以拿來出題的既有文章（克漏字：所有不是克漏字的文章；閱讀測驗：閱讀測驗的文章） */
  passages: Passage[]
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  /** 先作答：不存，交卷後再決定 */
  onTry: (set: ReadingSet) => void
  onSave: (set: ReadingSet) => Promise<void>
}

/**
 * 新增練習題：上面一組是文章（新文章或既有文章），下面一組是題目（每題自己選題型，可以一直加）；克漏字是一篇挖空的文章。
 * AI 生成把 LLM 回的 JSON 填進表單，再由使用者檢查。
 */
export function ReadingCreate({ kind, passages, graph, progress, settings, updateSettings, onTry, onSave }: Props) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const cloze = kind === 'cloze'
  const building = kind === 'building'
  const [items, setItems] = useState<BuildDraft[]>([emptyBuild()])
  const [lang, setLang] = useState(settings.lastLang)
  const [source, setSource] = useState<'new' | 'old'>('new')
  const [passageId, setPassageId] = useState<string>()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [explanation, setExplanation] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>([emptyDraft()])
  const [notes, setNotes] = useState('')
  const [targets, setTargets] = useState<WordTarget[]>([])
  const [aiOpen, setAiOpen] = useState(false)
  /** 克漏字：AI 要多給幾個誘餌詞；手動輸入的誘餌詞 */
  const [distractorCount, setDistractorCount] = useState(0)
  const [decoys, setDecoys] = useState('')
  /** 克漏字：AI 挖成空格的單字 */
  const [clozeSenses, setClozeSenses] = useState<string[]>([])
  const [clozeWords, setClozeWords] = useState<string[]>()
  const [count, setCount] = useState(cloze ? 8 : building ? 6 : 4)
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()

  const usable = passages.filter((p) => p.lang === lang)
  const existing = source === 'old' ? usable.find((p) => p.id === passageId) : undefined
  const update = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))

  const pickExisting = (id: string) => {
    setPassageId(id)
    const p = usable.find((x) => x.id === id)
    // 克漏字從既有文章開始：內文先放進來，自己把要挖的地方改成 {{答案}}
    if (cloze && p) {
      setTitle(p.title)
      setBody(p.body)
    }
  }

  const updateItem = (i: number, patch: Partial<BuildDraft>) => setItems(items.map((d, j) => (j === i ? { ...d, ...patch } : d)))

  const build = (): SetResult => {
    if (building)
      return buildBuildingSet({
        lang,
        systemLang,
        items: items.map((d) => ({ prompt: d.prompt.trim(), answer: d.answer.trim(), senseIds: d.senseIds ?? [], ...(d.explanation.trim() ? { explanation: d.explanation.trim() } : {}) })),
      })
    if (cloze) return buildClozeSet({ lang, systemLang, title, body, explanation, distractors: decoys.split(/[,，、\n]/), senseIds: clozeSenses, testedWords: clozeWords, graph })
    const passage = existing ?? { title, body }
    return buildReadingSet({ lang, systemLang, passage, questions: drafts.map(toQuestion), graph })
  }

  const report = (r: SetResult): ReadingSet | undefined => {
    if (r.ok) {
      setError(undefined)
      return { passage: r.passage, questions: r.questions }
    }
    setError(r.issues.map((i) => m.issue(i.path, i.message)).join('\n'))
    return undefined
  }

  const promptText = () =>
    buildReadingPrompt(
      {
        kind,
        lang,
        systemLang,
        notes,
        count,
        types: cloze || building ? undefined : [...new Set(drafts.map((d) => d.type))],
        passage: material(),
        distractors: cloze ? distractorCount : undefined,
        words: targets.map((t) => ({ senseId: t.senseId, text: targetText(t) })),
      },
      uiLang,
    )

  /** 出題的素材：既有文章，或表單裡已經填的文章（標題可以沒有） */
  function material() {
    if (building) return undefined
    if (source === 'old' && existing) return existing
    return body.trim() ? { title, body } : undefined
  }

  const copyPrompt = async () => {
    if (!(await copyText(promptText()))) {
      setError(m.noClipboard)
      return false
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  const fillFromReply = () => {
    if (building) {
      const b = parseBuildingReply(reply, { lang, systemLang, targetIds: targets.map((t) => t.senseId) })
      if (!b.ok) {
        report(b)
        return
      }
      setError(undefined)
      setItems(b.questions.map((q) => ({ prompt: q.prompt, answer: q.answer ?? '', explanation: questionTextIn(q, 'explanation', systemLang) ?? '', senseIds: senseIdsOf(q) })))
      setReply('')
      setNotice(m.filled)
      return
    }
    const r = parseReadingReply(reply, { kind: cloze ? 'cloze' : 'reading', lang, systemLang, passage: material(), targetIds: material() ? [] : targets.map((t) => t.senseId), graph })
    if (!r.ok) {
      report(r)
      return
    }
    setError(undefined)
    if (cloze) {
      setTitle(r.passage.title)
      setBody(r.questions[0]?.prompt ?? r.passage.body)
      setExplanation(r.questions[0] ? (questionTextIn(r.questions[0], 'explanation', systemLang) ?? '') : '')
      setClozeSenses(r.questions[0] ? senseIdsOf(r.questions[0]) : [])
      setClozeWords(r.questions[0]?.testedWords)
      // 詞庫裡不是答案的是誘餌詞
      const answers = new Set(clozePool(r.questions[0]?.prompt ?? ''))
      setDecoys((r.questions[0]?.options ?? []).filter((o) => !answers.has(o)).join(', '))
    } else {
      if (source === 'new') {
        setTitle(r.passage.title)
        setBody(r.passage.body)
      }
      setDrafts(r.questions.map((q) => draftFrom(q, systemLang)))
    }
    setReply('')
    setNotice(m.filled)
  }

  const save = async () => {
    const set = report(build())
    if (!set) return
    setBusy(true)
    try {
      await onSave(set)
      setNotice(m.saved)
      setTitle('')
      setBody('')
      setExplanation('')
      setDecoys('')
      setClozeSenses([])
      setClozeWords(undefined)
      setDrafts([emptyDraft()])
      setItems([emptyBuild()])
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const blankCount = (body.match(BLANK_PATTERN) ?? []).length

  return (
    <div className="reading-create">
      <div className="reading-create-head">
        <p className="muted small">{m.aiHint}</p>
        <button type="button" className={aiOpen ? 'add-word-mode active' : 'add-word-mode'} aria-expanded={aiOpen} onClick={() => setAiOpen((v) => !v)}>
          <Icon name={aiOpen ? 'close' : 'sparkle'} size={15} />
          {aiOpen ? m.closeAi : m.ai}
        </button>
      </div>

      {aiOpen && (
        <section className="panel reading-ai">
          {!building && <p className="muted small">{m.aiMaterial(cloze)}</p>}
          <label className="field">
            <span className="field-label">{m.notes}</span>
            <textarea rows={2} value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {(building || !material()) && (
            <WordTargetPicker
              graph={graph}
              progress={progress}
              lang={lang}
              settings={settings}
              selected={targets.map((t) => t.senseId)}
              onChange={setTargets}
            />
          )}
          <div className="reading-ai-options">
            <label className="field">
              <span className="field-label">{m.count(cloze)}</span>
              <input
                type="number"
                min={1}
                max={cloze ? 20 : building ? 15 : 10}
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(cloze ? 20 : building ? 15 : 10, Number(e.target.value) || 1)))}
              />
            </label>
            {cloze && (
              <label className="field">
                <span className="field-label">{m.distractorCount}</span>
                <input type="number" min={0} max={10} value={distractorCount} onChange={(e) => setDistractorCount(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} />
              </label>
            )}
          </div>
          <div className="row wrap">
            <button type="button" className="primary" onClick={() => void copyPrompt()}>
              <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? m.copied : m.copy}
            </button>
            <OpenLlmButtons onCopy={copyPrompt} />
          </div>
          <label className="field">
            <span className="field-label">{m.paste}</span>
            <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
          </label>
          <div className="row">
            <button type="button" disabled={!reply.trim()} onClick={fillFromReply}>
              {m.fill}
            </button>
          </div>
        </section>
      )}
      {building && (
        <section className="reading-group">
          <div className="panel reading-group-head">
            <LangPicker
              label={m.lang}
              value={lang}
              onChange={(l) => {
                setLang(l)
                setTargets([])
                updateSettings({ lastLang: l })
              }}
            />
          </div>
          {items.map((d, i) => (
            <article key={i} className="panel reading-question">
              <div className="row spread">
                <strong>{m.nth(i + 1)}</strong>
                {items.length > 1 && (
                  <button type="button" className="icon-button" aria-label={m.removeQuestion(i + 1)} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                    <Icon name="trash" size={14} />
                  </button>
                )}
              </div>
              <label className="field">
                <span className="field-label">{m.situation}</span>
                <input lang={lang} value={d.prompt} placeholder={m.situationHint} onChange={(e) => updateItem(i, { prompt: e.target.value })} />
              </label>
              <label className="field">
                <span className="field-label">{m.chunks}</span>
                <input lang={lang} value={d.answer} placeholder={m.chunksHint} onChange={(e) => updateItem(i, { answer: e.target.value })} />
              </label>
              <label className="field">
                <span className="field-label">{m.explanation}</span>
                <input value={d.explanation} onChange={(e) => updateItem(i, { explanation: e.target.value })} />
              </label>
            </article>
          ))}
          <button type="button" className="reading-add-question" onClick={() => setItems([...items, emptyBuild()])}>
            <Icon name="plus" size={14} /> {m.addQuestion}
          </button>
        </section>
      )}

      {!building && (
      <section className="panel reading-group">
        <div className="row spread">
          <h3>{m.passageGroup}</h3>
          <div className="segmented">
            {(['new', 'old'] as const).map((s) => (
              <button key={s} type="button" className={source === s ? 'active' : ''} onClick={() => setSource(s)}>
                {s === 'new' ? m.newPassage : m.oldPassage}
              </button>
            ))}
          </div>
        </div>
        <LangPicker
          label={m.lang}
          value={lang}
          onChange={(l) => {
            setLang(l)
            setPassageId(undefined)
            setTargets([])
            updateSettings({ lastLang: l })
          }}
        />
        {source === 'old' &&
          (usable.length ? (
            <div className="field">
              <span className="field-label">{m.pickPassage}</span>
              <Select ariaLabel={m.pickPassage} value={passageId ?? ''} options={[{ value: '', label: '—' }, ...usable.map((p) => ({ value: p.id, label: p.title }))]} onChange={pickExisting} />
            </div>
          ) : (
            <p className="muted small">{m.noPassages}</p>
          ))}
        {source === 'old' && existing && !cloze && (
          <div className="reading-existing" lang={existing.lang}>
            <strong>{existing.title}</strong>
            <p>{existing.body.length > 280 ? `${existing.body.slice(0, 280)}…` : existing.body}</p>
          </div>
        )}
        {(source === 'new' || cloze) && (
          <>
            <label className="field">
              <span className="field-label">{m.title}</span>
              <input lang={lang} value={title} placeholder={m.titleHint} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">{cloze ? `${m.clozeBody}${blankCount ? `（${blankCount}）` : ''}` : m.body}</span>
              <textarea rows={cloze ? 8 : 6} lang={lang} value={body} placeholder={cloze ? m.clozeHint : m.bodyHint(languageName(lang))} onChange={(e) => setBody(e.target.value)} />
            </label>
          </>
        )}
        {cloze && (
          <>
            <label className="field">
              <span className="field-label">{m.decoys}</span>
              <input lang={lang} value={decoys} placeholder={m.decoysHint} onChange={(e) => setDecoys(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">{m.explanation}</span>
              <input value={explanation} onChange={(e) => setExplanation(e.target.value)} />
            </label>
          </>
        )}
      </section>
      )}

      {!cloze && !building && (
        <section className="reading-group">
          <h3 className="reading-group-title">{m.questionGroup}</h3>
          {drafts.map((d, i) => (
            <article key={i} className="panel reading-question">
              <div className="row spread">
                <strong>{m.nth(i + 1)}</strong>
                <div className="row">
                  <Select
                    ariaLabel={m.type}
                    className="reading-type"
                    value={d.type}
                    options={(['mcq', 'multi_select', 'fill_in_blank', 'transform'] as const).map((t) => ({ value: t, label: m.types[t] }))}
                    onChange={(v) => update(i, { type: v as QuestionType, correct: [0] })}
                  />
                  {drafts.length > 1 && (
                    <button type="button" className="icon-button" aria-label={m.removeQuestion(i + 1)} onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}>
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </div>
              </div>
              <label className="field">
                <span className="field-label">{d.type === 'fill_in_blank' ? m.blankPrompt : m.prompt}</span>
                <input lang={lang} value={d.prompt} onChange={(e) => update(i, { prompt: e.target.value })} />
              </label>
              {(d.type === 'mcq' || d.type === 'multi_select') && (
                <div className="field">
                  <span className="field-label">{m.options}</span>
                  {d.options.map((o, oi) => (
                    <div key={oi} className="reading-option">
                      <input
                        type={d.type === 'mcq' ? 'radio' : 'checkbox'}
                        name={`correct-${i}`}
                        aria-label={m.isCorrect(oi + 1)}
                        checked={d.correct.includes(oi)}
                        onChange={(e) =>
                          update(i, {
                            correct: d.type === 'mcq' ? [oi] : e.target.checked ? [...d.correct, oi].sort() : d.correct.filter((x) => x !== oi),
                          })
                        }
                      />
                      <input lang={lang} aria-label={m.option(oi + 1)} value={o} onChange={(e) => update(i, { options: d.options.map((x, j) => (j === oi ? e.target.value : x)) })} />
                      {d.options.length > 2 && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={m.removeOption(oi + 1)}
                          onClick={() =>
                            update(i, {
                              options: d.options.filter((_, j) => j !== oi),
                              correct: d.correct.filter((x) => x !== oi).map((x) => (x > oi ? x - 1 : x)),
                            })
                          }
                        >
                          <Icon name="close" size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                  <button type="button" className="link small reading-add-option" onClick={() => update(i, { options: [...d.options, ''] })}>
                    {m.addOption}
                  </button>
                </div>
              )}
              {d.type === 'transform' && (
                <label className="field">
                  <span className="field-label">{m.answer}</span>
                  <input lang={lang} value={d.answer} onChange={(e) => update(i, { answer: e.target.value })} />
                </label>
              )}
              <label className="field">
                <span className="field-label">{m.explanation}</span>
                <input value={d.explanation} onChange={(e) => update(i, { explanation: e.target.value })} />
              </label>
            </article>
          ))}
          <button type="button" className="reading-add-question" onClick={() => setDrafts([...drafts, emptyDraft(drafts[drafts.length - 1]?.type)])}>
            <Icon name="plus" size={14} /> {m.addQuestion}
          </button>
        </section>
      )}


      {error && <p className="error-text pre-line">{error}</p>}
      {notice && <p className="muted small">{notice}</p>}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            const set = report(build())
            if (set) onTry(set)
          }}
        >
          {m.tryFirst}
        </button>
        <button type="button" disabled={busy} onClick={() => void save()}>
          {m.save}
        </button>
      </div>
    </div>
  )
}
