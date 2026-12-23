/**
 * 補充用法的關係（同義、反義、容易混淆、翻譯）：AI 只給詞，這裡接到卡庫裡已有的詞，沒有的建成未註冊的詞。
 * 同一個寫法有好幾個意思時猜不出要接哪一個，先連上並標「待確認」，由使用者到那個詞的卡上選。
 * 全部組成一份 Draft，和補上的用法、例句一起送 /api/import。
 */
import type { SenseEnrichment } from '../shared/enrichBridge.ts'
import type { ContentGraph, RelationKind } from '../shared/graph.ts'
import { emptyDraft, relate, resolveTarget, type Draft } from './wordDraft.ts'

export interface EnrichLink {
  senseId: string
  kind: RelationKind
  lang: string
  form: string
  /** 卡庫裡已有的詞義；沒有時是新建的未註冊詞 */
  existing?: string
  /** 同寫法有好幾個意思：待確認 */
  ambiguous?: boolean
}

/** 這個詞義要加的關係（已經連上的、連到自己的不列） */
export function enrichLinks(graph: ContentGraph, item: SenseEnrichment, systemLang: string): EnrichLink[] {
  const word = graph.word(item.senseId)
  if (!word) return []
  const lang = word.lexeme.lang
  const groups: [RelationKind, string[] | undefined, string][] = [
    ['translation', lang === systemLang ? [] : item.translations, systemLang],
    ['synonym', item.synonyms, lang],
    ['family', item.family, lang],
    ['antonym', item.antonyms, lang],
    ['contrast', item.contrasts, lang],
  ]
  const links: EnrichLink[] = []
  for (const [kind, forms = [], targetLang] of groups) {
    for (const form of forms) {
      if (targetLang === lang && form.trim().toLowerCase() === word.lexeme.form.trim().toLowerCase()) continue
      const exact = graph.lexemesByForm(targetLang, form).flatMap((lexeme) => graph.sensesOf(lexeme.id).map((sense) => ({ lexeme, sense })))
      if (exact.some((w) => graph.hasRelation(item.senseId, kind, w.sense.id))) continue
      if (exact.length > 1) links.push({ senseId: item.senseId, kind, lang: targetLang, form, ambiguous: true })
      else links.push({ senseId: item.senseId, kind, lang: targetLang, form, existing: exact[0]?.sense.id })
    }
  }
  return links
}

/** 把要加的關係組成 Draft；有好幾個意思的寫法接成待確認 */
export function enrichRelationsDraft(graph: ContentGraph, links: readonly EnrichLink[]): Draft {
  const draft = emptyDraft()
  for (const link of links) {
    const to = link.existing ?? resolveTarget(graph, draft, { kind: link.ambiguous ? 'unsure' : 'new', lang: link.lang, form: link.form }, 'ai')
    if (to) relate(graph, draft, link.senseId, link.kind, to)
  }
  return draft
}
