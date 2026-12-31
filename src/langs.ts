/**
 * 同時學好幾個語言：語言篩選與「這次用哪個語言」。設定見 src/settings.ts。
 */
import { LANGUAGES } from '../shared/languages.ts'
import type { ContentData } from '../shared/model.ts'
import type { StoredSettings } from './settings.ts'

/** 有內容（詞、字母、題目、文章、文法）的語言，依語言註冊表的順序。 */
export function contentLangs(content: ContentData): string[] {
  const used = new Set<string>([
    ...content.lexemes.map((l) => l.lang),
    ...content.symbols.map((s) => s.lang),
    ...content.questions.map((q) => q.lang),
    ...content.passages.map((p) => p.lang),
    ...content.grammar.map((g) => g.lang),
  ])
  return LANGUAGES.map((l) => l.code).filter((c) => used.has(c))
}

/** 語言篩選選到的語言：沒存（全選）是全部有內容的語言；存了就照存的（沒內容的語言略過，可能一個都沒有）。 */
export function activeLangs(settings: StoredSettings, available: readonly string[]): string[] {
  if (!settings.langs) return [...available]
  return available.filter((l) => settings.langs!.includes(l))
}

/**
 * 只能選一個語言的工作預設用哪個：語言篩選只選了一個語言時用它；否則用上次選的；
 * 再沒有就用篩選裡第一個不是系統語言的，最後才是第一個語言。
 */
export function defaultLang(settings: StoredSettings, available: readonly string[]): string {
  const active = activeLangs(settings, available)
  if (active.length === 1 && active.length < available.length) return active[0]
  if (settings.lastLang) return settings.lastLang
  return active.find((l) => l !== settings.systemLang) ?? active[0] ?? LANGUAGES.find((l) => l.code !== settings.systemLang)!.code
}
