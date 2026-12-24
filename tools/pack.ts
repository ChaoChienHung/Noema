/** 批次充實內建擴充包（content/library/、content/packs/）的指令；用法見 help 與 docs/workflows/pack-enrichment-workflow.md。 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { CARD_BATCH_LIMIT } from '../shared/cardBridge.ts'
import { ENRICH_BATCH_LIMIT } from '../shared/enrichBridge.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { QUESTION_TYPES } from '../shared/model.ts'
import type { QuestionType } from '../shared/questionBridge.ts'
import { readLibraryJson, readPackLists } from '../server/contentLibrary.ts'
import { toExchangeFile } from '../shared/exchange.ts'
import { emptyContent } from '../shared/model.ts'
import { checkLibrary, packBuilder } from '../shared/packLibrary.ts'
import { addWords, applyInput, cardsPrompt, dumpEdits, libraryTexts, loadLibrary, packStats, PackError, PACKS, questionsPrompt, wordsPrompt } from './packEdit.ts'

const help = `npm run -s pack -- <command>          PACK: ${Object.keys(PACKS).join(' | ')}
  stats [PACK]                         還缺多少關係、例句、題目
  prompt PACK cards                    補充已有的卡（例句、關係、缺的欄位）
      [--min-examples N]               改挑例句少於 N 句的卡
  prompt PACK questions                替還沒有題目的卡出題
      [--types mcq,fill_in_blank,…] [--count N]
  prompt PACK words --words "a, b"     新增字庫沒有的詞（名單不存在時 apply 會建立）
  add PACK [--words "a, b"] [--senses id,id]   把字庫已有的詞加進名單；預設只預覽，加 --write 才寫入
  export PACK                          匯出成獨立的交換檔（標準輸出）
  dump PACK [--words "a, b"]           匯出成可以直接改的 JSON
  apply PACK FILE|-                    解析回答或改好的檔案；預設只預覽，加 --write 才寫入
共用：[--words "a, b"] [--limit N] [--skip N] [--notes 文字] [--system CODE，預設 zh-Hant] [--dir 資料夾，預設 content]`

async function run(): Promise<string> {
  const str = { type: 'string' } as const
  const { positionals: [cmd, key, arg, ...extra], values: v } = parseArgs({
    allowPositionals: true,
    options: {
      words: str, senses: str, limit: str, skip: str, notes: str, system: str, types: str, count: str, 'min-examples': str, dir: str,
      write: { type: 'boolean' }, help: { type: 'boolean' },
    },
  })
  if (!cmd || v.help || cmd === 'help') return help
  const int = (name: 'limit' | 'skip' | 'count' | 'min-examples', min = 1) => {
    if (v[name] === undefined) return undefined
    const n = Number(v[name])
    if (!Number.isSafeInteger(n) || n < min) throw new PackError(`--${name} 必須是 ${min} 以上的整數`)
    return n
  }
  const system = v.system ?? 'zh-Hant'
  if (!isKnownLanguage(system)) throw new PackError(`未知語言：${system}`)
  if (extra.length) throw new PackError(`多餘的參數：${extra.join(' ')}`)
  if (v.write && cmd !== 'apply' && cmd !== 'add') throw new PackError('--write 只能用在 apply 與 add')
  const dir = v.dir ?? 'content'
  const { content, raw } = loadLibrary(await readLibraryJson(dir))
  const lists = await readPackLists(dir)
  const wrong = checkLibrary({ content, packs: lists })
  if (wrong.length) throw new PackError('字庫或名單有錯', wrong)
  const json = (value: unknown) => JSON.stringify(value, null, 2)

  if (cmd === 'stats' && !key) {
    return json(Object.fromEntries(Object.keys(PACKS).map((k) => {
      const list = lists.find((p) => p.id === k)
      return [k, list ? packStats(content, list, system) : '尚未建立']
    })))
  }
  if (!key || !Object.hasOwn(PACKS, key)) throw new PackError(`請指定內容包：${Object.keys(PACKS).join('、')}`)
  const pack = lists.find((p) => p.id === key) ?? PACKS[key]
  /** 只寫有變的檔，回傳寫了哪些 */
  const write = (next: typeof content, list: typeof pack) => {
    const files = [...libraryTexts(next, raw, list)].map(([name, text]) => [path.join(dir, name), text])
      .filter(([file, text]) => !existsSync(file) || readFileSync(file, 'utf8') !== text)
    for (const [file, text] of files) {
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(`${file}.tmp`, text)
    }
    for (const [file] of files) renameSync(`${file}.tmp`, file)
    return files.map(([file]) => file)
  }
  const words = v.words?.split(/[,，、\n]/).map((w) => w.trim()).filter(Boolean)
  if (words && !words.length) throw new PackError('--words 是空的')
  const select = { system, words, skip: int('skip', 0), notes: v.notes }

  if (cmd === 'stats') return json(packStats(content, pack, system))
  if (cmd === 'export') {
    const { contextSenses: _, ...data } = packBuilder({ content, packs: lists }, emptyContent(), system)(pack).data
    return json(toExchangeFile(data))
  }
  if (cmd === 'add') {
    const senseIds = v.senses?.split(',').map((s) => s.trim()).filter(Boolean)
    if (!words && !senseIds?.length) throw new PackError('請用 --words 或 --senses 指定要加入的詞')
    const { pack: next, listed } = addWords(content, pack, words ?? [], senseIds)
    return json({ listed, written: v.write && listed.length ? write(content, next) : [] })
  }
  if (cmd === 'dump') return json(dumpEdits(content, pack, { ...select, limit: int('limit') ?? Infinity }))
  if (cmd === 'prompt') {
    if (arg === 'cards') return cardsPrompt(content, pack, { ...select, limit: int('limit') ?? ENRICH_BATCH_LIMIT, minExamples: int('min-examples') })
    if (arg === 'words') {
      if (!words) throw new PackError('請用 --words 列出要新增的詞')
      return wordsPrompt(content, pack, { system, words, notes: v.notes, limit: int('limit') ?? CARD_BATCH_LIMIT })
    }
    if (arg === 'questions') {
      const types = (v.types ?? 'mcq,multi_select,fill_in_blank').split(',').map((t) => t.trim())
      const wrong = types.filter((t) => !(QUESTION_TYPES as readonly string[]).includes(t))
      if (wrong.length) throw new PackError(`未知題型：${wrong.join('、')}（可用 ${QUESTION_TYPES.join('、')}）`)
      return questionsPrompt(content, pack, { ...select, limit: int('limit') ?? 10, types: types as QuestionType[], count: int('count') })
    }
    throw new PackError('prompt 後面要接 cards、questions 或 words')
  }
  if (cmd === 'apply') {
    if (!arg) throw new PackError('請給檔案路徑，或用 - 從標準輸入讀')
    const now = new Date().toISOString()
    const { content: next, pack: list, ...result } = applyInput(content, pack, readFileSync(arg === '-' ? 0 : arg, 'utf8'), system, now)
    const changed = [...Object.values(result.report.added), ...Object.values(result.report.replaced)].some(Boolean) || result.listed.length > 0
    return json({ written: v.write && changed ? write(next, list) : [], ...result, stats: packStats(next, list, system) })
  }
  throw new PackError(`未知指令：${cmd}\n${help}`)
}

try {
  console.log(await run())
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  if (error instanceof PackError) for (const i of error.issues) console.error(`  ${i.path}：${i.message}`)
  process.exitCode = 1
}
