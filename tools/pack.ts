/** 批次充實 content/ 內容包的指令；用法見 help 與 docs/workflows/pack-enrichment-workflow.md。 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { CARD_BATCH_LIMIT } from '../shared/cardBridge.ts'
import { ENRICH_BATCH_LIMIT } from '../shared/enrichBridge.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { QUESTION_TYPES } from '../shared/model.ts'
import type { QuestionType } from '../shared/questionBridge.ts'
import { applyInput, cardsPrompt, dumpEdits, loadPack, packStats, packText, PackError, PACKS, questionsPrompt, wordsPrompt } from './packEdit.ts'

const help = `npm run -s pack -- <command>          PACK: ${Object.keys(PACKS).join(' | ')}
  stats [PACK]                         還缺多少關係、例句、題目
  prompt PACK cards                    補充已有的卡（例句、關係、缺的欄位）
      [--min-examples N]               改挑例句少於 N 句的卡
  prompt PACK questions                替還沒有題目的卡出題
      [--types mcq,fill_in_blank,…] [--count N]
  prompt PACK words --words "a, b"     新增詞（內容包不存在時 apply 會建立）
  dump PACK [--words "a, b"]           匯出成可以直接改的 JSON
  apply PACK FILE|-                    解析回答或改好的檔案；預設只預覽，加 --write 才寫入
共用：[--words "a, b"] [--limit N] [--skip N] [--notes 文字] [--system CODE，預設 zh-Hant] [--dir 資料夾，預設 content]`

function run(): string {
  const str = { type: 'string' } as const
  const { positionals: [cmd, key, arg, ...extra], values: v } = parseArgs({
    allowPositionals: true,
    options: {
      words: str, limit: str, skip: str, notes: str, system: str, types: str, count: str, 'min-examples': str, dir: str,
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
  if (v.write && cmd !== 'apply') throw new PackError('--write 只能用在 apply')
  const fileOf = (k: string) => path.join(v.dir ?? 'content', PACKS[k].file)
  const read = (k: string) => (existsSync(fileOf(k)) ? readFileSync(fileOf(k), 'utf8') : undefined)
  const json = (value: unknown) => JSON.stringify(value, null, 2)

  if (cmd === 'stats' && !key) {
    return json(Object.fromEntries(Object.keys(PACKS).map((k) => [k, read(k) === undefined ? '尚未建立' : packStats(loadPack(read(k)).content, system)])))
  }
  if (!key || !Object.hasOwn(PACKS, key)) throw new PackError(`請指定內容包：${Object.keys(PACKS).join('、')}`)
  const info = PACKS[key]
  const pack = loadPack(read(key))
  const words = v.words?.split(/[,，、\n]/).map((w) => w.trim()).filter(Boolean)
  if (words && !words.length) throw new PackError('--words 是空的')
  const select = { system, words, skip: int('skip', 0), notes: v.notes }

  if (cmd === 'stats') return json(packStats(pack.content, system))
  if (cmd === 'dump') return json(dumpEdits(pack.content, info, { ...select, limit: int('limit') ?? Infinity }))
  if (cmd === 'prompt') {
    if (arg === 'cards') return cardsPrompt(pack.content, info, { ...select, limit: int('limit') ?? ENRICH_BATCH_LIMIT, minExamples: int('min-examples') })
    if (arg === 'words') {
      if (!words) throw new PackError('請用 --words 列出要新增的詞')
      return wordsPrompt(pack.content, info, { system, words, notes: v.notes, limit: int('limit') ?? CARD_BATCH_LIMIT })
    }
    if (arg === 'questions') {
      const types = (v.types ?? 'mcq,multi_select,fill_in_blank').split(',').map((t) => t.trim())
      const wrong = types.filter((t) => !(QUESTION_TYPES as readonly string[]).includes(t))
      if (wrong.length) throw new PackError(`未知題型：${wrong.join('、')}（可用 ${QUESTION_TYPES.join('、')}）`)
      return questionsPrompt(pack.content, info, { ...select, limit: int('limit') ?? 10, types: types as QuestionType[], count: int('count') })
    }
    throw new PackError('prompt 後面要接 cards、questions 或 words')
  }
  if (cmd === 'apply') {
    if (!arg) throw new PackError('請給檔案路徑，或用 - 從標準輸入讀')
    const now = new Date().toISOString()
    const { content, ...result } = applyInput(pack.content, key, info, readFileSync(arg === '-' ? 0 : arg, 'utf8'), system, now)
    const changed = [...Object.values(result.report.added), ...Object.values(result.report.replaced)].some(Boolean)
    if (v.write && changed) {
      const temp = `${fileOf(key)}.tmp`
      writeFileSync(temp, packText(content, pack.raw, now))
      renameSync(temp, fileOf(key))
    }
    return json({ file: fileOf(key), written: !!v.write && changed, ...result, stats: packStats(content, system) })
  }
  throw new PackError(`未知指令：${cmd}\n${help}`)
}

try {
  console.log(run())
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  if (error instanceof PackError) for (const i of error.issues) console.error(`  ${i.path}：${i.message}`)
  process.exitCode = 1
}
