/**
 * 把題目舊格式的說明文字（作答說明、提示、解析寫成字串）搬成以語言為鍵，和卡片的定義一樣。
 * 語言用題目的 systemLang，沒有就用 --lang（預設 zh-Hant）；搬完拿掉 systemLang。規則見 shared/questionText.ts。
 *
 *   npx tsx tools/migrate-question-text.ts <Vault 路徑> [--lang zh-Hant] [--write]
 *
 * 預設只預覽；加 --write 才寫入（經過 server/vault.ts，內容沒變的檔不重寫）。先在 Vault 的複本上跑。
 */
import path from 'node:path'
import { checkReferences } from '../shared/exchange.ts'
import { localizeQuestion } from '../shared/questionText.ts'
import { Vault } from '../server/vault.ts'

const args = process.argv.slice(2)
const root = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--lang')
const lang = args.includes('--lang') && args[args.indexOf('--lang') + 1] ? args[args.indexOf('--lang') + 1] : 'zh-Hant'
const write = args.includes('--write')
if (!root) {
  console.error('用法：npx tsx tools/migrate-question-text.ts <Vault 路徑> [--lang zh-Hant] [--write]')
  process.exit(1)
}

const vault = new Vault(path.resolve(root))
await vault.init()
if ((await vault.loadQuarantine()).length) {
  console.error('Vault 有「待修正」的檔，先修好再遷移。')
  process.exit(1)
}
const content = await vault.loadContent()
const byLang = new Map<string, number>()
const questions = content.questions.map((q) => {
  const next = localizeQuestion(q, lang)
  if (next !== q) byLang.set(q.systemLang ?? lang, (byLang.get(q.systemLang ?? lang) ?? 0) + 1)
  return next
})
const moved = [...byLang.values()].reduce((a, b) => a + b, 0)
for (const [l, n] of byLang) console.log(`${n} 題的說明文字存成「${l}」`)
console.log(`\n共 ${moved} 題要改，${content.questions.length - moved} 題不用動。`)
if (!write || !moved) {
  console.log(moved ? '只是預覽；確認後加 --write 寫入。' : '沒有要改的。')
  process.exit(0)
}
const next = { ...content, questions }
const issues = checkReferences(next)
if (issues.length) {
  console.error('參照檢查失敗，沒有寫入：', issues.slice(0, 5))
  process.exit(1)
}
await vault.saveContent(next)
console.log('已寫入。')
