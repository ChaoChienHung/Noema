import { definitionIn, type ContentGraph, type RelationKind, type WordSense } from '../shared/graph.ts'
import type { Settings } from './settings.ts'
import { defineMessages } from '../shared/i18n.ts'

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']

/** 第 n 個（從 1 起）的圈號，超過十個用 (11) */
export const circled = (n: number): string => CIRCLED[n - 1] ?? `(${n})`

/** 詞義的編號：同一個詞有多個詞義時是 ①②③…，只有一個時是空字串。 */
export function senseMark(graph: ContentGraph, senseId: string): string {
  const n = graph.senseNumber(senseId)
  return n === undefined ? '' : circled(n)
}

/** 詞加上詞義編號，例：light②。 */
export function senseTitle(graph: ContentGraph, w: WordSense): string {
  return w.lexeme.form + senseMark(graph, w.sense.id)
}

/**
 * 分辨同形詞義用的那一行小字：系統語言的定義 → 系統語言的翻譯 → 詞本身語言的定義。
 * 都沒有時是空字串（還沒補定義的詞義）。
 */
export function senseGloss(graph: ContentGraph, w: WordSense, settings: Settings): string {
  return (
    definitionIn(w, settings.systemLang) ||
    graph
      .translations(w.sense.id, settings.systemLang)
      .map((t) => t.lexeme.form)
      .join('、') ||
    w.sense.definition ||
    ''
  )
}

/** 關係的另一端有好幾個意思、還沒選是哪一個（ContentGraph.unsureWord） */
export const UNSURE_LABEL = defineMessages<{ unsure: string }>({
  'zh-Hant': { unsure: '待確認' },
  en: { unsure: 'To confirm' },
  id: { unsure: 'Perlu dikonfirmasi' },
  ko: { unsure: '확인 필요' },
})

export const RELATION_LABELS = defineMessages<Record<RelationKind, string>>({
  'zh-Hant': { synonym: '同義', translation: '翻譯', family: '同詞族', antonym: '反義', contrast: '容易混淆' },
  en: { synonym: 'Synonym', translation: 'Translation', family: 'Word family', antonym: 'Antonym', contrast: 'Easily confused' },
  id: { synonym: 'Sinonim', translation: 'Terjemahan', family: 'Keluarga kata', antonym: 'Antonim', contrast: 'Mudah tertukar' },
  ko: { synonym: '동의어', translation: '번역', family: '같은 어족', antonym: '반의어', contrast: '혼동하기 쉬운 단어' },
})
