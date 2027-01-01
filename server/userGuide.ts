import { readFile } from 'node:fs/promises'
import { USER_GUIDE_REL_PATH } from '../shared/helpBridge.ts'
import { uiLangOf } from '../shared/i18n.ts'

/** 使用手冊：說明視窗與 AI 協助共用，依介面語言選檔案 */
export async function loadUserGuide(language?: string): Promise<{ title: string; path: string; content: string }> {
  const uiLang = uiLangOf(language)
  const path = uiLang === 'id' || uiLang === 'ko' ? `docs/guide/user-guide.${uiLang}.md` : USER_GUIDE_REL_PATH
  const content = await readFile(new URL(`../${path}`, import.meta.url), 'utf8')
  const firstHeading = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('# '))
  return { title: firstHeading ? firstHeading.slice(2).trim() : 'Noema User Guide', path, content }
}
