/**
 * 卡片之間的書籤棧（參考 Vellichor）：一路點下去留下書籤，隨時跳回任何一張。
 * 最後一個是正在看的卡；不會有重複，所以不會無限長。
 */
export interface Bookmark {
  lexemeId: string
  /** 從清單打開一個詞時沒有，點連結（某個意思）時有 */
  senseId?: string
  /** 卡庫清單點了單一意思那一列：只看這個意思 */
  only?: boolean
}
export type Trail = Bookmark[]

/** 從清單選卡＝從頭開始，書籤清空 */
export function startTrail(at: Bookmark): Trail {
  return [at]
}

/** 這個書籤是不是 `to` 那張卡（只記詞的書籤，點到它的任何一個意思都算） */
function sameCard(mark: Bookmark, to: Bookmark): boolean {
  if (mark.lexemeId !== to.lexemeId) return false
  return !mark.senseId || !to.senseId || mark.senseId === to.senseId
}

/**
 * 點卡片裡的連結：往下一層，目前這張留成書籤。
 * 點到書籤裡已經有的卡＝回到那一層，後面的書籤收掉。
 */
export function follow(trail: Trail, to: Bookmark): Trail {
  const at = trail.findIndex((m) => sameCard(m, to))
  if (at < 0) return [...trail, to]
  return [...trail.slice(0, at), to]
}

/** 點某個書籤：跳回那張，它後面的書籤收掉 */
export function jumpTo(trail: Trail, index: number): Trail {
  if (index < 0 || index >= trail.length) return trail
  return trail.slice(0, index + 1)
}

/**
 * 刪掉一張卡（意思）之後：它的書籤拿掉，回到前一張；其他還在的書籤不動。
 * 沒有前一張時，詞還有別的意思就留在這個詞，否則清空（視窗關掉）。
 * `wordLeft`：這個詞刪掉這張卡之後還有沒有別的意思。
 */
export function dropCard(trail: Trail, gone: { lexemeId: string; senseId: string }, wordLeft: boolean): Trail {
  const kept = trail.filter((m) => m.lexemeId !== gone.lexemeId || (wordLeft && m.senseId !== gone.senseId))
  if (kept.length || !wordLeft) return kept
  return startTrail({ lexemeId: gone.lexemeId })
}
