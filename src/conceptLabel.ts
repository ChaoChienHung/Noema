import type { ContentGraph } from '../shared/graph.ts'
import type { Concept } from '../shared/model.ts'
import type { Settings } from './settings.ts'

const forms = (graph: ContentGraph, conceptId: string, lang?: string) =>
  graph
    .wordsFor(conceptId, lang)
    .map((w) => w.lexeme.form)
    .join(' / ')

/**
 * 概念的顯示名稱。概念本身只是錨點，名稱一律從連到它的詞來：
 * 學習語言的詞 → 系統語言的詞 → 任何語言的詞 → gloss。
 */
export function conceptLabel(graph: ContentGraph, concept: Concept, settings: Settings): string {
  return (
    forms(graph, concept.id, settings.learnLang) ||
    forms(graph, concept.id, settings.systemLang) ||
    forms(graph, concept.id) ||
    concept.gloss ||
    '（還沒有詞）'
  )
}

/**
 * 顯示名稱下面的那一行小字：系統語言的詞。單語模式或沒有系統語言的詞時留空，
 * 不拿其他語言補，避免語言一多就變雜。
 */
export function conceptSubtitle(graph: ContentGraph, concept: Concept, settings: Settings): string {
  if (settings.systemLang === settings.learnLang || !graph.wordsFor(concept.id, settings.learnLang).length) return ''
  return forms(graph, concept.id, settings.systemLang)
}

/** 一詞多義時用來區分意思：同一個詞的其他意思要用系統語言的詞（或 gloss）才分得出來。 */
export function meaningLabel(graph: ContentGraph, concept: Concept, settings: Settings): string {
  return forms(graph, concept.id, settings.systemLang) || concept.gloss || conceptLabel(graph, concept, settings)
}
