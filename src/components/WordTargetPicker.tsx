import { useMemo } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import type { ReviewState } from '../../shared/model.ts'
import { STATUS_LABELS } from '../cardStatus.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { weakWordTargets, type WordTarget } from '../wordTargets.ts'
import { FilterPicker } from './FilterPicker.tsx'

const M = defineMessages({
  'zh-Hant': {
    label: '想用到的詞（到期、最不熟的在前）',
    waiting: '未到期',
    option: (form: string, reading: number, status: string) => `${form}　閱讀 ${reading}${status ? `・${status}` : ''}`,
    hint: '選的詞會寫進 Prompt，請 LLM 自然地用在文章或題目裡。',
  },
  en: {
    label: 'Words to use (due and weakest first)',
    waiting: 'not due',
    option: (form: string, reading: number, status: string) => `${form}  read ${reading}${status ? ` · ${status}` : ''}`,
    hint: 'Picked words go into the prompt so the LLM uses them naturally.',
  },
  id: { label: 'Kata yang digunakan (jatuh tempo dan paling lemah dahulu)', waiting: 'belum jatuh tempo', option: (form: string, reading: number, status: string) => `${form}  membaca ${reading}${status ? ` · ${status}` : ''}`, hint: 'Kata yang dipilih dimasukkan ke prompt agar digunakan secara alami oleh LLM.' },
  ko: { label: '사용할 단어 (복습일이 된 단어, 숙련도가 낮은 순)', waiting: '복습일 전', option: (form: string, reading: number, status: string) => `${form}  읽기 ${reading}${status ? ` · ${status}` : ''}`, hint: '선택한 단어를 프롬프트에 넣어 LLM이 자연스럽게 사용하도록 합니다.' },
})

/** 出題時挑想用到的詞：複習中、已到期的優先，再依熟練度（閱讀）排序。 */
export function WordTargetPicker({
  graph,
  progress,
  lang,
  settings,
  selected,
  onChange,
}: {
  graph: ContentGraph
  progress: readonly ReviewState[]
  lang: string
  settings: Settings
  selected: readonly string[]
  onChange: (targets: WordTarget[]) => void
}) {
  const m = useMessages(M)
  const status = useMessages(STATUS_LABELS)
  const options = useMemo(() => weakWordTargets(graph, progress, lang, settings), [graph, progress, lang, settings])
  if (!options.length) return null
  return (
    <div className="field">
      <FilterPicker
        key={lang}
        label={m.label}
        options={options.map((t) => ({ value: t.senseId, label: m.option(t.form, t.reading, t.status !== 'reviewing' ? status[t.status] : t.waiting ? m.waiting : '') }))}
        selected={selected}
        onChange={(ids) => onChange(options.filter((t) => ids.includes(t.senseId)))}
      />
      <span className="muted small">{m.hint}</span>
    </div>
  )
}
