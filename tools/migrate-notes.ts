/**
 * 把舊的 note（用系統語言寫給外語詞的用法說明）搬到 noteTranslations[系統語言]。規則見 shared/migrateNotes.ts。
 *
 *   npx tsx tools/migrate-notes.ts <Vault 路徑> [--lang zh-Hant] [--write]
 *
 * 預設只預覽；加 --write 才寫入（經過 server/vault.ts，內容沒變的檔不重寫）。先在 Vault 的複本上跑。
 */
import path from 'node:path'
import { checkReferences } from '../shared/exchange.ts'
import { migrateNotes } from '../shared/migrateNotes.ts'
import { Vault } from '../server/vault.ts'

const args = process.argv.slice(2)
const root = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--lang')
const lang = args[args.indexOf('--lang') + 1] && args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'zh-Hant'
const write = args.includes('--write')
if (!root) {
  console.error('用法：npx tsx tools/migrate-notes.ts <Vault 路徑> [--lang zh-Hant] [--write]')
  process.exit(1)
}

const vault = new Vault(path.resolve(root))
await vault.init()
if ((await vault.loadQuarantine()).length) {
  console.error('Vault 有「待修正」的檔，先修好再遷移。')
  process.exit(1)
}
const { content, moved, skipped } = migrateNotes(await vault.loadContent(), lang)
for (const m of moved) console.log(`搬  ${m.form}  ${m.note.slice(0, 40)}`)
for (const s of skipped) console.log(`略過 ${s.form}（${s.reason}）  ${s.note.slice(0, 40)}`)
console.log(`\n${moved.length} 個用法說明搬到 noteTranslations["${lang}"]，${skipped.length} 個略過。`)
if (!write) {
  console.log('只是預覽；確認後加 --write 寫入。')
  process.exit(0)
}
const issues = checkReferences(content)
if (issues.length) {
  console.error('參照檢查失敗，沒有寫入：', issues.slice(0, 5))
  process.exit(1)
}
await vault.saveContent(content)
console.log('已寫入。')
