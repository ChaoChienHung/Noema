/**
 * 一個詞檔只放一個詞：把「揭穿、駁斥（迷思／假說）」這種把好幾個意思寫在一起的詞拆成多個詞。
 * 常見來源是匯入檔或 AI 把「中文意思」整串當成一個翻譯詞。
 *
 * 規則（決策見 docs/design/sense-centric-model-design.md）：
 * - 在最外層的清單分隔符（、；; ／）切開；括號裡的分隔符不算。
 * - 要拆的詞，或沒有任何定義的詞（純翻譯），去掉括號裡的補充說明，例：「適應（新環境、氣候）」→「適應」。
 *   不另外留註記：翻譯只是一個詞，限定語、語感寫在學習語言那個詞義的定義或用法說明。
 * - 第一個部分沿用原本的詞與詞義 ID（進度跟著走）；其他部分建新的詞，
 *   同語言已經有寫法相同的詞就併進去（沒有定義的詞義直接合併）。
 * - 關係、題目、文章、練習紀錄指向原詞義的，改成指向拆出來的每一個詞義。
 * 交換格式（shared/exchange.ts）每次寫入前套用；既有的 Vault 在 init 時整理一次（server/vault.ts）。
 */
import { ID_PATTERN, normalizeRelation, type ContentData, type Lexeme, type PracticeSession, type ReviewState, type Sense } from './model.ts'
import { senseIdsOf, withSenseIds } from './questionLinks.ts'

