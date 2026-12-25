import { useSyncExternalStore } from 'react'

/**
 * 目前開著的彈出視窗（原生 <dialog>，後開的在最後）。showModal 會把視窗放進瀏覽器的最上層，
 * 並讓視窗以外的內容都不能操作，z-index 蓋不過去；要疊在視窗上面的東西必須放進最上面那個視窗裡。
 */
let stack: HTMLDialogElement[] = []
const listeners = new Set<() => void>()

function update(next: HTMLDialogElement[]) {
  stack = next
  for (const listener of listeners) listener()
}

/** 登記一個已經打開的視窗；回傳的函式在關閉時呼叫。 */
export function registerModal(dialog: HTMLDialogElement): () => void {
  update([...stack.filter((d) => d !== dialog), dialog])
  return () => update(stack.filter((d) => d !== dialog))
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** 最上面的彈出視窗；沒有時是 undefined。 */
export function useTopModal(): HTMLDialogElement | undefined {
  return useSyncExternalStore(subscribe, () => stack.at(-1))
}
