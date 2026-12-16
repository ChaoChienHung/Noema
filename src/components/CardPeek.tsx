import type { ContentGraph } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { follow, jumpTo, startTrail, type Trail } from '../bookmarks.ts'
import type { Settings } from '../settings.ts'
import { BookmarkTrail } from './BookmarkTrail.tsx'
import { Modal } from './Modal.tsx'
import { WordDetail } from './WordDetail.tsx'

/**
 * 複習時的詳細單字卡（卡背的「詳細」或卡背上的連結）：疊在複習上的卡片面板，內容和卡庫一樣（所有意思），帶書籤。
 * 看別的卡不算複習、不改排程；關掉就回到原本那張複習卡。
 */
export function CardPeek({
  graph,
  settings,
  progress,
  today,
  trail,
  onTrail,
  onChange,
}: {
  graph: ContentGraph
  settings: Settings
  progress: ReviewState[]
  today: string
  trail: Trail
  onTrail: (trail: Trail) => void
  onChange: () => Promise<void>
}) {
  const current = trail[trail.length - 1]
  const lexeme = current && graph.lexeme(current.lexemeId)
  return (
    <Modal
      open={!!lexeme}
      onClose={() => onTrail([])}
      title={lexeme ? `卡片：${lexeme.form}` : '卡片'}
      className="card-peek"
      head={
        trail.length > 1 ? (
          <BookmarkTrail graph={graph} trail={trail} onJump={(i) => onTrail(jumpTo(trail, i))} />
        ) : (
          <p className="muted small">看別的卡不算複習，關掉就回到複習。</p>
        )
      }
    >
      {lexeme && (
        <WordDetail
          key={`${lexeme.id}:${current.senseId ?? ''}`}
          graph={graph}
          lexeme={lexeme}
          settings={settings}
          focusSenseId={current.senseId}
          onNavigate={(senseId) => {
            const sense = graph.sense(senseId)
            if (sense) onTrail(follow(trail, { lexemeId: sense.lexemeId, senseId }))
          }}
          onMerged={(targetId) => onTrail(startTrail({ lexemeId: targetId }))}
          onChange={onChange}
          progress={progress}
          today={today}
        />
      )}
    </Modal>
  )
}
