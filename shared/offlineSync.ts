/**
 * 離線同步的合併規則（docs/specs/offline-sync-spec.md）。電腦套用一批紀錄與手機試算畫面共用同一套。
 */
import { isDeepStrictEqual } from './equal.ts'
import { checkReferences, mergeContent, parseExchangeFile, reviewKey, toExchangeFile, type MergeRemap, type ValidationIssue } from './exchange.ts'
import { ContentGraph } from './graph.ts'
import { emptyContent, ENTITY_KINDS, entityKey, type ContentData, type ReviewLogEntry, type ReviewState, type SyncBatch } from './model.ts'
import { adoptPlaceholders } from './placeholders.ts'
import { withAnswer, type AnswerSummary } from './senseReview.ts'
import type { Grade } from './srs.ts'
import { linkNewlyAdded } from './testedWords.ts'

type StateChange = SyncBatch['states'][number]

/** 裝置上一筆待同步的紀錄：新增一次單字，或評分一次 */
export type OfflineOp =
  | { kind: 'word'; file: unknown }
  | { kind: 'review'; states: StateChange[]; log?: ReviewLogEntry }

type WordsResult = { ok: true; content: ContentData; remap: MergeRemap } | { ok: false; issues: ValidationIssue[] }

/**
 * 把離線新增的單字併進卡庫：同拼法的詞、定義相同的意思沿用原有的，連到已刪除的卡的關係略過。
 * 幾次新增要一起合併：後面的可能是在前面新增的詞底下加意思。
 */
export function mergeWords(existing: ContentData, files: readonly unknown[]): WordsResult {
  const incoming = emptyContent()
  const lexemes = new Map<string, ContentData['lexemes'][number]>()
  const senses = new Map<string, ContentData['senses'][number]>()
  for (const file of files) {
    const parsed = parseExchangeFile(file)
    if (!parsed.ok) return parsed
    for (const l of parsed.value.lexemes) lexemes.set(l.id, l)
    for (const s of parsed.value.senses) senses.set(s.id, s)
    incoming.relations.push(...parsed.value.relations)
  }
  incoming.lexemes = [...lexemes.values()]
  incoming.senses = [...senses.values()]
  const known = new Set([...existing.senses.map((s) => s.id), ...senses.keys()])
  incoming.relations = incoming.relations.filter((r) => known.has(r.from) && known.has(r.to))

  const { result, remap } = mergeContent(existing, incoming)
  // 只補原本沒有的詞源，不用手機上較舊的詞蓋掉電腦改過的
  const etymology = new Map(incoming.lexemes.flatMap((l) => (l.etymology ? [[remap.lexemes[l.id] ?? l.id, l.etymology] as const] : [])))
  result.lexemes = result.lexemes.map((l) => (!l.etymology && etymology.has(l.id) ? { ...l, etymology: etymology.get(l.id) } : l))
  if (existing.questions.some((q) => q.testedWords?.length)) {
    result.questions = linkNewlyAdded(new ContentGraph(existing), new ContentGraph(result), result.questions)
  }
  const { content } = adoptPlaceholders(result)
  const issues = checkReferences(content)
  return issues.length ? { ok: false, issues } : { ok: true, content, remap }
}

/** 排程部分；封存與說的熟練度只由電腦決定，不參與比較 */
function schedule({ archived: _a, speaking: _s, ...rest }: ReviewState) {
  return rest
}
const reviewed = (s: ReviewState | null) => !!s && (s.lastReviewedAt !== undefined || s.stability !== undefined)

/** 一個項目兩邊的進度合成一份。current 是電腦現在的。 */
export function mergeState(current: ReviewState | undefined, { before, after }: StateChange): ReviewState {
  if (!current) return after
  if (!after.lastReviewedAt) return current
  const phone: ReviewState = {
    ...schedule(after),
    ...(current.archived ? { archived: true as const } : {}),
    ...(current.speaking ? { speaking: current.speaking } : {}),
  }
  const untouched = before ? isDeepStrictEqual(schedule(before), schedule(current)) : false
  if (untouched || (!reviewed(before) && !reviewed(current))) return phone
  if (current.dueDate !== after.dueDate) return current.dueDate < after.dueDate ? current : phone
  return (current.lastReviewedAt ?? '') >= after.lastReviewedAt ? current : phone
}

