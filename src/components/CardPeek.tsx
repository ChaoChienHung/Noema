import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { dropCard, follow, jumpTo, startTrail, type Trail } from '../bookmarks.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { AddWord } from './AddWord.tsx'
import { addRequestFor, latestRequest, type AddRequest } from '../peek.ts'
import { BookmarkTrail } from './BookmarkTrail.tsx'
import { Icon } from './Icon.tsx'
import { usePhone } from '../phone.ts'
import { Modal } from './Modal.tsx'
import { WordDetail } from './WordDetail.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { note: '看別的卡不算複習，關掉就回到複習。', title: (form: string) => `卡片：${form}`, card: '卡片', more: '更多' },
  en: { note: "Viewing other cards doesn't count as review. Close to return.", title: (form: string) => `Card: ${form}`, card: 'Card', more: 'More' },
  id: { note: 'Melihat kartu lain tidak dihitung sebagai ulasan. Tutup untuk kembali.', title: (form: string) => `Kartu: ${form}`, card: 'Kartu', more: 'Lainnya' },
  ko: { note: '다른 카드를 보는 것은 복습으로 기록되지 않습니다. 닫으면 돌아갑니다.', title: (form: string) => `카드: ${form}`, card: '카드', more: '더보기' },
})

/**
 * 單字卡的彈出視窗，帶書籤：卡庫點清單的一個詞（所有意思）或一個意思（只看那一個），
 * 以及複習卡背的「詳細」與連結（看別的卡不算複習、不改排程；關掉就回到原本那張複習卡）。
 * 要打開的是未註冊的詞（不管從哪裡點進來）：不開卡片，改開「新增單字」並帶入語言與拼法，所有入口同一套。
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
  addRequest,
  updateSettings,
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
  /** usePeek 的 addRequest：點到未註冊的詞時打開「新增單字」 */
  addRequest?: AddRequest
  updateSettings: UpdateSettings
}) {
  const m = useMessages(M)
  /** 卡片標題列的「新增意思」：開同一個新增單字視窗，帶入這個詞 */
  const [addSense, setAddSense] = useState<AddRequest>()
  const current = trail[trail.length - 1]
  const lexeme = current && graph.lexeme(current.lexemeId)
  // 換到另一張卡時從最上面看起（標題、待確認的連結）；非分頁顯示、有指定意思時由 WordDetail 捲到那個意思
  const top = useRef<HTMLDivElement>(null)
  const cardKey = current && `${current.lexemeId}:${current.senseId ?? ''}`
  useLayoutEffect(() => {
    const el = top.current
    if (!el || el.querySelector('.sense-group.focused')) return
    for (let box = el.parentElement; box; box = box.parentElement) {
      box.scrollTop = 0
      if (box.tagName === 'DIALOG') break
    }
  }, [cardKey])
  // 手機：標題捲走之後，詞留在標題列；換卡就收起「⋯」
  const phone = usePhone()
  const [menuCard, setMenuCard] = useState<string>()
  const [titleGone, setTitleGone] = useState(false)
  useEffect(() => {
    const title = top.current?.querySelector('.word-header h2')
    if (!phone || !title) return
    const observer = new IntersectionObserver(([entry]) => setTitleGone(!!entry && !entry.isIntersecting && entry.boundingClientRect.top < 100), {
      root: title.closest('dialog'),
      rootMargin: '-56px 0px 0px',
    })
    observer.observe(title)
    return () => observer.disconnect()
  }, [phone, cardKey])

  return (
    <>
    <AddWord
      graph={graph}
      progress={progress}
      settings={settings}
      hideTrigger
      external={latestRequest(addSense, addRequest)}
      onCardLang={(lastLang) => updateSettings({ lastLang })}
      onChange={onChange}
      onOpenWord={(lexemeId) => onTrail(startTrail({ lexemeId }))}
    />
    <Modal
      open={!!lexeme}
      onClose={() => onTrail([])}
      title={lexeme ? m.title(lexeme.form) : m.card}
      className="card-peek"
      head={
        trail.length > 1 ? (
          <BookmarkTrail graph={graph} trail={trail} onJump={(i) => onTrail(jumpTo(trail, i))} />
        ) : phone ? (
          <p className="card-peek-title" lang={lexeme?.lang}>{titleGone && lexeme?.form}</p>
        ) : (
          <p className="muted small">{note ?? m.note}</p>
        )
      }
      headActions={
        phone && (
          <button type="button" className="icon-button card-peek-more" aria-label={m.more} title={m.more} aria-haspopup="dialog" onClick={() => setMenuCard(cardKey)}>
            <Icon name="more" size={18} />
          </button>
        )
      }
    >
      {lexeme && (
        <div ref={top}>
        <WordDetail
          key={`${lexeme.id}:${current.senseId ?? ''}`}
          graph={graph}
          lexeme={lexeme}
          settings={settings}
          focusSenseId={current.senseId}
          onlySense={current.only}
          onNavigate={(senseId) => {
            const sense = graph.sense(senseId)
            if (sense) onTrail(follow(trail, { lexemeId: sense.lexemeId, senseId }))
          }}
          onDeleted={(senseId) =>
            onTrail(dropCard(trail, { lexemeId: lexeme.id, senseId }, graph.sensesOf(lexeme.id).some((s) => s.id !== senseId)))
          }
          onMerged={(targetId) => onTrail(startTrail({ lexemeId: targetId }))}
          onAddSense={() => setAddSense(addRequestFor(lexeme))}
          onChange={onChange}
          progress={progress}
          today={today}
          menu={{ open: menuCard !== undefined && menuCard === cardKey, close: () => setMenuCard(undefined), note: note ?? m.note }}
        />
        </div>
      )}
    </Modal>
    </>
  )
}