const SEPARATORS = new Set(['、', '；', ';', '／'])
const OPEN = new Set(['（', '('])
const CLOSE = new Set(['）', ')'])
const PAREN = /[（(]/

/** 依最外層的分隔符切開，並去掉括號內容。回傳去重後的詞；沒有可用的部分時回傳空陣列。 */
export function splitForm(form: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  const push = () => {
    const text = current.replace(/\s+/g, ' ').trim()
    if (text && !parts.some((p) => p.toLowerCase() === text.toLowerCase())) parts.push(text)
    current = ''
  }
  for (const ch of form) {
    if (OPEN.has(ch)) depth++
    else if (CLOSE.has(ch)) depth = Math.max(0, depth - 1)
    else if (depth === 0 && SEPARATORS.has(ch)) push()
    else if (depth === 0) current += ch
  }
  push()
  return parts
}

/** 最外層是否有清單分隔符 */
export function hasListSeparator(form: string): boolean {
  let depth = 0
  for (const ch of form) {
    if (OPEN.has(ch)) depth++
    else if (CLOSE.has(ch)) depth = Math.max(0, depth - 1)
    else if (depth === 0 && SEPARATORS.has(ch)) return true
  }
  return false
}

/** 這個詞要不要拆：有清單分隔符，或沒有定義（純翻譯）卻帶著括號說明。 */
export function needsSplit(lexeme: Lexeme, senses: Sense[]): boolean {
  if (hasListSeparator(lexeme.form)) return splitForm(lexeme.form).length > 0
  return PAREN.test(lexeme.form) && !senses.some((s) => s.definition) && splitForm(lexeme.form).length > 0
}

export interface SplitResult {
  content: ContentData
  /** 原詞義 → 拆出來的詞義（第一個是原本的位置）；沒拆的不在裡面 */
  senseMap: Map<string, string[]>
  /** 拆開或整理過的詞數 */
  split: number
}

const formKey = (lang: string, form: string) => `${lang}\u0000${form.toLowerCase()}`

function freshId(base: string, suffix: number, taken: Set<string>): string {
  for (let n = suffix; ; n++) {
    const candidate = `${base.slice(0, 120)}-${n}`
    if (ID_PATTERN.test(candidate) && !taken.has(candidate)) {
      taken.add(candidate)
      return candidate
    }
  }
}

/** 套用上面的規則；不需要拆時原樣回傳（split 為 0）。 */
export function splitMultiWordLexemes(input: ContentData, now = new Date().toISOString()): SplitResult {
  const sensesOf = new Map<string, Sense[]>()
  for (const s of input.senses) sensesOf.set(s.lexemeId, [...(sensesOf.get(s.lexemeId) ?? []), s])
  const toSplit = input.lexemes.filter((l) => needsSplit(l, sensesOf.get(l.id) ?? [])).sort((a, b) => a.id.localeCompare(b.id))
  if (!toSplit.length) return { content: input, senseMap: new Map(), split: 0 }

  const splitting = new Set(toSplit.map((l) => l.id))
  const lexemes = new Map(input.lexemes.map((l) => [l.id, { ...l }]))
  const senses = new Map(input.senses.map((s) => [s.id, { ...s }]))
  const takenLexemeIds = new Set(lexemes.keys())
  const takenSenseIds = new Set(senses.keys())
  const byForm = new Map<string, string>()
  for (const l of input.lexemes) if (!splitting.has(l.id) && !byForm.has(formKey(l.lang, l.form))) byForm.set(formKey(l.lang, l.form), l.id)
  const senseMap = new Map<string, string[]>()

  for (const original of toSplit) {
    const parts = splitForm(original.form)
    const own = sensesOf.get(original.id) ?? []
    let keptOriginal = false
    parts.forEach((part, i) => {
      const targetId = byForm.get(formKey(original.lang, part))
      let lexemeId: string
      if (targetId) {
        lexemeId = targetId
        const target = lexemes.get(targetId)!
        target.tags = [...new Set([...target.tags, ...original.tags])]
      } else if (i === 0) {
        lexemeId = original.id
        keptOriginal = true
        const { langData: _d, ...rest } = original
        lexemes.set(original.id, { ...rest, form: part, updatedAt: now })
      } else {
        lexemeId = freshId(original.id, i + 1, takenLexemeIds)
        const { langData: _d, ...rest } = original
        lexemes.set(lexemeId, { ...rest, id: lexemeId, form: part, updatedAt: now })
      }
      byForm.set(formKey(original.lang, part), lexemeId)

      for (const s of own) {
        let senseId: string
        const blank = !s.definition && !s.definitionTranslations
        const mergeInto = blank
          ? [...senses.values()].find((t) => t.lexemeId === lexemeId && t.id !== s.id && !t.definition && !t.definitionTranslations)
          : undefined
        if (mergeInto) {
          senseId = mergeInto.id
          const texts = new Set(mergeInto.examples.map((e) => e.text))
          mergeInto.examples = [...mergeInto.examples, ...s.examples.filter((e) => !texts.has(e.text))]
          if (i === 0) senses.delete(s.id)
        } else if (i === 0) {
          senseId = s.id
          senses.set(s.id, { ...s, lexemeId })
        } else {
          senseId = freshId(s.id, i + 1, takenSenseIds)
          senses.set(senseId, { ...s, id: senseId, lexemeId })
        }
        senseMap.set(s.id, [...(senseMap.get(s.id) ?? []), senseId])
      }
    })
    if (!keptOriginal) lexemes.delete(original.id)
  }

  const expand = (id: string) => senseMap.get(id) ?? [id]
  const expandAll = (ids: string[]) => [...new Set(ids.flatMap(expand))]
  const relations = new Map<string, ContentData['relations'][number]>()
  for (const r of input.relations) {
    for (const from of expand(r.from)) {
      for (const to of expand(r.to)) {
        if (from === to) continue
        const n = normalizeRelation({ from, type: r.type, to })
        relations.set(`${n.from}\u0000${n.type}\u0000${n.to}`, n)
      }
    }
  }

  return {
    content: {
      ...input,
      lexemes: [...lexemes.values()],
      senses: [...senses.values()],
      relations: [...relations.values()],
      passages: input.passages.map((p) => ({ ...p, senseIds: expandAll(p.senseIds) })),
      questions: input.questions.map((q) => withSenseIds(q, expandAll(senseIdsOf(q)))),
    },
    senseMap,
    split: toSplit.length,
  }
}

/** 單字卡進度跟著原詞義的第一個部分；併進已有的詞義時保留最近複習的那一筆。 */
export function remapReviewStates(states: ReviewState[], senseMap: Map<string, string[]>): ReviewState[] {
  const result = new Map<string, ReviewState>()
  for (const state of states) {
    const next = state.itemType === 'sense' && senseMap.has(state.itemId) ? { ...state, itemId: senseMap.get(state.itemId)![0] } : state
    const key = `${next.itemType}:${next.itemId}`
    const current = result.get(key)
    if (!current || (next.lastReviewedAt ?? '') > (current.lastReviewedAt ?? '')) result.set(key, next)
  }
  return [...result.values()]
}

export function remapPracticeSessions(sessions: PracticeSession[], senseMap: Map<string, string[]>): PracticeSession[] {
  return sessions.map((s) => ({ ...s, senseIds: [...new Set(s.senseIds.flatMap((id) => senseMap.get(id) ?? [id]))] }))
}
