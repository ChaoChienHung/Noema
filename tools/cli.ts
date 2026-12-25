import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Vault } from '../server/vault.ts'
import { checkReferences, mergeContent, parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph, definitionIn } from '../shared/graph.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { EXCHANGE_VERSION } from '../shared/model.ts'
import { adoptPlaceholders } from '../shared/placeholders.ts'
import { buildSenseFillPrompt } from '../shared/senseFillBridge.ts'
import { mergeSenses } from '../shared/mergeSenses.ts'
import { readLibrary } from '../server/contentLibrary.ts'
import { normalizeRelation, type ContentData, type Sense, type SenseRelation } from '../shared/model.ts'

const help = `npm run -s noema -- <command> [--vault PATH]
  stats | validate | audit | normalize | relations
  search TEXT [--lang CODE] [--limit N]
  add FORM --lang CODE [--definition TEXT] [--example TEXT]
  edit SENSE_ID [--definition TEXT] [--note TEXT] [--part-of-speech POS] [--register LEVEL]
  merge SOURCE_SENSE_ID --target TARGET_SENSE_ID
  import FILE.json
  enrich --missing translation [--lang CODE] [--system CODE] [--limit N]
  enrich --sense ID [--system CODE] [--definition TEXT]
JSON output. Default system language: zh-Hant. Changes preview by default (--dry-run).
Use --write to save. Stop other writers first. No network requests.`

type WordNetPos = 'noun' | 'verb' | 'adjective' | 'adverb'
type WordNet = Map<string, string[]>
type WordNetExamples = Map<string, string[]>

