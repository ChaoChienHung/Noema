/**
 * 使用者設定，存在瀏覽器 localStorage（個人偏好，不進 Vault、不進匯出檔）。
 * - systemLang：系統語言，介面、定義與翻譯用的語言。單語或雙語看每張卡的語言，不是全域模式。
 * - langs：語言篩選（多選），複習、閱讀、實戰、卡庫、內容共用；沒有是「全部有內容的語言」（之後新加的語言也算），空陣列是一個都沒選（見 src/langs.ts）。
 * - lastLang：只能選一個語言的工作（新增單字、AI 補充、AI 出題、閱讀、實戰、學習路線）上次選的語言。
 * - theme：外觀，system 跟隨作業系統。
 * - reviewTypes：複習的題型篩選（多選），沒有是全部題型。
 * - reviewAnchor：下次複習的基準日（原訂排程日或實際複習日，見 shared/srs.ts）。
 * - libraryView：卡庫清單的樣子（卡片格或列表），預設卡片格（docs/specs/ui-design-spec.md〈卡庫〉）。
 * 以前的全域「學習語言」（learnLang）已拿掉：可以同時學好幾個語言（docs/design/card-library-design.md）。
 */
import { useCallback, useState } from 'react'
import { isKnownLanguage } from '../shared/languages.ts'
import { REVIEW_ANCHORS, type ReviewAnchor } from '../shared/srs.ts'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]
export const LIBRARY_VIEWS = ['grid', 'list'] as const
export type LibraryView = (typeof LIBRARY_VIEWS)[number]

/** 存在瀏覽器的設定 */
export interface StoredSettings {
  systemLang: string
  theme: Theme
  reviewAnchor: ReviewAnchor
  /** 語言篩選；沒有時是全部有內容的語言，空陣列是一個都沒選 */
  langs?: string[]
  /** 只能選一個語言的工作上次選的語言 */
  lastLang?: string
  /** 複習的題型篩選；沒有時是全部題型，空陣列是一個都沒選 */
  reviewTypes?: string[]
  /** 卡庫清單的樣子；沒有時是卡片格 */
  libraryView?: LibraryView
}

const STORAGE_KEY = 'noema.settings'
const DEFAULTS: StoredSettings = { systemLang: 'zh-Hant', theme: 'system', reviewAnchor: 'scheduled' }

function load(): StoredSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<StoredSettings> & { learnLang?: string; cardLang?: string }
    // 舊設定的學習語言、上次的卡片語言當成「上次選的語言」
    const last = [raw.lastLang, raw.cardLang, raw.learnLang].find((l) => l && isKnownLanguage(l))
    const langs = Array.isArray(raw.langs) ? raw.langs.filter((l) => typeof l === 'string' && isKnownLanguage(l)) : undefined
    return {
      systemLang: raw.systemLang && isKnownLanguage(raw.systemLang) ? raw.systemLang : DEFAULTS.systemLang,
      theme: raw.theme && (THEMES as readonly string[]).includes(raw.theme) ? raw.theme : DEFAULTS.theme,
      reviewAnchor:
        raw.reviewAnchor && (REVIEW_ANCHORS as readonly string[]).includes(raw.reviewAnchor) ? raw.reviewAnchor : DEFAULTS.reviewAnchor,
      ...(langs ? { langs } : {}),
      ...(last ? { lastLang: last } : {}),
      ...(Array.isArray(raw.reviewTypes) ? { reviewTypes: raw.reviewTypes.filter((t) => typeof t === 'string') } : {}),
      ...(raw.libraryView && (LIBRARY_VIEWS as readonly string[]).includes(raw.libraryView) ? { libraryView: raw.libraryView } : {}),
    }
  } catch {
    return DEFAULTS
  }
}

export function useSettings(): [StoredSettings, (patch: Partial<StoredSettings>) => void] {
  const [settings, setSettings] = useState(load)
  const update = useCallback((patch: Partial<StoredSettings>) => {
    setSettings((prev) => {
      const { learnLang: _l, cardLang: _c, ...rest } = { ...prev, ...patch } as StoredSettings & { learnLang?: string; cardLang?: string }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest))
      return rest
    })
  }, [])
  return [settings, update]
}

/** 畫面用的設定：語言篩選與上次的語言已經依內容決定好（App 用 src/langs.ts 算）。 */
export interface Settings extends StoredSettings {
  /** 語言篩選選到的語言（可能一個都沒有） */
  langs: string[]
  /** 只能選一個語言的工作預設的語言 */
  lastLang: string
}

export type UpdateSettings = (patch: Partial<StoredSettings>) => void