export type BatchResult =
  | { ok: true; content?: ContentData; progress: ReviewState[]; log: ReviewLogEntry[]; remap: MergeRemap }
  | { ok: false; issues: ValidationIssue[] }

/** 電腦套用一批紀錄；只計算，不寫入。log 是這一批要加的複習紀錄。 */
export function applyBatch(
  vault: { content: ContentData; progress: readonly ReviewState[]; log: readonly ReviewLogEntry[] },
  batch: SyncBatch,
): BatchResult {
  let content = vault.content
  let remap: MergeRemap = { lexemes: {}, senses: {} }
  if (batch.words.length) {
    const words = mergeWords(content, batch.words)
    if (!words.ok) return words
    content = words.content
    remap = words.remap
  }
  const exists = new Set([
    ...content.senses.map((s) => reviewKey({ itemType: 'sense', itemId: s.id })),
    ...content.symbols.map((s) => reviewKey({ itemType: 'symbol', itemId: s.id })),
    ...content.grammar.map((g) => reviewKey({ itemType: 'grammar', itemId: g.id })),
    ...content.questions.map((q) => reviewKey({ itemType: 'question', itemId: q.id })),
  ])
  const progress = new Map(vault.progress.map((s) => [reviewKey(s), s]))
  for (const raw of batch.states) {
    const change = remapChange(raw, remap)
    const key = reviewKey(change.after)
    if (exists.has(key)) progress.set(key, mergeState(progress.get(key), change))
  }
  const seen = new Set(vault.log.map(reviewKey))
  const log = batch.log.map((raw) => {
    const entry = remapItem(raw, remap)
    const firstReview = entry.firstReview && !seen.has(reviewKey(entry))
    seen.add(reviewKey(entry))
    return { ...entry, firstReview }
  })
  return { ok: true, ...(batch.words.length ? { content } : {}), progress: [...progress.values()], log, remap }
}

function remapItem<T extends Pick<ReviewState, 'itemType' | 'itemId'>>(item: T, remap: MergeRemap): T {
  const to = item.itemType === 'sense' ? remap.senses[item.itemId] : undefined
  return to ? { ...item, itemId: to } : item
}
function remapChange({ before, after }: StateChange, remap: MergeRemap): StateChange {
  return { before: before && remapItem(before, remap), after: remapItem(after, remap) }
}

/** 同步途中才新增的紀錄：剛送出的單字若併進電腦的卡，後面的紀錄跟著改指到那張 */
export function remapOp(op: OfflineOp, remap: MergeRemap): OfflineOp {
  if (op.kind === 'review') {
    return { ...op, states: op.states.map((s) => remapChange(s, remap)), ...(op.log ? { log: remapItem(op.log, remap) } : {}) }
  }
  const file = op.file as ContentData
  const sense = (id: string) => remap.senses[id] ?? id
  return {
    ...op,
    file: {
      ...file,
      lexemes: file.lexemes.map((l) => ({ ...l, id: remap.lexemes[l.id] ?? l.id })),
      senses: file.senses.map((s) => ({ ...s, lexemeId: remap.lexemes[s.lexemeId] ?? s.lexemeId })),
      relations: file.relations.map((r) => ({ ...r, from: sense(r.from), to: sense(r.to) })),
    },
  }
}

/** 待同步的紀錄收成一批：同一個項目評分好幾次時，只留第一次之前與最後一次之後的進度 */
export function buildBatch(id: string, ops: readonly OfflineOp[]): SyncBatch {
  const states = new Map<string, StateChange>()
  for (const op of ops) {
    if (op.kind !== 'review') continue
    for (const change of op.states) {
      const key = reviewKey(change.after)
      states.set(key, { before: states.has(key) ? states.get(key)!.before : change.before, after: change.after })
    }
  }
  return {
    id,
    words: ops.flatMap((op) => (op.kind === 'word' ? [op.file] : [])),
    states: [...states.values()],
    log: ops.flatMap((op) => (op.kind === 'review' && op.log ? [op.log] : [])),
  }
}

