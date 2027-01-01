/** 實戰頁的玩法：前兩個和 AI 練，後三個不用 AI（docs/specs/word-games-spec.md） */
export type StudioMode = 'dialogue' | 'translation'
export type GameMode = 'people' | 'charades' | 'crossword'
export type StudioPage = StudioMode | GameMode

export const STUDIO_PAGES: readonly StudioPage[] = ['dialogue', 'translation', 'people', 'charades', 'crossword']

export const isGame = (page: StudioPage): page is GameMode => page !== 'dialogue' && page !== 'translation'
export const isStudioPage = (page: string | undefined): page is StudioPage => (STUDIO_PAGES as readonly (string | undefined)[]).includes(page)
