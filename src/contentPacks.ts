import { languageName } from '../shared/languages.ts'

/**
 * content/ 裡隨 Noema 附帶的內容包，建置時一起打包，在「內容包」分頁列出。使用者按下才匯入，不自動寫進 Vault。
 *   content/<name>.json                   主題內容包（概念、詞、題目）
 *   content/stories/<storyId>.json        學習路線的故事（多語言，章、單元、劇本與各語言的課）
 *   content/languages/<lang>/course.json  語言課程：該語言的字母與音標、題目，指向故事的單元
 * 語言課程不單獨列出故事：加入語言課程時連同所有故事一起匯入，參照才完整。
 */
const modules = import.meta.glob<Record<string, unknown>>('../content/**/*.json', { eager: true, import: 'default' })

export interface ContentPack {
  path: string
  label: string
  lang?: string
  data: Record<string, unknown>
}

const PACK_LABELS: Record<string, string> = {
  'sample-food.json': '範例：食物與基本形容詞',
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
        label: `${languageName(course[1])} 學習路線`,
        lang: course[1],
        data: { ...data, stories: [...((data.stories as unknown[]) ?? []), ...stories] },
      }
    }
    return { path, label: PACK_LABELS[path] ?? path, data }
  })
  .sort((a, b) => Number(a.lang !== undefined) - Number(b.lang !== undefined) || a.label.localeCompare(b.label))
