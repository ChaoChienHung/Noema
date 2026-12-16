/**
 * 一次性轉換：卡庫之前，沒有進度的單字卡是「還沒學、今天到期」；卡庫之後沒有進度＝已鎖定，不會自動進複習。
 * 為了不讓作者的複習量突然變少，把「不是系統語言、有系統語言定義、沒有進度」的卡轉成學習中（今天到期的新進度）。
 * 系統語言的詞（以前只是翻譯、不是卡）維持已鎖定。規則見 docs/design/card-library-design.md〈確認過的細節〉第 5 點。
 * 純函式；實際執行見 tools/activate-cards.ts（預設只預覽）。
 */
import { reviewKey } from './exchange.ts'
import { definitionIn, type WordSense } from './graph.ts'
import type { ContentData, ReviewState } from './model.ts'
import { setLocked } from './srs.ts'

export function activateCards(content: ContentData, progress: ReviewState[], systemLang: string, now = new Date()) {
  const have = new Set(progress.map(reviewKey))
  const lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
  const activated: WordSense[] = []
  const added: ReviewState[] = []
  for (const sense of content.senses) {
    const lexeme = lexemes.get(sense.lexemeId)
    if (!lexeme || lexeme.lang === systemLang) continue
    const item = { itemType: 'sense' as const, itemId: sense.id }
    if (have.has(reviewKey(item)) || !definitionIn({ lexeme, sense }, systemLang)) continue
    activated.push({ lexeme, sense })
    added.push(setLocked(undefined, item, false, now)!)
  }
  return { progress: [...progress, ...added], activated }
}
