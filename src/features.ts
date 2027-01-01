/** 還沒開放的功能：內容與程式都留著，只是不顯示入口。改成 true 就開放。 */

/** 劇情正在重寫（作者 2026-12-31） */
export const STORY_ENABLED: boolean = false

/** 第一版以單字卡為主，文法先不開放（作者 2027-01-01）。一起藏起來的：「篇章」的文法、題目表單與統計的文法、語言包的文法數量。 */
export const GRAMMAR_ENABLED: boolean = false

/** 「篇章」分頁有東西可看才列出來 */
export const CHAPTERS_ENABLED: boolean = GRAMMAR_ENABLED || STORY_ENABLED
