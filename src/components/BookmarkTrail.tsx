import type { ContentGraph } from '../../shared/graph.ts'
import type { Trail } from '../bookmarks.ts'
import { senseMark } from '../senseLabel.ts'

/** 書籤：一路點過來的卡，點一個跳回那張（它後面的收掉）。只有一張時不顯示。 */
export function BookmarkTrail({ graph, trail, onJump }: { graph: ContentGraph; trail: Trail; onJump: (index: number) => void }) {
  if (trail.length < 2) return null
  return (
    <nav className="bookmark-trail" aria-label="書籤">
      <ol>
        {trail.map((mark, i) => {
          const lexeme = graph.lexeme(mark.lexemeId)
          if (!lexeme) return null
          const label = lexeme.form + (mark.senseId ? senseMark(graph, mark.senseId) : '')
          const last = i === trail.length - 1
          return (
            <li key={`${mark.lexemeId}:${mark.senseId ?? ''}`}>
              {last ? (
                <span className="bookmark current" lang={lexeme.lang} aria-current="page">
                  {label}
                </span>
              ) : (
                <button type="button" className="bookmark" lang={lexeme.lang} onClick={() => onJump(i)}>
                  {label}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
