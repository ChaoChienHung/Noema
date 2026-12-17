import { isPlaceholderId } from '../../shared/placeholders.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { follow, jumpTo, startTrail, type Trail } from '../bookmarks.ts'
import type { Settings } from '../settings.ts'
import { BookmarkTrail } from './BookmarkTrail.tsx'
import { Modal } from './Modal.tsx'
import { WordDetail } from './WordDetail.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { note: '看別的卡不算複習，關掉就回到複習。', title: (form: string) => `卡片：${form}`, card: '卡片' },
  en: { note: "Viewing other cards doesn't count as review. Close to return.", title: (form: string) => `Card: ${form}`, card: 'Card' },
})

/**
 * 單字卡的彈出視窗，帶書籤：卡庫點清單的一個詞（所有意思）或一個意思（只看那一個），
 * 以及複習卡背的「詳細」與連結（看別的卡不算複習、不改排程；關掉就回到原本那張複習卡）。
 */
export function CardPeek({
  graph,
  settings,
  progress,
  today,
  trail,
  onTrail,
  onChange,
  note,
  onAddWord,
}: {
  graph: ContentGraph
  settings: Settings
  progress: ReviewState[]
  today: string
  trail: Trail
  onTrail: (trail: Trail) => void
  onChange: () => Promise<void>
  /** 沒有書籤時標題列的一行說明 */
  note?: string
  /** 點到還沒新增（未註冊）的詞：打開「新增單字」並帶入拼法；沒有時照常打開那張卡 */
  onAddWord?: (lang: string, form: string) => void
}) {
  const m = useMessages(M)
  const current = trail[trail.length - 1]
  const lexeme = current && graph.lexeme(current.lexemeId)
  return (
    <Modal
      open={!!lexeme}
      onClose={() => onTrail([])}
      title={lexeme ? m.title(lexeme.form) : m.card}
      className="card-peek"
      head={
        trail.length > 1 ? (
          <BookmarkTrail graph={graph} trail={trail} onJump={(i) => onTrail(jumpTo(trail, i))} />
        ) : (
          <p className="muted small">{note ?? m.note}</p>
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
          onlySense={current.only}
          onNavigate={(senseId) => {
            const sense = graph.sense(senseId)
            if (!sense) return
            const target = graph.lexeme(sense.lexemeId)
            if (onAddWord && target && isPlaceholderId(target.id)) {
              onTrail([])
              onAddWord(target.lang, target.form)
              return
            }
            onTrail(follow(trail, { lexemeId: sense.lexemeId, senseId }))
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
