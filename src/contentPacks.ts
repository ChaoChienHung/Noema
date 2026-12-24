import { languageName } from '../shared/languages.ts'
import { defineMessages, messagesFor, type UiLang } from '../shared/i18n.ts'

/**
 * content/ 裡隨 Noema 附帶的內容包，建置時一起打包，在「內容包」分頁列出。使用者按下才匯入，不自動寫進 Vault。
 *   content/<name>.json                   主題內容包（概念、詞、題目）
 *   content/stories/<storyId>.json        學習路線的故事（多語言，章、集、劇本與各語言的課）
 *   content/languages/<lang>/course.json  語言課程：該語言的字母與音標、題目，指向故事的集
 * 語言課程不單獨列出故事：加入語言課程時連同所有故事一起匯入，參照才完整。
 */
const modules = import.meta.glob<Record<string, unknown>>('../content/**/*.json', { eager: true, import: 'default' })

export interface ContentPack {
  path: string
  label: string
  lang?: string
  data: Record<string, unknown>
}

const PACK_LABELS = defineMessages<Readonly<Record<string, string>>>({
  'zh-Hant': {
    'gre-vocabulary.json': 'Graduate Record Examination (GRE) Vocabulary',
    'ielts-vocabulary.json': 'IELTS Vocabulary',
    'toefl-vocabulary.json': 'TOEFL Vocabulary',
    'junior-high-vocabulary.json': '國中核心單字',
    'senior-high-vocabulary.json': '高中核心單字',
  },
  en: {
    'gre-vocabulary.json': 'Graduate Record Examination (GRE) Vocabulary',
    'ielts-vocabulary.json': 'IELTS Vocabulary',
    'toefl-vocabulary.json': 'TOEFL Vocabulary',
    'junior-high-vocabulary.json': 'Junior High Core Vocabulary',
    'senior-high-vocabulary.json': 'Senior High Core Vocabulary',
  },
})

/** 主題內容包的名稱（跟著介面語言）；語言包顯示語言名稱 */
export function packLabel(pack: ContentPack, lang: UiLang): string {
  return pack.lang ? languageName(pack.lang) : (messagesFor(PACK_LABELS, lang)[pack.path] ?? pack.path)
}

const entries = Object.entries(modules).map(([file, data]) => ({ path: file.replace('../content/', ''), data }))
const stories = entries.filter((e) => e.path.startsWith('stories/')).flatMap((e) => (e.data.stories as unknown[]) ?? [])

export const CONTENT_PACKS: ContentPack[] = entries
  .filter((e) => !e.path.startsWith('stories/'))
  .map(({ path, data }) => {
    const course = path.match(/^languages\/([^/]+)\/course\.json$/)
    if (course) {
      return {
        path,
        label: languageName(course[1]),
        lang: course[1],
        data: { ...data, stories: [...((data.stories as unknown[]) ?? []), ...stories] },
      }
    }
    return { path, label: PACK_LABELS['zh-Hant'][path] ?? path, data }
  })
  .sort((a, b) => Number(a.lang !== undefined) - Number(b.lang !== undefined) || a.label.localeCompare(b.label))
