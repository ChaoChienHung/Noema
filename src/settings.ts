/**
 * 使用者設定，存在瀏覽器 localStorage（個人偏好，不進 Vault、不進匯出檔）。
 * - systemLang：系統語言，介面與翻譯用的語言。
 * - learnLang：正在學的語言。和系統語言相同時不顯示任何翻譯（單語模式）。
 * - theme：外觀，system 跟隨作業系統。
 */
import { useCallback, useState } from 'react'
import { isKnownLanguage } from '../shared/languages.ts'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

export interface Settings {
  systemLang: string
  learnLang: string
  theme: Theme
}

const STORAGE_KEY = 'noema.settings'
const DEFAULTS: Settings = { systemLang: 'zh-Hant', learnLang: 'id', theme: 'system' }

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>
    return {
      systemLang: raw.systemLang && isKnownLanguage(raw.systemLang) ? raw.systemLang : DEFAULTS.systemLang,
      learnLang: raw.learnLang && isKnownLanguage(raw.learnLang) ? raw.learnLang : DEFAULTS.learnLang,
      theme: raw.theme && (THEMES as readonly string[]).includes(raw.theme) ? raw.theme : DEFAULTS.theme,
    }
  } catch {
    return DEFAULTS
  }
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState(load)
  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      return next
    })
  }, [])
  return [settings, update]
}

/** 系統語言與學習語言相同時是單語模式，不顯示翻譯。 */
export function isMonolingual(s: Settings): boolean {
  return s.systemLang === s.learnLang
}
