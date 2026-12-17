/**
 * 把寫在定義開頭的詞性（「（動詞）…」「(n.) …」）搬到詞義的 partOfSpeech 欄位；
 * 再把照詞性分開寫的詞讀音（「/a/ (v.); /b/ (n.)」）拆到各個意思的 pronunciation。規則見 shared/partOfSpeech.ts。
 *
 *   npx tsx tools/migrate-part-of-speech.ts <Vault 路徑> [--write]
 *
 * 預設只預覽；加 --write 才寫入（經過 server/vault.ts，內容沒變的檔不重寫）。先在 Vault 的複本上跑。
 */
import path from 'node:path'
import { checkReferences } from '../shared/exchange.ts'
import { extractPartOfSpeech, splitPronunciation } from '../shared/partOfSpeech.ts'
import { Vault } from '../server/vault.ts'

const args = process.argv.slice(2)
const root = args.find((a) => !a.startsWith('--'))
const write = args.includes('--write')
if (!root) {
  console.error('用法：npx tsx tools/migrate-part-of-speech.ts <Vault 路徑> [--write]')
  process.exit(1)
}

const vault = new Vault(path.resolve(root))
await vault.init()
if ((await vault.loadQuarantine()).length) {
  console.error('Vault 有「待修正」的檔，先修好再遷移。')
  process.exit(1)
}
const content = await vault.loadContent()
let changed = 0
const senses = content.senses.map((s) => {
  const next = extractPartOfSpeech(s)
  if (next !== s) {
    changed++
    const zh = (x: typeof s) => x.definitionTranslations?.['zh-Hant'] ?? x.definition
    console.log(`${s.id}  ${next.partOfSpeech}\n  ${zh(s)}\n→ ${zh(next)}`)
  }
  return next
})
let lexemes = content.lexemes
const bySense = new Map(senses.map((s) => [s.id, s]))
lexemes = lexemes.map((l) => {
  const split = splitPronunciation(l, senses.filter((s) => s.lexemeId === l.id))
  if (!split) return l
  changed++
  for (const s of split.senses) bySense.set(s.id, s)
  console.log(`${l.id}  讀音拆到各個意思：${split.senses.map((s) => `${s.partOfSpeech} ${s.pronunciation}`).join('；')}`)
  return split.lexeme
})
const finalSenses = senses.map((s) => bySense.get(s.id)!)
console.log(`\n共 ${changed} 處要改。`)
if (!write || !changed) {
  console.log(changed ? '只是預覽；確認後加 --write 寫入。' : '沒有要改的。')
  process.exit(0)
}
const next = { ...content, lexemes, senses: finalSenses }
const issues = checkReferences(next)
if (issues.length) {
  console.error('參照檢查失敗，沒有寫入：', issues.slice(0, 5))
  process.exit(1)
}
await vault.saveContent(next)
console.log('已寫入。')
