import { useId } from 'react'
import { LANGUAGES, languageName } from '../../shared/languages.ts'
import { Select } from './Select.tsx'

/** 只能選一個語言的工作用的語言選單（預設上次選的，見 src/langs.ts 的 defaultLang）。 */
export function LangPicker({
  label,
  value,
  onChange,
  langs = LANGUAGES.map((l) => l.code),
}: {
  label: string
  value: string
  onChange: (lang: string) => void
  /** 可以選的語言；預設是全部支援的語言 */
  langs?: readonly string[]
}) {
  const id = useId()
  const options = (langs.includes(value) ? langs : [value, ...langs]).map((code) => ({ value: code, label: languageName(code) }))
  return (
    <div className="field lang-picker">
      <span className="field-label" id={id}>
        {label}
      </span>
      <Select value={value} labelId={id} options={options} onChange={onChange} />
    </div>
  )
}