/** 裝置上的畫面：快照加上還沒同步的評分（單字用 mergeWords 併） */
export function withPendingReviews(
  base: { progress: ReviewState[]; answers: AnswerSummary[]; log: ReviewLogEntry[] },
  ops: readonly OfflineOp[],
): typeof base {
  const progress = new Map(base.progress.map((s) => [reviewKey(s), s]))
  let answers = base.answers
  const log = [...base.log]
  for (const op of ops) {
    if (op.kind !== 'review') continue
    for (const { after } of op.states) progress.set(reviewKey(after), after)
    if (!op.log) continue
    log.push(op.log)
    if (op.log.itemType !== 'symbol') answers = withAnswer(answers, op.log, op.log.grade as Grade, op.log.date)
  }
  return { progress: [...progress.values()], answers, log }
}

/**
 * 離線新增的單字檔要能獨立合併：補上意思所屬的詞，以及連到的未註冊詞。
 * 同步前那個詞可能已經在電腦上刪除、併走或註冊成一張卡。
 */
export function selfContained(graph: ContentGraph, file: ContentData): ContentData {
  const lexemes = new Map(file.lexemes.map((l) => [l.id, l]))
  const senses = new Map(file.senses.map((s) => [s.id, s]))
  for (const id of file.relations.flatMap((r) => [r.from, r.to])) {
    const sense = senses.has(id) ? undefined : graph.sense(id)
    if (sense && graph.isUnregistered(sense.lexemeId)) senses.set(id, sense)
  }
  for (const s of senses.values()) {
    const lexeme = lexemes.has(s.lexemeId) ? undefined : graph.lexeme(s.lexemeId)
    if (lexeme) lexemes.set(lexeme.id, lexeme)
  }
  return { ...file, lexemes: [...lexemes.values()], senses: [...senses.values()] }
}

/** 手機第一次和電腦同步時，只有手機才有的資料 */
export interface LocalOnly {
  /** 要先送過去的紀錄：單字與它們的進度 */
  ops: OfflineOp[]
  /** 不能用同步送過去的內容（題目、文法等）有幾筆 */
  blocked: number
}

/** 手機還沒和電腦同步過時，可以自己匯入檔案；第一次同步前找出電腦沒有的，才不會被電腦的快照蓋掉 */
export function localOnly(
  mine: { content: ContentData; progress: readonly ReviewState[] },
  theirs: { content: ContentData; progress: readonly ReviewState[] },
): LocalOnly {
  let blocked = 0
  for (const kind of ENTITY_KINDS) {
    if (kind === 'lexemes' || kind === 'senses' || kind === 'relations') continue
    const known = new Set(theirs.content[kind].map((item) => entityKey(kind, item)))
    blocked += mine.content[kind].filter((item) => !known.has(entityKey(kind, item))).length
  }
  const known = new Set(theirs.content.senses.map((s) => s.id))
  const senses = mine.content.senses.filter((s) => !known.has(s.id))
  const ids = new Set(senses.map((s) => s.id))
  const relations = mine.content.relations.filter((r) => ids.has(r.from) || ids.has(r.to))
  const ops: OfflineOp[] = senses.length
    ? [{ kind: 'word', file: toExchangeFile(selfContained(new ContentGraph(mine.content), { ...emptyContent(), senses, relations })) }]
    : []
  const reviewedThere = new Set(theirs.progress.map(reviewKey))
  const states = mine.progress.filter((s) => !reviewedThere.has(reviewKey(s))).map((after) => ({ before: null, after }))
  if (states.length) ops.push({ kind: 'review', states })
  return { ops, blocked }
}
