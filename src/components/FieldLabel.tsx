import { languageName } from '../../shared/languages.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({ 'zh-Hant': { optional: '選填', required: '必填' }, en: { optional: 'Optional', required: 'Required' }, id: { optional: 'Opsional', required: 'Wajib' }, ko: { optional: '선택', required: '필수' } })

/** 欄位名稱與語言並列，填寫要求靠右。 */
export function FieldLabel({ text, lang, optional }: { text: string; lang?: string; optional?: boolean }) {
  const m = useMessages(M)
  return (
    <span className="field-label">
      {text}
      {lang && <span className="field-tag">{languageName(lang)}</span>}
      <span className="field-optional">{optional ? m.optional : m.required}</span>
    </span>
  )
}
