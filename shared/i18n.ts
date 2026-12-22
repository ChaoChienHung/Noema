/**
 * 介面語言（作者決定，2026-12-17）：介面跟著系統語言。中文（zh-*）用繁體中文；英文、印尼文與韓文選用對應介面語言，尚未翻譯的訊息回退英文。語言名稱照樣用各語言自己的寫法（shared/languages.ts）。
 *
 * 文字放在用它的檔案裡：`const M = defineMessages({ 'zh-Hant': {…}, en: {…} })`，
 * 英文的鍵與函式型別由中文那份推導，少一個鍵或參數不對就編譯不過。需要代入數字或詞的用函式。
 * 前端用 src/i18n.tsx 的 useMessages(M)；伺服器與 shared 用 messagesFor(M, lang)。
 */
export const UI_LANGS = ['zh-Hant', 'en', 'id', 'ko'] as const
export type UiLang = (typeof UI_LANGS)[number]

/** 系統語言 → 介面語言：中文用中文，未支援的語言使用英文；沒給（例：沒帶語言的請求）時用預設的系統語言，中文 */
export function uiLangOf(systemLang: string | undefined): UiLang {
  if (!systemLang) return 'zh-Hant'
  const lang = systemLang.toLowerCase()
  if (lang.startsWith('zh')) return 'zh-Hant'
  if (lang === 'id' || lang.startsWith('id-')) return 'id'
  if (lang === 'ko' || lang.startsWith('ko-')) return 'ko'
  return 'en'
}

export type Catalog<T> = { 'zh-Hant': T; en: NoInfer<T>; id?: NoInfer<T>; ko?: NoInfer<T> }

export function defineMessages<T>(catalog: Catalog<T>): Required<Catalog<T>> {
  return { ...catalog, id: catalog.id ?? catalog.en, ko: catalog.ko ?? catalog.en }
}

/** 取某個介面語言的文字；lang 可以是任何系統語言代碼 */
export function messagesFor<T>(catalog: Catalog<T>, lang: string | undefined): T {
  const key = UI_LANGS.includes(lang as UiLang) ? (lang as UiLang) : uiLangOf(lang)
  return catalog[key] ?? catalog.en
}
