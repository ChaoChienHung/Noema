import { useMemo, useState } from 'react'
import type { ContentGraph } from '../shared/graph.ts'
import type { Target } from './wordDraft.ts'

/** 使用者選了「新的意思」 */
export const NEW_SENSE = '__new__'

/**
 * 輸入翻譯時對到的詞義：沒有就新增一個已鎖定的詞（回傳 new），只有一個意思就直接接上，
 * 有好幾個意思時要使用者選（還沒選時 target 是 undefined）。
 */
export function useTranslationTarget(graph: ContentGraph, lang: string, text: string) {
  const [chosen, setChosen] = useState<string>()
  const candidates = useMemo(
    () => graph.lexemesByForm(lang, text).flatMap((l) => graph.sensesOf(l.id).map((sense) => ({ lexeme: l, sense }))),
    [graph, lang, text],
  )
  let target: Target | undefined
  if (!text.trim()) target = undefined
  else if (chosen === NEW_SENSE) target = { kind: 'new', lang, form: text.trim() }
  else if (chosen && candidates.some((c) => c.sense.id === chosen)) target = { kind: 'existing', senseId: chosen }
  else if (candidates.length === 1) target = { kind: 'existing', senseId: candidates[0].sense.id }
  else if (!candidates.length) target = { kind: 'new', lang, form: text.trim() }
  return { candidates, chosen, setChosen, target, ambiguous: candidates.length > 1 && !target }
}
