/**
 * 手機 App 自己處理、不經過電腦的部分（docs/specs/device-sync-spec.md）。只有 `npm run build:app` 會載入。
 * 同步用原生的 HTTP：App 的網頁和電腦不同源，走瀏覽器的 fetch 會被擋。
 */
import { CapacitorHttp } from '@capacitor/core'
import guideId from '../docs/guide/user-guide.id.md?raw'
import guideKo from '../docs/guide/user-guide.ko.md?raw'
import guideZh from '../docs/guide/user-guide.md?raw'
import { adoptPlaceholders } from '../shared/placeholders.ts'
import { checkReferences, filterContent, mergeContent, parseExchangeFile, parseProgressFile, reviewKey, toExchangeFile, toProgressFile } from '../shared/exchange.ts'
import { uiLangOf } from '../shared/i18n.ts'
import { localizeIssues } from '../shared/issueText.ts'
import { ENTITY_KINDS } from '../shared/model.ts'
import { ApiError, apiLanguage, apiMessage, type AppClient } from './api.ts'
import { loadComputer } from './computer.ts'
import { offline } from './offline.ts'

/** 單字以外的內容只能在第一次同步前匯入：同步只會送單字與複習 */
const WORDS: readonly string[] = ['lexemes', 'senses', 'relations']

const snapshot = async () => {
  const s = await offline.snapshot()
  if (!s) throw new ApiError(apiMessage('notInApp'))
  return s
}

export const appClient: AppClient = {
  syncFetch(path, { method = 'GET', headers, body, timeout }) {
    const origin = loadComputer()
    if (!origin) return undefined
    return CapacitorHttp.request({
      url: origin + path, method, headers, data: body, responseType: 'json', connectTimeout: Math.min(timeout, 10_000), readTimeout: timeout,
      // 不跟著轉址走，複習資料只送到使用者填的那台電腦
      disableRedirects: true,
    }).then(({ status, data }) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => (typeof data === 'string' ? JSON.parse(data) : data) as unknown,
    }))
  },

  async importContent(file, dryRun, replaces) {
    const parsed = parseExchangeFile(file)
    if (!parsed.ok) throw new ApiError(apiMessage('badFile'), localizeIssues(parsed.issues, apiLanguage()))
    const { content } = await snapshot()
    const words = ENTITY_KINDS.every((kind) => WORDS.includes(kind) || !parsed.value[kind].length)
    // 改掉原有的卡要在電腦上做，不然下次同步會被電腦的蓋掉
    if (replaces || (!offline.local && !words)) throw new ApiError(apiMessage('notInApp'))
    const merged = mergeContent(content, parsed.value)
    const result = adoptPlaceholders(merged.result).content
    const issues = checkReferences(result)
    if (issues.length) throw new ApiError(apiMessage('badFile'), localizeIssues(issues, apiLanguage()))
    if (!dryRun) {
      if (offline.local) await offline.saveLocal({ content: result })
      else await offline.addWord(parsed.value)
    }
    return { ok: true, dryRun, report: merged.report }
  },

  async importProgress(file) {
    const parsed = parseProgressFile(file)
    if (!parsed.ok) throw new ApiError(apiMessage('badFile'), localizeIssues(parsed.issues, apiLanguage()))
    if (!offline.local) throw new ApiError(apiMessage('notInApp'))
    const { progress } = await snapshot()
    const merged = new Map(progress.map((s) => [reviewKey(s), s]))
    let updated = 0
    for (const s of parsed.value.reviewStates) {
      const current = merged.get(reviewKey(s))
      if (current && (s.lastReviewedAt ?? '') <= (current.lastReviewedAt ?? '')) continue
      merged.set(reviewKey(s), s)
      updated++
    }
    await offline.saveLocal({ progress: [...merged.values()] })
    return { ok: true, updated }
  },

  startReview: (items) => offline.start(items),

  exportContent: async (filter) => toExchangeFile(filterContent((await snapshot()).content, filter)),
  exportProgress: async () => {
    const { progress, practiceSessions } = await snapshot()
    return toProgressFile(progress, undefined, practiceSessions)
  },

  async helpDoc(lang) {
    const ui = uiLangOf(lang)
    const content = ui === 'id' ? guideId : ui === 'ko' ? guideKo : guideZh
    return { title: /^# (.+)$/m.exec(content)?.[1].trim() ?? 'Noema', path: '', content }
  },
}
