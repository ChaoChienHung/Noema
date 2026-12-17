import type { ReactNode } from 'react'
import { uiLangOf } from '../../shared/i18n.ts'
import { UiLangContext } from '../i18n.ts'

export function UiLangProvider({ systemLang, children }: { systemLang: string; children: ReactNode }) {
  return <UiLangContext.Provider value={uiLangOf(systemLang)}>{children}</UiLangContext.Provider>
}
