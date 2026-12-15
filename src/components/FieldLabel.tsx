import { languageName } from '../../shared/languages.ts'

/** 欄位名稱：名稱＋語言小標籤＋「選填」，避免「定義（中文（繁體），選填）」這種括號疊括號。 */
export function FieldLabel({ text, lang, optional }: { text: string; lang?: string; optional?: boolean }) {
  return (
    <span className="field-label">
      {text}
      {lang && <span className="field-tag">{languageName(lang)}</span>}
      {optional && <span className="field-optional">選填</span>}
    </span>
  )
}
