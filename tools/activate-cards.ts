/**
 * 卡庫的一次性轉換：把以前「還沒學」的單字卡轉成學習中（今天到期）。規則見 shared/activateCards.ts。
 *
 *   npx tsx tools/activate-cards.ts <Vault 路徑> [--lang zh-Hant] [--write]
 *
 * 預設只預覽；加 --write 才寫入 progress/review-states.json（經過 server/vault.ts）。先在 Vault 的複本上跑。
 */
import path from 'node:path'
import { activateCards } from '../shared/activateCards.ts'
import { Vault } from '../server/vault.ts'

const args = process.argv.slice(2)
const root = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--lang')
const lang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'zh-Hant'
if (!root) {
  console.error('用法：npx tsx tools/activate-cards.ts <Vault 路徑> [--lang zh-Hant] [--write]')
  process.exit(1)
}
const vault = new Vault(path.resolve(root))
await vault.init()
const { progress, activated } = activateCards(await vault.loadContent(), await vault.loadProgress(), lang)
const byLang = new Map<string, number>()
for (const w of activated) byLang.set(w.lexeme.lang, (byLang.get(w.lexeme.lang) ?? 0) + 1)
console.log(`${activated.length} 張卡轉成學習中（今天到期）：${[...byLang].map(([l, n]) => `${l} ${n}`).join('、') || '無'}`)
for (const w of activated.slice(0, 20)) console.log(`  ${w.lexeme.lang}  ${w.lexeme.form}`)
if (!args.includes('--write')) {
  console.log('只是預覽；確認後加 --write 寫入。')
  process.exit(0)
}
await vault.saveProgress(progress)
console.log('已寫入。')
