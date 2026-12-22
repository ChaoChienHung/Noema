import { PARTS_OF_SPEECH, REGISTERS, type PartOfSpeech, type Sense } from '../../shared/model.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { PART_OF_SPEECH_LABELS, REGISTER_LABELS } from '../partOfSpeech.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { Select } from './Select.tsx'

const M = defineMessages({
  'zh-Hant': { pos: '詞性', register: '語體', unset: '不指定', pron: '讀音' },
  en: { pos: 'Part of speech', register: 'Register', unset: 'Not set', pron: 'Pronunciation' },
  id: { pos: 'Kelas kata', register: 'Ragam bahasa', unset: 'Belum ditentukan', pron: 'Pelafalan' },
  ko: { pos: '품사', register: '문체', unset: '미지정', pron: '발음' },
})

export type Register = NonNullable<Sense['register']>

export interface SenseMeta {
  partOfSpeech: PartOfSpeech | ''
  register: Register | ''
  pronunciation: string
}

/**
 * 詞義的「詞性／語體／讀音」一列：新增單字（AddWord）與編輯詞義（SenseEditor）共用，兩邊的欄位永遠一樣。
 */
export function SenseMetaFields({
  value,
  onChange,
  pronunciationHint,
}: {
  value: SenseMeta
  onChange: (patch: Partial<SenseMeta>) => void
  /** 讀音的提示（例：同一個詞已有意思的讀音） */
  pronunciationHint?: string
}) {
  const m = useMessages(M)
  const posLabels = useMessages(PART_OF_SPEECH_LABELS)
  const regLabels = useMessages(REGISTER_LABELS)
  return (
    <div className="sense-editor-row">
      <div className="field">
        <FieldLabel text={m.pos} optional />
        <Select
          ariaLabel={m.pos}
          value={value.partOfSpeech}
          options={[{ value: '', label: m.unset }, ...PARTS_OF_SPEECH.map((p) => ({ value: p, label: posLabels[p] }))]}
          onChange={(v) => onChange({ partOfSpeech: v as PartOfSpeech | '' })}
        />
      </div>
      <div className="field">
        <FieldLabel text={m.register} optional />
        <Select
          ariaLabel={m.register}
          value={value.register}
          options={[{ value: '', label: m.unset }, ...REGISTERS.map((r) => ({ value: r, label: regLabels[r] }))]}
          onChange={(v) => onChange({ register: v as Register | '' })}
        />
      </div>
      <label className="field">
        <FieldLabel text={m.pron} optional />
        <input placeholder={pronunciationHint} value={value.pronunciation} onChange={(e) => onChange({ pronunciation: e.target.value })} />
      </label>
    </div>
  )
}
