import { useRef, useState } from 'react'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { QUESTION_TYPES, type Question } from '../../shared/model.ts'
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../shared/questionBridge.ts'
import { emptyQuestionDraft, type QuestionEditDraft, type QuestionEditResult } from '../../shared/questionEdit.ts'
import { ApiError } from '../api.ts'
import { useMessages } from '../i18n.ts'
import { GRAMMAR_ENABLED } from '../features.ts'
import type { Settings } from '../settings.ts'
import { GrammarPicker } from './GrammarPicker.tsx'
import { PassagePicker } from './PassagePicker.tsx'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { QuestionPreview } from './QuestionPreview.tsx'
import { WordSensePicker } from './WordSensePicker.tsx'

const M = defineMessages({
  'zh-Hant': {
    types: '題型',
    blankClue: (lang: string) => `必要線索（${lang}，直接顯示在題幹上方）`,
    blankClueHint: '例：填入及物動詞：帶動、促使眾人行動',
    instructionField: (lang: string) => `作答說明（${lang}，選填）`,
    instructionHint: '例：改成否定句',
    extraHint: (lang: string) => `額外提示（${lang}，選填，按「提示」才顯示）`,
    hintField: (lang: string) => `提示（${lang}，選填，按「提示」才顯示）`,
    hintHint: '例：搭配用法、詞性或構詞提醒',
    promptField: (transform: boolean, lang: string) => `${transform ? '原句' : '題目'}（${lang}）`,
    promptLabel: '題目',
    blank: '把選取的文字挖空',
    selectFirst: '先在句子裡選取要挖空的文字',
    blankHint: '例：Saya {{makan}} nasi.',
    blankTip: '用 {{答案}} 標記空格；多個可接受寫法用 | 分隔（例：{{berlapang dada|lapang hati}}）。',
    optionsMulti: '選項（勾選所有正確答案，可複選）',
    optionsOne: '選項（點圓圈標出正確答案）',
    isCorrect: (n: number) => `第 ${n} 個選項是正確答案`,
    option: (n: number) => `選項 ${n}`,
    removeOption: (n: number) => `刪除選項 ${n}`,
    addOption: '＋ 新增選項',
    answerField: (lang: string) => `答案（${lang}，多個答案用 | 分隔）`,
    explanationField: (lang: string) => `解析（${lang}，選填）`,
    testedWords: (lang: string) => `重點單字（${lang}，選填，原形）`,
    testedWordsHint: '例：答案是 went 就填 go；好幾個用逗號分隔',
    preview: '預覽',
    cancel: '取消',
  },
  en: {
    types: 'Question type',
    blankClue: (lang: string) => `Required clue (${lang}, shown above the sentence)`,
    blankClueHint: 'e.g. Transitive verb: to motivate people to act',
    instructionField: (lang: string) => `Instructions (${lang}, optional)`,
    instructionHint: 'e.g. Make it negative',
    extraHint: (lang: string) => `Extra hint (${lang}, optional, shown on demand)`,
    hintField: (lang: string) => `Hint (${lang}, optional, shown on demand)`,
    hintHint: 'e.g. collocation, part of speech, or morphology note',
    promptField: (transform: boolean, lang: string) => `${transform ? 'Original sentence' : 'Question'} (${lang})`,
    promptLabel: 'Question',
    blank: 'Blank out selection',
    selectFirst: 'Select the text to blank out first',
    blankHint: 'e.g. Saya {{makan}} nasi.',
    blankTip: 'Wrap blanks in {{answer}}; separate multiple accepted forms with | (e.g. {{berlapang dada|lapang hati}}).',
    optionsMulti: 'Options (tick every correct answer)',
    optionsOne: 'Options (select the correct answer)',
    isCorrect: (n: number) => `Option ${n} is correct`,
    option: (n: number) => `Option ${n}`,
    removeOption: (n: number) => `Remove option ${n}`,
    addOption: '+ Add option',
    answerField: (lang: string) => `Answer (${lang}, separate alternatives with |)`,
    explanationField: (lang: string) => `Explanation (${lang}, optional)`,
    testedWords: (lang: string) => `Tested word (${lang}, optional, base form)`,
    testedWordsHint: 'e.g. go when the answer is went; separate several with commas',
    preview: 'Preview',
    cancel: 'Cancel',
  },
})

interface Props {
  lang: string
  graph: ContentGraph
  settings: Settings
  initialDraft: QuestionEditDraft
  /** 把草稿轉成驗證過的 Question（新增與編輯各自提供）；預覽與送出共用 */
  build: (draft: QuestionEditDraft) => QuestionEditResult
  /** 送出已驗證的題目（可能非同步寫入 API） */
  onSubmit: (question: Question) => Promise<void> | void
  submitLabel: string
  submittingLabel?: string
  /** 取消按鈕（編輯視窗用） */
  onCancel?: () => void
  /** 送出成功後清空表單，並保留目前題型（手動新增用） */
  resetOnSubmit?: boolean
  /** 送出成功後的狀態訊息 */
  submittedMessage?: string
  /** 讓外層視窗知道預覽開關或忙碌狀態（避免按 Escape 誤關外層） */
  onStateChange?: (state: { busy: boolean; previewOpen: boolean }) => void
  /** 在表單裡新增文章後重新讀取內容 */
  onContentChange: () => Promise<void>
}

