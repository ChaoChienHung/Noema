/** 語言註冊表：UI、驗證器與資料層都從這裡讀語言清單，不寫死。 */
export interface LanguageDef {
  /** BCP 47 語言代碼 */
  code: string
  /** 顯示名稱（用該語言本身書寫） */
  name: string
  /** 瀏覽器語音合成（Web Speech API）用的語言代碼 */
  speech: string
}

export const LANGUAGES: readonly LanguageDef[] = [
  { code: 'zh-Hant', name: '中文（繁體）', speech: 'zh-TW' },
  { code: 'en', name: 'English', speech: 'en-US' },
  { code: 'id', name: 'Bahasa Indonesia', speech: 'id-ID' },
  { code: 'ko', name: '한국어', speech: 'ko-KR' },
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

/** Symbol.readings 的標音方式標籤；沒列出的直接顯示鍵名。 */
export const READING_LABELS: Readonly<Record<string, string>> = {
  rr: '羅馬拼音',
  pinyin: '漢語拼音',
  zhuyin: '注音',
  ipa: 'IPA',
}

export function speechLang(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.speech ?? code
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code
}
