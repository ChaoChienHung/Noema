import type { ContentGraph } from '../shared/graph.ts'
import type { Concept } from '../shared/model.ts'
import type { Settings } from './settings.ts'

/** 概念的顯示名稱：優先用學習語言的詞，其次系統語言，最後用 gloss。 */
export function conceptLabel(graph: ContentGraph, concept: Concept, settings: Settings): string {
  for (const lang of [settings.learnLang, settings.systemLang]) {
    const words = graph.wordsFor(concept.id, lang)
    if (words.length) return words.map((w) => w.lexeme.form).join(' / ')
  }
  return concept.gloss
}