/** 單題表單（手動新增與題庫編輯共用）：含四種題型、挖空、多選目標詞彙與完整卡片預覽。 */
export function QuestionForm({
  lang,
  graph,
  settings,
  initialDraft,
  build,
  onSubmit,
  submitLabel,
  submittingLabel,
  onCancel,
  resetOnSubmit = false,
  submittedMessage,
  onStateChange,
  onContentChange,
}: Props) {
  const m = useMessages(M)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const [draft, setDraft] = useState<QuestionEditDraft>(() => initialDraft)
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [error, setError] = useState<string>()
  const [message, setMessage] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Question>()
  const promptRef = useRef<HTMLTextAreaElement>(null)

  const sysName = languageName(settings.systemLang)
  const langName = languageName(lang)
  const isChoice = draft.type === 'mcq' || draft.type === 'multi_select'

  const patch = (next: Partial<QuestionEditDraft>) => setDraft((cur) => ({ ...cur, ...next }))

  function setPreviewOpen(q: Question | undefined) {
    setPreview(q)
    onStateChange?.({ busy, previewOpen: Boolean(q) })
  }

  function switchType(type: QuestionType) {
    setDraft((cur) => {
      const next: QuestionEditDraft = { ...cur, type }
      if ((type === 'mcq' || type === 'multi_select') && cur.options.length < 2) {
        next.options = ['', '', '', '']
      }
      if (type === 'mcq' && !next.options.includes(next.answer)) {
        next.answer = next.options.find((o) => o.trim()) ?? ''
      }
      return next
    })
  }

  function blankSelection() {
    const el = promptRef.current
    if (!el || el.selectionStart === el.selectionEnd) {
      setMessage(m.selectFirst)
      return
    }
    const selected = draft.prompt.slice(el.selectionStart, el.selectionEnd)
    if (selected.includes('{{') || selected.includes('}}')) return
    const nextPrompt = draft.prompt.slice(0, el.selectionStart) + `{{${selected.trim()}}}` + draft.prompt.slice(el.selectionEnd)
    patch({ prompt: nextPrompt })
    setMessage(undefined)
  }

  function updateOption(index: number, value: string) {
    setDraft((cur) => {
      const prevValue = cur.options[index]
      const options = cur.options.map((o, i) => (i === index ? value : o))
      const answer = cur.type === 'mcq' && cur.answer === prevValue ? value : cur.answer
      const answers = cur.type === 'multi_select' ? cur.answers.map((a) => (a === prevValue ? value : a)) : cur.answers
      return { ...cur, options, answer, answers }
    })
  }

  function removeOption(index: number) {
    setDraft((cur) => {
      const removed = cur.options[index]
      const options = cur.options.filter((_, i) => i !== index)
      const answer = cur.answer === removed ? (options[0] ?? '') : cur.answer
      const answers = cur.answers.filter((a) => a !== removed)
      return { ...cur, options, answer, answers }
    })
  }

  function openPreview() {
    const result = build(draft)
    if (!result.ok) {
      setIssues(result.issues)
      setError(undefined)
      setMessage(undefined)
      return
    }
    setIssues([])
    setError(undefined)
    setPreviewOpen(result.question)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const result = build(draft)
    if (!result.ok) {
      setIssues(result.issues)
      setError(undefined)
      setMessage(undefined)
      return
    }
    setBusy(true)
    onStateChange?.({ busy: true, previewOpen: Boolean(preview) })
    setIssues([])
    setError(undefined)
    try {
      await onSubmit(result.question)
      if (resetOnSubmit) {
        setDraft((cur) => emptyQuestionDraft(cur.type))
      }
      if (submittedMessage) setMessage(submittedMessage)
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
        setIssues(err.issues)
      } else {
        setError(String(err))
      }
    } finally {
      setBusy(false)
      onStateChange?.({ busy: false, previewOpen: Boolean(preview) })
    }
  }

  return (
    <form className="manual-composer" onSubmit={submit}>
      <div className="pills" role="radiogroup" aria-label={m.types}>
        {QUESTION_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={draft.type === t}
            className={draft.type === t ? 'pill active' : 'pill'}
            onClick={() => switchType(t)}
          >
            {typeLabels[t]}
          </button>
        ))}
      </div>

      {!isChoice && (
        <label className="field">
          <span className="field-label">{draft.type === 'fill_in_blank' ? m.blankClue(sysName) : m.instructionField(sysName)}</span>
          <input
            value={draft.instruction}
            placeholder={draft.type === 'fill_in_blank' ? m.blankClueHint : m.instructionHint}
            onChange={(e) => patch({ instruction: e.target.value })}
          />
        </label>
      )}

      <label className="field">
        <span className="field-label">{isChoice ? m.hintField(sysName) : m.extraHint(sysName)}</span>
        <input value={draft.hint} placeholder={m.hintHint} onChange={(e) => patch({ hint: e.target.value })} />
      </label>

      <div className="field">
        <span className="field-label">
          {m.promptField(draft.type === 'transform', langName)}
          {draft.type === 'fill_in_blank' && (
            <button type="button" className="link small" onMouseDown={(e) => e.preventDefault()} onClick={blankSelection}>
              {m.blank}
            </button>
          )}
        </span>
        <textarea
          ref={promptRef}
          rows={3}
          lang={lang}
          required
          aria-label={m.promptLabel}
          placeholder={draft.type === 'fill_in_blank' ? m.blankHint : ''}
          value={draft.prompt}
          onChange={(e) => patch({ prompt: e.target.value })}
        />
        {draft.type === 'fill_in_blank' && <p className="muted small">{m.blankTip}</p>}
      </div>

      {isChoice && (
        <fieldset className="field mcq-options">
          <legend className="field-label">{draft.type === 'multi_select' ? m.optionsMulti : m.optionsOne}</legend>
          {draft.options.map((opt, i) => (
            <div key={i} className="mcq-option">
              {draft.type === 'multi_select' ? (
                <input
                  type="checkbox"
                  checked={Boolean(opt.trim()) && draft.answers.includes(opt)}
                  onChange={() =>
                    patch({
                      answers: draft.answers.includes(opt) ? draft.answers.filter((a) => a !== opt) : [...draft.answers, opt],
                    })
                  }
                  aria-label={m.isCorrect(i + 1)}
                />
              ) : (
                <input
                  type="radio"
                  name="question-form-correct"
                  checked={Boolean(opt.trim()) && draft.answer === opt}
                  onChange={() => patch({ answer: opt })}
                  aria-label={m.isCorrect(i + 1)}
                />
              )}
              <input
                lang={lang}
                value={opt}
                aria-label={m.option(i + 1)}
                onChange={(e) => updateOption(i, e.target.value)}
              />
              {draft.options.length > 2 && (
                <button type="button" className="icon-button" aria-label={m.removeOption(i + 1)} onClick={() => removeOption(i)}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          ))}
          {draft.options.length < 6 && (
            <button type="button" className="link small" onClick={() => patch({ options: [...draft.options, ''] })}>
              {m.addOption}
            </button>
          )}
        </fieldset>
      )}

      {draft.type === 'transform' && (
        <label className="field">
          <span className="field-label">{m.answerField(langName)}</span>
          <input lang={lang} required value={draft.answer} onChange={(e) => patch({ answer: e.target.value })} />
        </label>
      )}

      <label className="field">
        <span className="field-label">{m.explanationField(sysName)}</span>
        <textarea rows={2} value={draft.explanation} onChange={(e) => patch({ explanation: e.target.value })} />
      </label>

      <label className="field">
        <span className="field-label">{m.testedWords(langName)}</span>
        <input lang={lang} value={draft.testedWords} placeholder={m.testedWordsHint} onChange={(e) => patch({ testedWords: e.target.value })} />
      </label>

      <WordSensePicker
        graph={graph}
        settings={settings}
        lang={lang}
        selected={draft.senseIds}
        onChange={(senseIds) => patch({ senseIds })}
      />

      {GRAMMAR_ENABLED && <GrammarPicker graph={graph} lang={lang} systemLang={settings.systemLang} selected={draft.grammarIds} onChange={(grammarIds) => patch({ grammarIds })} />}

      <PassagePicker graph={graph} lang={lang} selected={draft.passageIds} onChange={(passageIds) => patch({ passageIds })} onContentChange={onContentChange} />

      {error && <p className="error-text">{error}</p>}
      {message && (
        <p className="message" role="status">
          {message}
        </p>
      )}
      <IssueList issues={issues} />

      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? (submittingLabel ?? submitLabel) : submitLabel}
        </button>
        <button type="button" className="ghost-button" disabled={busy} onClick={openPreview}>
          <Icon name="eye" size={16} /> {m.preview}
        </button>
        {onCancel && (
          <button type="button" className="ghost-button" disabled={busy} onClick={onCancel}>
            {m.cancel}
          </button>
        )}
      </div>

      {preview && <QuestionPreview question={preview} graph={graph} systemLang={settings.systemLang} onClose={() => setPreviewOpen(undefined)} />}
    </form>
  )
}
