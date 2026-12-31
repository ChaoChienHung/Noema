/**
 * AI 新增單字的預覽與寫入：把解析好的 AiCard 對到卡庫（shared/cardBridge.ts 的 matchForm），
 * 讓使用者逐張、逐條關係決定，最後組成一份 Draft 送 /api/import（不另開寫入入口）。
 * 規則見 docs/design/card-library-design.md〈AI 新增單字〉：
 * - 同一批裡有的詞 → 預設連到這批的卡；
 * - 卡庫完全同字、只有一個意思 → 預設連過去；多個意思 → 使用者可以選，沒選就先連上、標「待確認」；
 * - 寫法相近或沒有 → 預設新增（新增的另一端是沒有定義、已鎖定的卡）。
 */
import { parseExchangeFile } from '../shared/exchange.ts'
import { matchForm, type AiCard, type FormMatch } from '../shared/cardBridge.ts'
import { ContentGraph, type RelationKind } from '../shared/graph.ts'
import { normalizeForm } from '../shared/similarForms.ts'
import { addSense, emptyDraft, exampleOf, relate, resolveTarget, toExchangeFile, type Draft } from './wordDraft.ts'

/** 一條關係的另一端要接到哪裡 */
export type LinkChoice =
  | { kind: 'existing'; senseId: string }
  | { kind: 'batch'; index: number }
  | { kind: 'new' }
  /** 卡庫有好幾個同字的意思，還沒選：待確認 */
  | { kind: 'unsure' }
  | { kind: 'skip' }

export interface BatchLink {
  kind: RelationKind
  lang: string
  form: string
  choice: LinkChoice
}

export interface BatchItem {
  card: AiCard
  accepted: boolean
  links: BatchLink[]
}

/** 同一批裡寫法相同的卡（第一張） */
export function batchIndexOf(cards: AiCard[], lang: string, cardLang: string, form: string, self: number): number {
  if (lang !== cardLang) return -1
  const key = normalizeForm(form)
  return cards.findIndex((c, i) => i !== self && normalizeForm(c.form) === key)
}

/** 依比對結果給預設的連法 */
export function defaultChoice(match: FormMatch, batchIndex: number): LinkChoice {
  if (batchIndex >= 0) return { kind: 'batch', index: batchIndex }
  if (match.exact.length === 1) return { kind: 'existing', senseId: match.exact[0].sense.id }
  if (match.exact.length > 1) return { kind: 'unsure' }
  return { kind: 'new' }
}

export function planBatch(graph: ContentGraph, cards: AiCard[], cardLang: string): BatchItem[] {
  return cards.map((card, i) => {
    const same = (kind: RelationKind, forms: string[]) => forms.map((form) => ({ kind, lang: cardLang, form }))
    const raw = [
      ...card.translations.map((t) => ({ kind: 'translation' as const, lang: t.lang, form: t.form })),
      ...same('synonym', card.synonyms),
      ...same('family', card.family),
      ...same('antonym', card.antonyms),
      ...same('contrast', card.contrasts),
    ]
    const links = raw.map((l) => ({
      ...l,
      choice: defaultChoice(matchForm(graph, l.lang, l.form), batchIndexOf(cards, l.lang, cardLang, l.form, i)),
    }))
    return { card, accepted: true, links }
  })
}

export interface BatchDraft {
  draft: Draft
  /** 每張收下的卡（依 items 的順序）對應的新詞義 ID */
  senseIds: (string | undefined)[]
  /** 新增的另一端（沒有定義、已鎖定的卡）幾張 */
  placeholders: number
  /** 待確認的關係（另一端有好幾個意思，還沒選） */
  unsure: number
  /** 因為連到沒收下的卡而略過的關係 */
  skipped: number
}

/** 組成一份 Draft：先建所有收下的卡，再接關係（這樣才連得到同一批後面的卡）。 */
export function buildBatchDraft(graph: ContentGraph, items: BatchItem[], cardLang: string, systemLang: string): BatchDraft {
  const draft = emptyDraft()
  const mono = cardLang === systemLang
  const senseIds = items.map((item) => {
    if (!item.accepted) return undefined
    const c = item.card
    const [first, ...rest] = c.examples
    const translationOf = (e?: { text: string; translation?: string }) => (e?.translation && !mono ? { [systemLang]: e.translation } : {})
    const collocations = (c.collocations ?? []).map((col) => col.trim()).filter(Boolean)
    const id = addSense(graph, draft, cardLang, c.form, {
      pronunciation: c.pronunciation,
      etymology: c.etymology,
      partOfSpeech: c.partOfSpeech,
      register: c.register,
      collocations,
      definitions: { [systemLang]: c.definition, ...(c.originalDefinition && !mono ? { [cardLang]: c.originalDefinition } : {}) },
      notes: c.note ? { [systemLang]: c.note } : {},
      example: first?.text,
      exampleTranslations: translationOf(first),
      source: 'ai',
    })
    const sense = draft.senses.find((s) => s.id === id)
    if (sense) for (const e of rest) sense.examples.push(exampleOf(e.text, translationOf(e)))
    return id
  })
  let placeholders = 0
  let unsure = 0
  let skipped = 0
  // 同一個寫法只新增一次（例：兩張卡都說同義詞是同一個新詞）
  const created = new Map<string, string | undefined>()
  items.forEach((item, i) => {
    const from = senseIds[i]
    if (!from) return
    for (const link of item.links) {
      const c = link.choice
      let to: string | undefined
      if (c.kind === 'existing') to = c.senseId
      else if (c.kind === 'batch') to = senseIds[c.index]
      else if (c.kind === 'new') {
        const key = `${link.lang}\u0000${normalizeForm(link.form)}`
        if (!created.has(key)) {
          created.set(key, resolveTarget(graph, draft, { kind: 'new', lang: link.lang, form: link.form }, 'ai'))
          placeholders++
        }
        to = created.get(key)
      }
      else if (c.kind === 'unsure') {
        to = resolveTarget(graph, draft, { kind: 'unsure', lang: link.lang, form: link.form }, 'ai')
        if (to) unsure++
      }
      if (c.kind === 'skip') continue
      if (!to) {
        skipped++
        continue
      }
      relate(graph, draft, from, link.kind, to)
    }
  })
  return { draft, senseIds, placeholders, unsure, skipped }
}

export interface BatchPreview {
  graph: ContentGraph
  /** 每張卡（依 items 的順序，沒收下的也有）在 graph 裡的詞義 ID */
  senseIds: (string | undefined)[]
}

/** 寫入後會長的樣子：把整批草稿接在卡庫後面組成圖，只用來顯示，不寫入。 */
export function previewBatch(graph: ContentGraph, items: BatchItem[], cardLang: string, systemLang: string): BatchPreview {
  const { draft, senseIds } = buildBatchDraft(graph, items.map((item) => ({ ...item, accepted: true })), cardLang, systemLang)
  const parsed = parseExchangeFile(toExchangeFile(draft))
  if (!parsed.ok) return { graph, senseIds: [] }
  const { content } = graph
  return {
    graph: new ContentGraph({
      ...content,
      lexemes: [...content.lexemes, ...parsed.value.lexemes],
      senses: [...content.senses, ...parsed.value.senses],
      relations: [...content.relations, ...parsed.value.relations],
    }),
    senseIds,
  }
}
