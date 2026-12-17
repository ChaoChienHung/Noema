import { createContext, useContext } from 'react'
import { messagesFor, type Catalog, type UiLang } from '../shared/i18n.ts'

/** 介面語言跟著系統語言（見 shared/i18n.ts）；App 最外層用 UiLangProvider 提供，元件用 useMessages 取文字。 */
export const UiLangContext = createContext<UiLang>('zh-Hant')

export function useUiLang(): UiLang {
  return useContext(UiLangContext)
}

export function useMessages<T>(catalog: Catalog<T>): T {
  return messagesFor(catalog, useContext(UiLangContext))
}
