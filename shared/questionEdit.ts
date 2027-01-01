/**
 * 編輯既有題目：把表單草稿套回原題目並用 questionSchema 驗證。
 * 保留原本的 id、lang、source、tags、passageId、episodeId、difficulty，
 * 以及其他系統語言的說明文字（透過 withQuestionText）。
 */
import type { ValidationIssue } from './exchange.ts'
import { questionSchema, type Question } from './model.ts'
import type { QuestionType } from './questionBridge.ts'
import { splitTestedWords } from './testedWords.ts'
import { questionTextIn, withQuestionText } from './questionText.ts'
import { grammarIdsOf, passageIdsOf, senseIdsOf, withGrammarIds, withPassageIds, withSenseIds } from './questionLinks.ts'

export interface QuestionEditDraft {
  type: QuestionType
  prompt: string
  /** 填空題＝必要線索（直接顯示）；改寫題＝作答說明；選擇／多選不用 */
  instruction: string
  /** 額外提示（作答時按「提示」才顯示） */
  hint: string
  /** 選擇／多選題的選項 */
  options: string[]
  /** 單選題的正確選項索引，或改寫題的答案文字 */
  answer: string
  /** 多選題的所有正確選項 */
  answers: string[]
  explanation: string
  senseIds: string[]
  /** 這一題考的文法點 */
  grammarIds: string[]
  /** 這一題考的文章（不是作答時顯示的 passageId） */
  passageIds: string[]
  /** 重點單字，好幾個用逗號或頓號分隔 */
  testedWords: string
}

/** 建立手動新增題目的空白草稿。 */
export function emptyQuestionDraft(type: QuestionType = 'fill_in_blank'): QuestionEditDraft {
  return {
    type,
    prompt: '',
    instruction: '',
    hint: '',
    options: ['', '', '', ''],
    answer: '',
    answers: [],
    explanation: '',
    senseIds: [],
    grammarIds: [],
    passageIds: [],
    testedWords: '',
  }
}

/** 把表單草稿轉成手動新增用的原始物件（交給 parseQuestionReply 產生 ID 並驗證）。 */
export function draftToNewQuestionInput(draft: QuestionEditDraft): Record<string, unknown> {
  const { type } = draft
  const isChoice = type === 'mcq' || type === 'multi_select'
  const cleanedOptions = draft.options.map((o) => o.trim()).filter(Boolean)
  const allowed = new Set(cleanedOptions)
  return {
    type,
    prompt: draft.prompt.trim(),
    ...(!isChoice && draft.instruction.trim() ? { instruction: draft.instruction.trim() } : {}),
    ...(draft.hint.trim() ? { hint: draft.hint.trim() } : {}),
    ...(draft.explanation.trim() ? { explanation: draft.explanation.trim() } : {}),
    ...(type === 'mcq' ? { options: cleanedOptions, answer: draft.answer.trim() } : {}),
    ...(type === 'multi_select'
      ? { options: cleanedOptions, answers: draft.answers.map((a) => a.trim()).filter((a) => allowed.has(a)) }
      : {}),
    ...(type === 'transform' ? { answer: draft.answer.trim() } : {}),
    senseIds: [...new Set(draft.senseIds.map((id) => id.trim()).filter(Boolean))],
    testedWords: splitTestedWords(draft.testedWords),
  }
}

/** 從既有題目產生表單初始草稿（依目前系統語言取出對應說明文字）。 */
export function draftFromQuestion(q: Question, systemLang: string): QuestionEditDraft {
  const instructionText = questionTextIn(q, 'instruction', systemLang) ?? ''
  const hintText = questionTextIn(q, 'hint', systemLang) ?? ''
  const isChoice = q.type === 'mcq' || q.type === 'multi_select'
  const options = isChoice ? (q.options?.length ? [...q.options] : ['', '', '', '']) : ['', '', '', '']
  return {
    type: q.type,
    prompt: q.prompt,
    instruction: isChoice ? '' : instructionText,
    // 舊的選擇／多選題若把提示寫在 instruction，編輯時帶進 hint 欄位
    hint: isChoice ? hintText || instructionText : hintText,
    options,
    answer: q.answer ?? '',
    answers: [...(q.answers ?? [])],
    explanation: questionTextIn(q, 'explanation', systemLang) ?? '',
    senseIds: senseIdsOf(q),
    grammarIds: grammarIdsOf(q),
    passageIds: passageIdsOf(q),
    testedWords: (q.testedWords ?? []).join('、'),
  }
}

export type QuestionEditResult =
  | { ok: true; question: Question }
  | { ok: false; issues: ValidationIssue[] }

/** 把編輯草稿套回既有題目，回傳通過 schema 驗證的新 Question（不改動原物件）。 */
export function applyQuestionEdit(original: Question, draft: QuestionEditDraft, systemLang: string): QuestionEditResult {
  const { type } = draft
  let next: Question = {
    ...withPassageIds(withGrammarIds(withSenseIds(original, draft.senseIds.map((id) => id.trim()).filter(Boolean)), draft.grammarIds), draft.passageIds),
    type,
    prompt: draft.prompt.trim(),
    testedWords: splitTestedWords(draft.testedWords),
  }

  const isChoice = type === 'mcq' || type === 'multi_select'
  next = withQuestionText(next, 'instruction', systemLang, isChoice ? '' : draft.instruction)
  next = withQuestionText(next, 'hint', systemLang, draft.hint)
  next = withQuestionText(next, 'explanation', systemLang, draft.explanation)

  const cleanedOptions = draft.options.map((o) => o.trim()).filter(Boolean)
  if (type === 'mcq') {
    next = { ...next, options: cleanedOptions, answer: draft.answer.trim() }
    delete next.answers
  } else if (type === 'multi_select') {
    const allowed = new Set(cleanedOptions)
    next = {
      ...next,
      options: cleanedOptions,
      answers: draft.answers.map((a) => a.trim()).filter((a) => allowed.has(a)),
    }
    delete next.answer
  } else if (type === 'transform') {
    next = { ...next, answer: draft.answer.trim() }
    delete next.options
    delete next.answers
  } else {
    // fill_in_blank：保留克漏字原本的詞庫 options（若原本也是填空題）
    if (original.type !== 'fill_in_blank') delete next.options
    delete next.answer
    delete next.answers
  }

  const parsed = questionSchema.safeParse(next)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    }
  }
  return { ok: true, question: parsed.data }
}
