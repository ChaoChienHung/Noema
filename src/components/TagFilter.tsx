import { defineMessages } from '../../shared/i18n.ts'
import { NO_TAG } from '../../shared/tags.ts'
import { useMessages } from '../i18n.ts'
import { FilterPicker } from './FilterPicker.tsx'

const M = defineMessages({
  'zh-Hant': { label: '標籤', none: '沒有標籤' },
  en: { label: 'Tag', none: 'No tag' },
  id: { label: 'Tag', none: 'Tanpa tag' },
  ko: { label: '태그', none: '태그 없음' },
})

interface Props {
  /** tagCounts 的結果（已經套用語言篩選） */
  tags: readonly { tag: string; count: number }[]
  /** 沒有標籤的項目數 */
  untagged: number
  /** undefined＝全部（不篩） */
  selected: readonly string[] | undefined
  onChange: (selected: string[] | undefined) => void
}

/** 標籤多選篩選；還沒有任何使用者標籤時不顯示。 */
export function TagFilter({ tags, untagged, selected, onChange }: Props) {
  const m = useMessages(M)
  if (!tags.length) return null
  const options = [
    ...tags.map((t) => ({ value: t.tag, label: t.tag, count: t.count })),
    ...(untagged ? [{ value: NO_TAG, label: m.none, count: untagged }] : []),
  ]
  return (
    <FilterPicker
      label={m.label}
      options={options}
      selected={selected ?? options.map((o) => o.value)}
      onChange={(next) => onChange(next.length === options.length ? undefined : next)}
      onSelectAll={() => onChange(undefined)}
    />
  )
}
