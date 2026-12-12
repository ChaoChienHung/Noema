import { LANGUAGES } from '../../shared/languages.ts'
import type { Concept, ContentData, Lexeme } from '../../shared/model.ts'

/** 單一概念的各語言詞形，以及概念拆分的說明。 */
export function ConceptDetail({
  concept,
  content,
  langs = LANGUAGES.map((l) => l.code),
}: {
  concept: Concept
  content: ContentData
  langs?: string[]
}) {
  const lexemes = content.lexemes.filter((l) => l.conceptId === concept.id)
  return (
    <div className="concept-detail">
      {langs.map((code) => {
        const words = lexemes.filter((l) => l.lang === code)
        if (!words.length) return null
        const split = content.splits.find((s) => s.conceptId === concept.id && s.lang === code)
        const ordered = split
          ? (split.lexemeIds.map((id) => words.find((w) => w.id === id)).filter(Boolean) as Lexeme[])
          : words
        return (
          <section key={code} className="lang-block" lang={code}>
            <h3 className="lang-name">{LANGUAGES.find((l) => l.code === code)?.name ?? code}</h3>
            <ul className="lexemes">
              {ordered.map((w) => (
                <li key={w.id}>
                  <span className="form">{w.form}</span>
                  {w.pronunciation && <span className="pron">{w.pronunciation}</span>}
                  <RelationTags lexeme={w} content={content} />
                  {w.examples.map((ex, i) => (
                    <p key={i} className="example">
                      {ex.text}
                      {ex.translation && <span className="muted"> — {ex.translation}</span>}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
            {split && (
              <p className="split-note">
                <strong>拆成 {split.lexemeIds.length} 個詞：</strong>
                {split.note}
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

/** 同義/反義詞的局部視圖：只顯示相鄰一層。 */
function RelationTags({ lexeme, content }: { lexeme: Lexeme; content: ContentData }) {
  const related = content.relations
    .filter((r) => r.fromLexemeId === lexeme.id || r.toLexemeId === lexeme.id)
    .map((r) => ({
      type: r.type,
      other: content.lexemes.find((l) => l.id === (r.fromLexemeId === lexeme.id ? r.toLexemeId : r.fromLexemeId)),
    }))
    .filter((r) => r.other)
  if (!related.length) return null
  return (
    <span className="relations">
      {related.map((r, i) => (
        <span key={i} className={`relation ${r.type}`}>
          {r.type === 'synonym' ? '≈' : '↔'} {r.other!.form}
        </span>
      ))}
    </span>
  )
}
