import { useCallback, useState } from 'react'
import type { ContentGraph } from '../shared/graph.ts'
import { follow, type Trail } from './bookmarks.ts'

export interface AddRequest {
  lang: string
  form: string
  nonce: number
}

export const addRequestFor = (word: { lang: string; form: string }): AddRequest => ({ lang: word.lang, form: word.form, nonce: Date.now() })

/** 兩個來源的「新增單字」要求，以最後按的為準 */
export const latestRequest = (a?: AddRequest, b?: AddRequest): AddRequest | undefined => ((a?.nonce ?? 0) > (b?.nonce ?? 0) ? a : b)

/**
 * CardPeek 的書籤狀態：所有打開卡片的地方（卡庫、複習卡背、卡片裡的連結）都經過 setTrail。
 * 待確認的連結（卡庫有同拼法、好幾個意思的詞）打開那個詞的卡，讓使用者選意思。
 * 其他未註冊的詞不開卡片（書籤不動），改成 addRequest 讓 CardPeek 打開「新增單字」。
 */
export function usePeek(graph: ContentGraph) {
  const [trail, setRaw] = useState<Trail>([])
  const [addRequest, setAddRequest] = useState<AddRequest>()
  const setTrail = useCallback(
    (next: Trail) => {
      const last = next[next.length - 1]
      const target = last && graph.lexeme(last.lexemeId)
      const unsure = target && graph.unsureWord(target.id)
      if (unsure) setRaw(follow(next.slice(0, -1), { lexemeId: unsure.id }))
      else if (target && graph.isUnregistered(target.id)) setAddRequest(addRequestFor(target))
      else setRaw(next)
    },
    [graph],
  )
  return { trail, setTrail, addRequest }
}
