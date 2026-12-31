import { languageName } from '../shared/languages.ts'
import type { UiLang } from '../shared/i18n.ts'
import { missingGrammar } from '../shared/grammar.ts'
import type { ContentData } from '../shared/model.ts'
import type { PackSummary } from '../shared/packLibrary.ts'

/**
 * content/ 裡的語言課程，建置時一起打包，在「內容包」分頁列出。使用者按下才匯入，不自動寫進 Vault。
 *   content/stories/<storyId>.json        篇章的故事（多語言，章、集、劇本與各語言的課）
 *   content/languages/<lang>/course.json  語言課程：該語言的字母與音標、文法點、題目；有些指向故事的集
 * 語言課程不單獨列出故事：加入語言課程時連同所有故事一起匯入，參照才完整。
 * 主題的內建擴充包（content/library/、content/packs/）很大，不打包：打開時才向本機伺服器取（api.pack）。
 */
const modules = import.meta.glob<Record<string, unknown>>(['../content/languages/**/*.json', '../content/stories/*.json'], { eager: true, import: 'default' })

export interface ContentPack {
  path: string
  label: string
  lang?: string
  data: Record<string, unknown>
}

/** 內容包的名稱：語言包顯示語言名稱，內建擴充包用名單裡的名稱 */
export function packLabel(pack: Pick<ContentPack, 'lang' | 'label'>): string {
  return pack.lang ? languageName(pack.lang) : pack.label
}

/** 內建擴充包（字庫加名單）在畫面上的識別；和語言包的路徑不會重複 */
export const libraryPackPath = (id: string) => `packs/${id}`

export const libraryPackLabel = (pack: Pick<PackSummary, 'id' | 'label'>, lang: UiLang) => pack.label[lang] ?? pack.label.en ?? pack.id

const entries = Object.entries(modules).map(([file, data]) => ({ path: file.replace('../content/', ''), data }))
const stories = entries.filter((e) => e.path.startsWith('stories/')).flatMap((e) => (e.data.stories as unknown[]) ?? [])

export const CONTENT_PACKS: ContentPack[] = entries
  .filter((e) => !e.path.startsWith('stories/'))
  .map(({ path, data }) => {
    const lang = path.split('/')[1]
    return { path, label: languageName(lang), lang, data: { ...data, stories: [...((data.stories as unknown[]) ?? []), ...stories] } }
  })
  .sort((a, b) => a.label.localeCompare(b.label))

/** 哪些語言包有文法點 */
export const grammarPackLangs: readonly string[] = CONTENT_PACKS.filter((p) => (p.data.grammar as unknown[] | undefined)?.length).map((p) => p.lang!)

/** 語言包裡還沒加入的文法點（shared/grammar.ts） */
export const grammarPack = (lang: string, content: Pick<ContentData, 'grammar'>) =>
  missingGrammar(CONTENT_PACKS.find((p) => p.lang === lang)?.data ?? {}, content)