function readWordNet(dir: string): WordNet {
  const result: WordNet = new Map()
  const files: Record<string, WordNetPos> = { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb' }
  for (const [file, pos] of Object.entries(files)) {
    const glosses = new Map<string, string>()
    for (const line of readFileSync(resolve(dir, `data.${file}`), 'utf8').split('\n')) {
      const match = line.match(/^(\d{8}) .*?\| (.*)$/)
      if (match) glosses.set(match[1], match[2].split(/;\s*"/)[0].replace(/\s*;$/, '').trim())
    }
    for (const line of readFileSync(resolve(dir, `index.${file}`), 'utf8').split('\n')) {
      if (!/^\S+\s/.test(line) || line.startsWith(' ')) continue
      const fields = line.split(' ')
      const form = fields[0].replace(/_/g, ' ')
      const count = Number(fields[2])
      const pointerCount = Number(fields[3])
      const offsets = fields.slice(6 + pointerCount, 6 + pointerCount + count)
      const values = offsets.map((offset) => glosses.get(offset)).filter((value): value is string => Boolean(value))
      if (values.length) result.set(`${form.toLowerCase()}|${pos}`, values)
    }
  }
  return result
}

function readWordNetExamples(dir: string): WordNetExamples {
  const result: WordNetExamples = new Map()
  const files: Record<string, WordNetPos> = { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb' }
  for (const [file, pos] of Object.entries(files)) {
    const examples = new Map<string, string[]>()
    for (const line of readFileSync(resolve(dir, `data.${file}`), 'utf8').split('\n')) {
      const match = line.match(/^(\d{8}) .*?\| .*?;\s*"([^"]+)"/)
      if (match) examples.set(match[1], [match[2]])
    }
    for (const line of readFileSync(resolve(dir, `index.${file}`), 'utf8').split('\n')) {
      if (!/^\S+\s/.test(line) || line.startsWith(' ')) continue
      const fields = line.split(' '); const form = fields[0].replace(/_/g, ' '); const count = Number(fields[2]); const pointerCount = Number(fields[3])
      const offsets = fields.slice(6 + pointerCount, 6 + pointerCount + count)
      const values = offsets.flatMap((offset) => examples.get(offset) ?? [])
      if (values.length) result.set(`${form.toLowerCase()}|${pos}`, values)
    }
  }
  return result
}

function formalWordNetGloss(gloss: string, pos: WordNetPos): string {
  let text = gloss.trim().replace(/[.。]+$/, '')
  if (pos === 'verb' && !/^to\b/i.test(text)) text = `To ${text}`
  if (pos === 'noun' && !/^(a|an|the)\b/i.test(text)) text = `A ${text}`
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

function readWordNetRelations(dir: string): { synonyms: [string, string][]; antonyms: [string, string][] } {
  const synsets = new Map<string, string[]>()
  const antonymLinks: [string, string][] = []
  const files: Record<string, string> = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' }
  for (const [file, pos] of Object.entries(files)) for (const line of readFileSync(resolve(dir, `data.${file}`), 'utf8').split('\n')) {
    const body = line.split('|')[0].trim(); if (!/^\d{8}\s/.test(body)) continue
    const fields = body.split(/\s+/); const offset = fields[0]; const wordCount = Number.parseInt(fields[3], 16)
    const words = fields.slice(4, 4 + wordCount * 2).filter((_, i) => i % 2 === 0).map((word) => word.replace(/_/g, ' '))
    synsets.set(`${pos}|${offset}`, words)
    const pointerCount = Number(fields[4 + wordCount * 2])
    const pointers = fields.slice(5 + wordCount * 2, 5 + wordCount * 2 + pointerCount * 4)
    for (let i = 0; i < pointers.length; i += 4) if (pointers[i] === '!') antonymLinks.push([`${pos}|${offset}`, `${pointers[i + 2]}|${pointers[i + 1]}`])
  }
  const synonyms: [string, string][] = []
  for (const words of synsets.values()) for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) synonyms.push([words[i].toLowerCase(), words[j].toLowerCase()])
  const antonyms = antonymLinks.flatMap(([from, to]) => { const a = synsets.get(from) ?? []; const b = synsets.get(to) ?? []; return a.flatMap((x) => b.map((y) => [x.toLowerCase(), y.toLowerCase()] as [string, string])) })
  return { synonyms, antonyms }
}

async function run() {
  const str = { type: 'string' } as const
  const flag = { type: 'boolean' } as const
  const { positionals: [cmd, arg, ...extra], values: v } = parseArgs({
    allowPositionals: true,
    options: { vault: str, lang: str, system: str, definition: str, example: str, limit: str,
      missing: str, sense: str, note: str, wordnet: str, 'definition-translation': str, 'part-of-speech': str, register: str,
      pronunciation: str, collocation: str, target: str, write: flag, 'dry-run': flag, help: flag },
  })
  if (!cmd || v.help || cmd === 'help') return { help }
  const allowed = new Map([
    ['validate', []], ['stats', []], ['audit', ['lang', 'limit']], ['normalize', ['lang', 'limit', 'wordnet']], ['relations', ['wordnet']],
    ['search', ['lang', 'limit']], ['add', ['lang', 'definition', 'example']],
    ['edit', ['definition', 'definition-translation', 'note', 'example', 'part-of-speech', 'register', 'pronunciation', 'collocation']], ['merge', ['target']], ['import', []],
    ['enrich', ['lang', 'system', 'missing', 'limit', 'sense', 'definition']],
  ])
  const options = allowed.get(cmd)
  if (!options || extra.length || ['add', 'edit', 'import', 'merge', 'search'].includes(cmd) !== (arg !== undefined)) throw Error(help)
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'string' && !value.trim()) throw Error('空白參數 --' + key)
    if (key === 'vault' || options.includes(key)) continue
    if (['write', 'dry-run'].includes(key) && ['import', 'add', 'edit', 'merge', 'enrich', 'normalize', 'relations'].includes(cmd)) continue
    throw Error('不適用的選項 --' + key)
  }
  if ((arg !== undefined && !arg.trim()) || (v.write && v['dry-run'])) throw Error(help)
  const system = v.system ?? 'zh-Hant'
  const limit = Number(v.limit ?? 20)
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('limit 必須是正整數')
  if (!isKnownLanguage(system) || (v.lang && !isKnownLanguage(v.lang))) throw Error('未知語言')
  for (const file of ['.env.local', '.env']) if (existsSync(file)) process.loadEnvFile(file)
  const root = resolve(v.vault ?? process.env.NOEMA_VAULT ?? './vault')
  const vault = new Vault(root)
  await vault.requireCurrentVersion()
  const data = await vault.loadContent()
  const quarantine = await vault.loadQuarantine()
  const issues = checkReferences(data)
  if (issues.length || quarantine.length) throw Object.assign(Error('Vault 驗證失敗'), { issues, quarantine })
  const graph = new ContentGraph(data)
  const registered = data.lexemes.filter(l => !graph.isUnregistered(l.id))
  if (cmd === 'validate') return { root, valid: true }
  if (cmd === 'stats') return { root, lexemes: registered.length, placeholders: data.lexemes.length - registered.length,
    senses: registered.reduce((n, l) => n + graph.sensesOf(l.id).length, 0), relations: data.relations.length,
    questions: data.questions.length, byLanguage: Object.fromEntries([...new Set(registered.map(l => l.lang))]
      .map(lang => [lang, registered.filter(l => l.lang === lang).length])) }
  const scoped = registered.filter(l => !v.lang || l.lang === v.lang)
  const senseLexeme = new Map(data.lexemes.map((l) => [l.id, l]))
  const scopedSenseIds = new Set(scoped.map((l) => l.id))
  const scopedSenses = data.senses.filter((s) => scopedSenseIds.has(s.lexemeId))
  const punctuate = (text: string, lang: string) => `${text.trim().replace(/[.!?。！？]+$/, '')}${lang === 'zh-Hant' ? '。' : '.'}`
  const multiMeaning = (text: string) => /(?:;|\/|\bor\b|\band\b|\b亦即\b|；|、)/i.test(text)
  if (cmd === 'relations') {
    const library = await readLibrary('./content')
    const ownLexemes = new Map<string, typeof data.lexemes[number][]>()
    for (const lexeme of registered) ownLexemes.set(`${lexeme.lang}\u0000${lexeme.form.toLowerCase()}`, [...(ownLexemes.get(`${lexeme.lang}\u0000${lexeme.form.toLowerCase()}`) ?? []), lexeme])
    const ownSenses = new Map<string, Sense[]>()
    for (const sense of data.senses) ownSenses.set(sense.lexemeId, [...(ownSenses.get(sense.lexemeId) ?? []), sense])
    const librarySenses = new Map<string, Sense[]>()
    for (const sense of library.content.senses) librarySenses.set(sense.lexemeId, [...(librarySenses.get(sense.lexemeId) ?? []), sense])
    const senseMap = new Map<string, string>()
    for (const libLexeme of library.content.lexemes) {
      const mine = ownLexemes.get(`${libLexeme.lang}\u0000${libLexeme.form.toLowerCase()}`) ?? []
      if (mine.length !== 1) continue
      const libGroup = librarySenses.get(libLexeme.id) ?? []; const ownGroup = ownSenses.get(mine[0].id) ?? []
      for (const libSense of libGroup) {
        const exact = ownGroup.find((sense) => sense.id === libSense.id)
        const sameDefinition = ownGroup.filter((sense) => sense.definition && libSense.definition && sense.definition.toLowerCase() === libSense.definition.toLowerCase())
        const index = libGroup.indexOf(libSense)
        const match = exact ?? (sameDefinition.length === 1 ? sameDefinition[0] : libGroup.length === ownGroup.length ? ownGroup[index] : undefined)
        if (match) senseMap.set(libSense.id, match.id)
      }
    }
    const next = structuredClone(data); const seen = new Set(next.relations.map((relation) => JSON.stringify(normalizeRelation(relation))))
    let added = 0
    for (const relation of library.content.relations) {
      const from = senseMap.get(relation.from); const to = senseMap.get(relation.to)
      if (!from || !to || from === to) continue
      const mapped = normalizeRelation({ ...relation, from, to } as SenseRelation); const key = JSON.stringify(mapped)
      if (seen.has(key)) continue
      next.relations.push(mapped); seen.add(key); added++
    }
    if (v.wordnet) {
      const wn = readWordNetRelations(v.wordnet); const byForm = new Map<string, string[]>()
      for (const lexeme of registered) { const senses = ownSenses.get(lexeme.id) ?? []; if (senses.length === 1 && lexeme.lang === 'en') byForm.set(lexeme.form.toLowerCase(), [...(byForm.get(lexeme.form.toLowerCase()) ?? []), senses[0].id]) }
      const addWordNet = (pairs: [string, string][], type: 'synonym' | 'antonym') => { for (const [a, b] of pairs) for (const from of byForm.get(a) ?? []) for (const to of byForm.get(b) ?? []) { if (from === to) continue; const mapped = normalizeRelation({ from, to, type }); const key = JSON.stringify(mapped); if (seen.has(key)) continue; const fromLang = senseLexeme.get(next.senses.find((sense) => sense.id === mapped.from)?.lexemeId ?? '')?.lang; const toLang = senseLexeme.get(next.senses.find((sense) => sense.id === mapped.to)?.lexemeId ?? '')?.lang; if (type !== 'synonym' && fromLang !== toLang) continue; next.relations.push(mapped); seen.add(key); added++ } }
      addWordNet(wn.synonyms, 'synonym'); addWordNet(wn.antonyms, 'antonym')
    }
    const issuesAfter = checkReferences(next)
    if (issuesAfter.length) throw Object.assign(Error('關係補齊後參照錯誤'), { issues: issuesAfter })
    if (v.write) await vault.saveContent(next)
    return { root, dryRun: !v.write, added, relationTotal: next.relations.length, mappedLibrarySenses: senseMap.size }
  }
  if (cmd === 'audit') {
    const missingDefinition = scopedSenses.filter((s) => !s.definition).map((s) => ({ senseId: s.id, form: senseLexeme.get(s.lexemeId)?.form, lang: senseLexeme.get(s.lexemeId)?.lang }))
    const noPeriod = scopedSenses.filter((s) => s.definition && !/[.!?。！？]$/.test(s.definition.trim())).map((s) => s.id)
    const noExamples = scopedSenses.filter((s) => !s.examples.length).map((s) => s.id)
    const shortDefinition = scopedSenses.filter((s) => s.definition && s.definition.trim().split(/\s+/).length < 6)
      .map((s) => ({ senseId: s.id, form: senseLexeme.get(s.lexemeId)?.form, definition: s.definition, partOfSpeech: s.partOfSpeech }))
    const candidates = scopedSenses.filter((s) => s.definition && multiMeaning(s.definition)).map((s) => ({ senseId: s.id, form: senseLexeme.get(s.lexemeId)?.form, definition: s.definition }))
    return { root, total: scopedSenses.length, missingDefinition, noPeriod, noExamples, shortDefinition, multiMeaningCandidates: candidates,
      optionalMissing: { partOfSpeech: scopedSenses.filter((s) => !s.partOfSpeech).length, register: scopedSenses.filter((s) => !s.register).length,
        pronunciation: scopedSenses.filter((s) => !s.pronunciation).length, collocations: scopedSenses.filter((s) => !s.collocations?.length).length } }
  }
  if (cmd === 'normalize') {
    const library = await readLibrary('./content')
    const wordnet = v.wordnet ? readWordNet(v.wordnet) : undefined
    const wordnetExamples = v.wordnet ? readWordNetExamples(v.wordnet) : undefined
    const libraryLexemes = new Map(library.content.lexemes.map((l) => [`${l.lang}\u0000${l.form.toLowerCase()}`, l]))
    const librarySenses = new Map(library.content.senses.map((s) => [s.lexemeId, [...(library.content.senses.filter((x) => x.lexemeId === s.lexemeId))]]))
    const byOwnLexeme = new Map<string, Sense[]>([])
    for (const s of scopedSenses) byOwnLexeme.set(s.lexemeId, [...(byOwnLexeme.get(s.lexemeId) ?? []), s])
    const next: ContentData = structuredClone(data)
    const nextLex = new Map(next.lexemes.map((l) => [l.id, l]))
    const nextSense = new Map(next.senses.map((s) => [s.id, s]))
    let changed = 0; let splitCount = 0; let wordnetCount = 0; const unresolved: string[] = []; const enriched: string[] = []; const createdSenses: Sense[] = []
    for (const own of scopedSenses) {
      const lex = senseLexeme.get(own.lexemeId)!; const target = nextSense.get(own.id)!; const key = `${lex.lang}\u0000${lex.form.toLowerCase()}`; const libLex = libraryLexemes.get(key)
      const ownGroup = byOwnLexeme.get(lex.id) ?? []; const ownIndex = ownGroup.findIndex((s) => s.id === own.id)
      const libGroup = libLex ? (librarySenses.get(libLex.id) ?? []) : []; const lib = libGroup[ownIndex] ?? (libGroup.length === 1 ? libGroup[0] : undefined)
      if (lib) {
        const fields = ['definition', 'note', 'partOfSpeech', 'pronunciation', 'register', 'collocations', 'examples'] as const
        for (const field of fields) if ((target[field] === undefined || (Array.isArray(target[field]) && !target[field].length)) && lib[field] !== undefined) { (target as Record<string, unknown>)[field] = structuredClone(lib[field]); enriched.push(own.id); changed++ }
        if (lib?.definitionTranslations) target.definitionTranslations = { ...lib.definitionTranslations, ...target.definitionTranslations }
        if (lib?.noteTranslations) target.noteTranslations = { ...lib.noteTranslations, ...target.noteTranslations }
        if (libLex && lex.etymology === undefined && libLex.etymology !== undefined) { nextLex.get(lex.id)!.etymology = libLex.etymology; changed++ }
      }
      const wordnetEntries = lex.lang === 'en' && wordnet
        ? (target.partOfSpeech ? wordnet.get(`${lex.form.toLowerCase()}|${target.partOfSpeech}`) : undefined)
          ?? ['noun', 'verb', 'adjective', 'adverb'].flatMap((pos) => wordnet.get(`${lex.form.toLowerCase()}|${pos}`) ?? [])
        : []
      if (!target.partOfSpeech && wordnet && lex.lang === 'en') {
        const uniquePos = (['noun', 'verb', 'adjective', 'adverb'] as const).filter((pos) => wordnet.has(`${lex.form.toLowerCase()}|${pos}`))
        if (uniquePos.length === 1) { target.partOfSpeech = uniquePos[0]; changed++ }
      }
      const beforeWordNet = target.definition
      const splitParts = beforeWordNet?.split(/\s*;\s+|\s*\/\s*/).map((part) => part.trim()).filter(Boolean) ?? []
      const shouldUseWordNet = Boolean(wordnetEntries.length && (!target.definition || (ownGroup.length <= wordnetEntries.length && (target.definition.trim().split(/\s+/).length < 12 || splitParts.length > 1))))
      if (shouldUseWordNet) {
        const pos = target.partOfSpeech as WordNetPos | undefined
        const formal = (index: number) => formalWordNetGloss(wordnetEntries[index] ?? wordnetEntries[0], pos ?? 'adjective')
        target.definition = formal(ownIndex); wordnetCount++; changed++
        const translationParts = target.definitionTranslations?.['zh-Hant']?.split(/\s*；\s+|\s*;\s+|\s*、\s*/).map((part) => part.trim()).filter(Boolean) ?? []
        if (splitParts.length > 1 && wordnetEntries.length > 1 && translationParts.length >= splitParts.length) {
          for (let i = 1; i < Math.min(splitParts.length, wordnetEntries.length); i++) {
            const suffix = `-split-${i}`
            const newId = `${own.id.slice(0, Math.max(1, 128 - suffix.length))}${suffix}`
            if (nextSense.has(newId) || createdSenses.some((s) => s.id === newId)) continue
            createdSenses.push({ ...structuredClone(target), id: newId, definition: formal(ownIndex + i), examples: structuredClone(target.examples) })
            splitCount++; changed++
          }
        }
      }
      if (target.definition) { const fixed = punctuate(target.definition, lex.lang); if (fixed !== target.definition) { target.definition = fixed; changed++ } }
      if (target.definitionTranslations) for (const [lang, text] of Object.entries(target.definitionTranslations)) { const fixed = punctuate(text, lang); if (fixed !== text) { target.definitionTranslations[lang] = fixed; changed++ } }
      if (!target.examples.length && wordnetExamples && lex.lang === 'en') {
        const exampleOptions = ['noun', 'verb', 'adjective', 'adverb'].flatMap((pos) => wordnetExamples.get(`${lex.form.toLowerCase()}|${pos}`) ?? [])
        if (exampleOptions.length) { target.examples = [{ text: exampleOptions[ownIndex] ?? exampleOptions[0] }]; changed++ }
      }
      if (!target.definition) unresolved.push(own.id)
    }
    if (createdSenses.length) next.senses.push(...createdSenses)
    if (v.write) await vault.saveContent(next)
    return { root, dryRun: !v.write, changed, enriched: [...new Set(enriched)].length, wordnetDefinitions: wordnetCount, splitSenses: splitCount, unresolvedDefinitions: unresolved.length, unresolvedSample: unresolved.slice(0, 50) }
  }
  if (cmd === 'edit') {
    if (!arg || !v.write) throw Error('edit 必須指定 SENSE_ID 並加上 --write')
    const target = data.senses.find((s) => s.id === arg)
    if (!target) throw Error('找不到詞義')
    const patch: Record<string, unknown> = {}
    if (v.definition !== undefined) patch.definition = v.definition
    if (v['definition-translation'] !== undefined) {
      const separator = v['definition-translation'].indexOf('=')
      if (separator < 1) throw Error('--definition-translation 格式應為 LANG=TEXT')
      const lang = v['definition-translation'].slice(0, separator); const text = v['definition-translation'].slice(separator + 1).trim()
      if (!isKnownLanguage(lang) || !text) throw Error('definition translation 的語言或文字無效')
      patch.definitionTranslations = { ...target.definitionTranslations, [lang]: text }
    }
    if (v.note !== undefined) patch.note = v.note
    if (v.example !== undefined) patch.examples = [...target.examples, { text: v.example }]
    if (v['part-of-speech'] !== undefined) patch.partOfSpeech = v['part-of-speech']
    if (v.register !== undefined) patch.register = v.register
    if (v.pronunciation !== undefined) patch.pronunciation = v.pronunciation
    if (v.collocation !== undefined) patch.collocations = v.collocation.split(',').map((x) => x.trim()).filter(Boolean)
    if (!Object.keys(patch).length) throw Error('edit 至少要提供一個欄位')
    const next = structuredClone(data); Object.assign(next.senses.find((s) => s.id === arg)!, patch)
    await vault.saveContent(next); return { root, edited: arg, fields: Object.keys(patch) }
  }
  if (cmd === 'merge') {
    if (!arg || !v.target || !v.write) throw Error('merge 必須指定來源、--target 目標以及 --write')
    const result = mergeSenses(data, await vault.loadProgress(), await vault.loadPracticeSessions(), await vault.loadReviews(), arg, v.target)
    if (typeof result === 'string') throw Error(`無法合併：${result}`)
    await vault.saveContent(result.content)
    await vault.saveProgress(result.progress)
    await vault.savePracticeSessions(result.practiceSessions)
    if (result.report !== undefined) await vault.saveReviewReport(result.content.lexemes.find((l) => l.id === result.impact.lexemeId)!.id, result.report ?? undefined)
    return { root, merged: arg, into: v.target, impact: result.impact }
  }
  if (cmd === 'search') {
    const q = arg.trim().toLowerCase()
    const found = scoped.filter(l => l.form.toLowerCase().includes(q))
      .sort((a,b) => Number(b.form.toLowerCase() === q) - Number(a.form.toLowerCase() === q))
    return { root, total: found.length, results: found.slice(0, limit).map(lexeme => ({ lexeme, senses: graph.sensesOf(lexeme.id) })) }
  }

  const base = { format: 'noema', version: EXCHANGE_VERSION }
  let raw: unknown
  const resolutions: Record<string, 'incoming'> = {}
  if (cmd === 'import') raw = JSON.parse(readFileSync(arg, 'utf8'))
  else if (cmd === 'add') {
    if (!v.lang) throw Error('請提供 --lang')
    const form = arg.trim()
    if (scoped.some(l => l.form.toLowerCase() === form.toLowerCase())) throw Error('已有同名詞，請使用 search 後再補充')
    const id = crypto.randomUUID()
    raw = { ...base, lexemes: [{ id, lang: v.lang, form }], senses: [{ lexemeId: id, source: 'manual',
      definition: v.definition?.trim(), examples: v.example ? [{ text: v.example.trim() }] : [] }] }
  } else if (!v.sense) {
    if (v.missing !== 'translation' || v.definition || v.write) throw Error(help)
    const missing = scoped.flatMap(lexeme => graph.sensesOf(lexeme.id)
      .filter(sense => !definitionIn({ lexeme, sense }, system))
      .map(sense => ({ form: lexeme.form, lang: lexeme.lang, senseId: sense.id, definition: sense.definition })))
    return { root, system, total: missing.length, results: missing.slice(0, limit) }
  } else {
    if (v.missing || v.limit || v.lang) throw Error(help)
    const word = graph.word(v.sense)
    if (!word || graph.isUnregistered(word.lexeme.id)) throw Error('找不到已註冊的詞義')
    if (!v.definition) {
      if (v.write) throw Error('請提供 --definition')
      return { root, prompt: buildSenseFillPrompt(graph, { senseId: v.sense, systemLang: system }) }
    }
    if (definitionIn(word, system)) throw Error('已有定義，未覆寫')
    const text = v.definition.trim()
    const patch = word.lexeme.lang === system ? { definition: text }
      : { definitionTranslations: { ...word.sense.definitionTranslations, [system]: text } }
    raw = { ...base, senses: [{ ...word.sense, ...patch }] }
    resolutions['senses:' + v.sense] = 'incoming'
  }

  const parsed = parseExchangeFile(raw)
  if (!parsed.ok) throw Object.assign(Error('交換格式錯誤'), { issues: parsed.issues })
  const { result, report } = mergeContent(data, parsed.value, resolutions)
  const { content, adopted } = adoptPlaceholders(result)
  const refs = [...checkReferences(result), ...checkReferences(content)]
  if (refs.length) throw Object.assign(Error('參照錯誤'), { issues: refs })
  if (v.write) {
    if (cmd === 'import' && report.conflicts.length) throw Object.assign(Error('匯入衝突，未寫入'), { report })
    await vault.saveContent(result)
  }
  const remaining = new Set(content.lexemes.map(l => l.id))
  const adoptedForms = result.lexemes.filter(l => !remaining.has(l.id)).map(l => ({ lang: l.lang, form: l.form }))
  return { root, dryRun: !v.write, adopted, adoptedForms, report }
}

try {
  console.log(JSON.stringify(await run(), null, 2))
} catch (error) {
  console.error(JSON.stringify({ ...(error instanceof Error ? error : {}), error: String(error) }))
  process.exitCode = 1
}
