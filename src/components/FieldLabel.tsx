import { languageName } from '../../shared/languages.ts'

/** 欄位名稱與語言並列，填寫要求靠右。 */
export function FieldLabel({ text, lang, optional }: { text: string; lang?: string; optional?: boolean }) {
  return (
    <span className="field-label">
      {text}
      {lang && <span className="field-tag">{languageName(lang)}</span>}
      <span className="field-optional">{optional ? '選填' : '必填'}</span>
    </span>
  )
}
