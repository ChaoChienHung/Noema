/** 語言註冊表：UI、驗證器與資料層都從這裡讀語言清單，不寫死。 */
export interface LanguageDef {
  /** BCP 47 語言代碼 */
  code: string
  /** 顯示名稱（用該語言本身書寫） */
  name: string
}

export const LANGUAGES: readonly LanguageDef[] = [
  { code: 'zh-Hant', name: '中文（繁體）' },
  { code: 'en', name: 'English' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'ko', name: '한국어' },
]

export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map((l) => l.code)

export function isKnownLanguage(code: string): boolean {
  return LANGUAGE_CODES.includes(code)
}

/**
 * Lexeme.langData 裡要顯示在詞旁邊的欄位與標籤；其他欄位只存不顯示。
 * 例：中文量詞 measureWord、韓文漢字詞的 hanja（中文母語者看漢字很快就能猜到意思）。
 */
export const LANG_DATA_LABELS: Readonly<Record<string, string>> = {
  measureWord: '量詞',
  hanja: '漢字',
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code
}
