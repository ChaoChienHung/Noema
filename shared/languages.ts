import { defineMessages } from './i18n.ts'
/** 語言註冊表：UI、驗證器與資料層都從這裡讀語言清單，不寫死。 */
export interface LanguageDef {
  /** BCP 47 語言代碼 */
  code: string
  /** 顯示名稱（用該語言本身書寫） */
  name: string
  /** 瀏覽器語音合成（Web Speech API）用的語言代碼 */
  speech: string
  /** 詞由一個個字母組成、夠長，可以出填字遊戲（中文與韓文的詞大多只有兩三個字，格子太少） */
  crossword?: boolean
}

export const LANGUAGES: readonly LanguageDef[] = [
  { code: 'zh-Hant', name: '中文（繁體）', speech: 'zh-TW' },
  { code: 'en', name: 'English', speech: 'en-US', crossword: true },
  { code: 'id', name: 'Bahasa Indonesia', speech: 'id-ID', crossword: true },
  { code: 'ko', name: '한국어', speech: 'ko-KR' },
]

export const CROSSWORD_LANGUAGES: readonly string[] = LANGUAGES.filter((l) => l.crossword).map((l) => l.code)

export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map((l) => l.code)

export function isKnownLanguage(code: string): boolean {
  return LANGUAGE_CODES.includes(code)
}

/**
 * Lexeme.langData 裡要顯示在詞旁邊的欄位與標籤；其他欄位只存不顯示。
 * 例：中文量詞 measureWord、韓文漢字詞的 hanja（中文母語者看漢字很快就能猜到意思）。
 */
export const LANG_DATA_LABELS = defineMessages<Readonly<Record<string, string>>>({
  'zh-Hant': { measureWord: '量詞', hanja: '漢字' },
  en: { measureWord: 'Measure word', hanja: 'Hanja' },
})

/** Symbol.readings 的標音方式標籤；沒列出的直接顯示鍵名。 */
export const READING_LABELS = defineMessages<Readonly<Record<string, string>>>({
  'zh-Hant': { rr: '羅馬拼音', pinyin: '漢語拼音', zhuyin: '注音', ipa: 'IPA' },
  en: { rr: 'Romanization', pinyin: 'Pinyin', zhuyin: 'Zhuyin', ipa: 'IPA' },
})

/**
 * AI 寫讀音（pronunciation）時用的標音方式，給 Prompt 用；沒列出的語言照拼寫就讀得出來，不用標。
 * 例：繁體中文用注音（作者決定，2026-12-19；漢語拼音留給簡體中文，轉換見 shared/zhuyin.ts），英文用 IPA。
 */
export const PRONUNCIATION_STYLES = defineMessages<Readonly<Record<string, string>>>({
  'zh-Hant': {
    'zh-Hant': '注音符號，標聲調（一聲不標、輕聲 ˙ 在前）、字間空一格（例：ㄞ ㄉㄠˋ）',
    en: 'IPA，前後加斜線（例：/ˈtʃerɪʃ/）',
    ko: '韓文羅馬拼音（例：saranghada）',
  },
  en: {
    'zh-Hant': 'Zhuyin (Bopomofo) with tone marks (first tone unmarked, neutral ˙ in front), one space between syllables (e.g. ㄞ ㄉㄠˋ)',
    en: 'IPA between slashes (e.g. /ˈtʃerɪʃ/)',
    ko: 'Revised Romanization (e.g. saranghada)',
  },
})

export function speechLang(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.speech ?? code
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code
}
