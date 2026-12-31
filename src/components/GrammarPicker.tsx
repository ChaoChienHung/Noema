import { useMemo } from 'react'
import { grammarName, grammarPoints } from '../../shared/grammar.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { FilterPicker } from './FilterPicker.tsx'

const M = defineMessages({
  'zh-Hant': { label: '考的文法（選填）', hint: '選了之後，這一題跟著文法點複習；還沒開始學的文法不會出題。' },
  en: { label: 'Grammar tested (optional)', hint: 'The question is then reviewed with that grammar point. Grammar you have not started is not asked.' },
  id: { label: 'Tata bahasa yang diuji (opsional)', hint: 'Soal akan diulas bersama tata bahasa ini. Tata bahasa yang belum dimulai tidak ditanyakan.' },
  ko: { label: '출제 문법 (선택)', hint: '선택하면 이 문제는 해당 문법과 함께 복습합니다. 아직 시작하지 않은 문법은 출제하지 않습니다.' },
})

/** 題目考哪些文法點；這個語言還沒有文法點時不顯示 */
export function GrammarPicker({ graph, lang, systemLang, selected, onChange }: {
  graph: ContentGraph
  lang: string
  systemLang: string
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const m = useMessages(M)
  const points = useMemo(() => grammarPoints(graph.content, lang), [graph, lang])
  if (!points.length) return null
  return (
    <div className="field">
      <FilterPicker label={m.label} options={points.map((g) => ({ value: g.id, label: grammarName(g, systemLang) }))} selected={selected} onChange={onChange} />
      <p className="muted small">{m.hint}</p>
    </div>
  )
}
