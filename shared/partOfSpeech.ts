/**
 * 把寫在定義開頭的詞性（例：「（動詞）充分利用」「(n.) a feat」）拆出來，存到詞義的 partOfSpeech。
 * 給一次性遷移用（tools/migrate-part-of-speech.ts）；新的卡一律把詞性填在欄位裡，不寫進定義。
 */
import type { Lexeme, PartOfSpeech, Sense } from './model.ts'

/** 定義開頭常見的詞性寫法（中文、英文全名與縮寫） → 詞性 */
const PREFIXES: Record<string, PartOfSpeech> = {
  名詞: 'noun',
  動詞: 'verb',
  形容詞: 'adjective',
  副詞: 'adverb',
  代名詞: 'pronoun',
  代詞: 'pronoun',
  介系詞: 'preposition',
  介詞: 'preposition',
  連接詞: 'conjunction',
  連詞: 'conjunction',
  感嘆詞: 'interjection',
  嘆詞: 'interjection',
  數詞: 'numeral',
  量詞: 'classifier',
  助詞: 'particle',
  成語: 'idiom',
  noun: 'noun',
  'n.': 'noun',
  verb: 'verb',
  'v.': 'verb',
  'vt.': 'verb',
  'vi.': 'verb',
  adjective: 'adjective',
  'adj.': 'adjective',
  adverb: 'adverb',
  'adv.': 'adverb',
  pronoun: 'pronoun',
  'pron.': 'pronoun',
  preposition: 'preposition',
  'prep.': 'preposition',
  conjunction: 'conjunction',
  'conj.': 'conjunction',
  interjection: 'interjection',
  'interj.': 'interjection',
}

const LEADING = /^\s*[（(［[]\s*([^）)\]］]{1,14}?)\s*[）)\]］]\s*/

/** 拆出定義開頭的詞性；開頭不是認得的詞性時原樣回傳 */
export function splitPartOfSpeech(text: string): { partOfSpeech?: PartOfSpeech; text: string } {
  const m = LEADING.exec(text)
  const pos = m && PREFIXES[m[1].toLowerCase()]
  if (!m || !pos) return { text }
  const rest = text.slice(m[0].length).trim()
  return rest ? { partOfSpeech: pos, text: rest } : { text }
}

/**
 * 一個詞義：把 definition 與 definitionTranslations 開頭的詞性拆掉，填進 partOfSpeech。
 * 已經有 partOfSpeech 時只拆掉和它相同的前綴；各語言寫的詞性互相矛盾時整個不動。沒有要改的回傳原物件。
 */
export function extractPartOfSpeech(sense: Sense): Sense {
  const fields: [string | undefined, string][] = [
    ['', sense.definition ?? ''],
    ...Object.entries(sense.definitionTranslations ?? {}),
  ].filter(([, t]) => t) as [string, string][]
  const split = fields.map(([key, t]) => [key, splitPartOfSpeech(t)] as const)
  const found = new Set(split.flatMap(([, s]) => (s.partOfSpeech ? [s.partOfSpeech] : [])))
  if (!found.size) return sense
  if (found.size > 1 || (sense.partOfSpeech && !found.has(sense.partOfSpeech))) return sense
  const pos = [...found][0]
  const cleaned = Object.fromEntries(split.map(([key, s]) => [key, s.partOfSpeech ? s.text : fields.find(([k]) => k === key)![1]]))
  const { '': definition, ...translations } = cleaned
  return {
    ...sense,
    partOfSpeech: pos,
    ...(sense.definition ? { definition } : {}),
    ...(sense.definitionTranslations ? { definitionTranslations: translations } : {}),
  }
}

/**
 * 詞的讀音照詞性分開寫的（例：「/ɪkˈsplɔɪt/ (v.); /ˈeksplɔɪt/ (n.)」）：拆到各個意思的 pronunciation。
 * 每一段都要標了認得的詞性，而且每個意思都對得到一段，才拆（詞的讀音拿掉）；否則回傳 undefined，不動。
 */
export function splitPronunciation(lexeme: Lexeme & { pronunciation?: string }, senses: Sense[]): { lexeme: Lexeme; senses: Sense[] } | undefined {
  if (!lexeme.pronunciation || !senses.length) return undefined
  const parts = lexeme.pronunciation.split(/[;；]/).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return undefined
  const byPos = new Map<PartOfSpeech, string>()
  for (const part of parts) {
    const m = /^(.+?)\s*[（(]\s*([^）)]+?)\s*[）)]$/.exec(part)
    const pos = m && PREFIXES[m[2].toLowerCase()]
    if (!m || !pos) return undefined
    byPos.set(pos, m[1].trim())
  }
  if (!senses.every((s) => !!s.partOfSpeech && byPos.has(s.partOfSpeech))) return undefined
  const { pronunciation: _drop, ...rest } = lexeme
  return {
    lexeme: rest,
    senses: senses.map((s) => (s.pronunciation ? s : { ...s, pronunciation: byPos.get(s.partOfSpeech!)! })),
  }
}
