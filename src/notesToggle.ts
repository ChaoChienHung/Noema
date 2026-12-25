import { createContext } from 'react'

/** 開關隨手筆記：彈出視窗開著時按不到側欄，視窗的標題列靠它放一顆筆記按鈕（Modal）。 */
export const NotesToggle = createContext<{ open: boolean; toggle: () => void } | undefined>(undefined)
