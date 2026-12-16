/**
 * 一次性遷移：用法說明分語言之前，note 不分語言，作者的 note 幾乎都是用中文寫給印尼文、英文詞的。
 * 依新規則（docs/design/card-language-design.md〈對現有資料的影響〉）note 是原文，系統語言那一份在 noteTranslations。
 * 這裡把「詞不是這個語言、note 看起來是這個語言寫的」搬到 noteTranslations[lang]；看不出來的列出來讓人決定，不搬。
 * 純函式；實際執行見 tools/migrate-notes.ts（預設只預覽，不寫入）。
 */
import type { ContentData, Sense } from './model.ts'

/** 中文的判斷：有漢字。其他語言沒有可靠的判斷，只能人工看。 */
const HAN = /\p{Script=Han}/u
export function looksWrittenIn(text: string, lang: string): boolean | undefined {
  if (lang.startsWith('zh')) return HAN.test(text)
  return undefined
}

export interface NotesMigration {
  content: ContentData
  moved: { senseId: string; form: string; note: string }[]
  /** 看不出是不是這個語言、或 noteTranslations 已經有這個語言的版本：沒有搬 */
  skipped: { senseId: string; form: string; note: string; reason: string }[]
}

export function migrateNotes(content: ContentData, lang: string): NotesMigration {
  const lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
  const moved: NotesMigration['moved'] = []
  const skipped: NotesMigration['skipped'] = []
  const senses = content.senses.map((sense): Sense => {
    const lexeme = lexemes.get(sense.lexemeId)
    if (!sense.note || !lexeme || lexeme.lang === lang) return sense
    const entry = { senseId: sense.id, form: lexeme.form, note: sense.note }
    if (sense.noteTranslations?.[lang]) {
      skipped.push({ ...entry, reason: '已經有這個語言的用法說明' })
      return sense
    }
    const written = looksWrittenIn(sense.note, lang)
    if (written !== true) {
      if (written === undefined) skipped.push({ ...entry, reason: '看不出是哪個語言' })
      return sense
    }
    moved.push(entry)
    const { note, ...rest } = sense
    return { ...rest, noteTranslations: { ...sense.noteTranslations, [lang]: note } }
  })
  return { content: { ...content, senses }, moved, skipped }
}
