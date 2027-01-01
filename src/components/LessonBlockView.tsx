import type { LessonBlock } from '../../shared/model.ts'
import { MarkdownView } from './MarkdownView.tsx'

/** 課程說明的一段：文字、表格、例句或提醒。文字與提醒可以用 Markdown 的小標題、粗體與清單。學習語言就是系統語言時不顯示翻譯。 */
export function LessonBlockView({ block, lang, systemLang }: { block: LessonBlock; lang: string; systemLang: string }) {
  const translate = (t?: Record<string, string>) => (lang === systemLang ? undefined : t?.[systemLang])
  switch (block.type) {
    case 'text':
      return <MarkdownView className="lesson-text" content={block.text} />
    case 'tip':
      return <MarkdownView className="lesson-tip" content={block.text} />
    case 'table':
      return (
        <div className="table-wrap">
          <table className="split-table">
            <thead>
              <tr>
                {block.headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'examples':
      return (
        <ul className="lesson-examples">
          {block.items.map((ex, i) => {
            const translation = translate(ex.translations)
            return (
              <li key={i} className="example">
                <span lang={lang}>{ex.text}</span>
                {translation && <span className="example-translation">{translation}</span>}
              </li>
            )
          })}
        </ul>
      )
  }
}
