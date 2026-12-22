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

const help = `npm run -s noema -- <command> [--vault PATH]
  stats | validate
  search TEXT [--lang CODE] [--limit N]
  add FORM --lang CODE [--definition TEXT] [--example TEXT]
  import FILE.json
  enrich --missing translation [--lang CODE] [--system CODE] [--limit N]
  enrich --sense ID [--system CODE] [--definition TEXT]
JSON output. Default system language: zh-Hant. Changes preview by default (--dry-run).
Use --write to save. Stop other writers first. No network requests.`

async function run() {
  const str = { type: 'string' } as const
  const flag = { type: 'boolean' } as const
  const { positionals: [cmd, arg, ...extra], values: v } = parseArgs({
    allowPositionals: true,
    options: { vault: str, lang: str, system: str, definition: str, example: str, limit: str,
      missing: str, sense: str, write: flag, 'dry-run': flag, help: flag },
  })
  if (!cmd || v.help || cmd === 'help') return { help }
  const allowed = new Map([
    ['validate', []], ['stats', []], ['search', ['lang', 'limit']],
    ['add', ['lang', 'definition', 'example']], ['import', []],
    ['enrich', ['lang', 'system', 'missing', 'limit', 'sense', 'definition']],
  ])
  const options = allowed.get(cmd)
  if (!options || extra.length || ['add', 'import', 'search'].includes(cmd) !== (arg !== undefined)) throw Error(help)
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'string' && !value.trim()) throw Error('空白參數 --' + key)
    if (key === 'vault' || options.includes(key)) continue
    if (['write', 'dry-run'].includes(key) && ['import', 'add', 'enrich'].includes(cmd)) continue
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
