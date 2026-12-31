import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import type { BatchItem, BatchPreview } from '../cardBatch.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { usePhone } from '../phone.ts'
import { useSensePager } from '../sensePager.ts'
import { Icon } from './Icon.tsx'
import { LibraryWordCard } from './LibraryWordCard.tsx'
import { Modal } from './Modal.tsx'
import { SenseGroup } from './WordDetail.tsx'

const M = defineMessages({
  'zh-Hant': {
    list: '這批的詞',
    cards: '這批的卡片',
    previous: '上一張',
    next: '下一張',
    leaveOut: '不要這張',
    addBack: '加回來',
    adjust: '調整關係',
    keepForm: (form: string) => `收下「${form}」`,
    unsure: (n: number) => `${n} 條關係待確認`,
  },
  en: {
    list: 'Words in this batch',
    cards: 'Cards in this batch',
    previous: 'Previous card',
    next: 'Next card',
    leaveOut: 'Leave out',
    addBack: 'Add back',
    adjust: 'Adjust relations',
    keepForm: (form: string) => `Keep “${form}”`,
    unsure: (n: number) => `${n} relation${n === 1 ? '' : 's'} to confirm`,
  },
  id: {
    list: 'Kata dalam kelompok ini',
    cards: 'Kartu dalam kelompok ini',
    previous: 'Kartu sebelumnya',
    next: 'Kartu berikutnya',
    leaveOut: 'Jangan tambahkan',
    addBack: 'Tambahkan lagi',
    adjust: 'Atur hubungan',
    keepForm: (form: string) => `Simpan “${form}”`,
    unsure: (n: number) => `${n} hubungan perlu dikonfirmasi`,
  },
  ko: {
    list: '이번 단어 목록',
    cards: '이번 카드',
    previous: '이전 카드',
    next: '다음 카드',
    leaveOut: '이 카드 빼기',
    addBack: '다시 추가',
    adjust: '관계 조정',
    keepForm: (form: string) => `“${form}” 추가`,
    unsure: (n: number) => `확인할 관계 ${n}개`,
  },
})

/**
 * AI 新增單字的預覽：一次看一張（桌面用箭頭按鈕，手機左右滑或點旁邊露出來的卡，方向鍵都能用），旁邊的清單只寫詞，用來一眼看完、勾掉不要的、跳到那一張。
 * 桌面的卡片就是寫入後的樣子（和複習卡背同一個元件），手機放不下全部，用卡庫的詞卡、點開才看完整內容；資料來自還沒寫入的圖（previewBatch）；每條關係連到哪裡另開視窗調整（renderLinks）。
 */
interface Props {
  items: BatchItem[]
  /** 卡庫加上這批卡的圖，以及每張卡在裡面的詞義 ID（cardBatch.ts 的 previewBatch） */
  preview: BatchPreview
  settings: Settings
  cardLang: string
  onToggle: (index: number) => void
  noteOf: (index: number) => string | undefined
  renderLinks: (index: number) => ReactNode
}

export function BatchCards({ items, preview, settings, cardLang, onToggle, noteOf, renderLinks }: Props) {
  const m = useMessages(M)
  const [page, setPage] = useState(0)
  const [opened, setOpened] = useState(false)
  // 手機：卡片只放重點，點了才看完整內容
  const [full, setFull] = useState(false)
  const at = Math.min(page, items.length - 1)
  const current = items[at]
  const phone = usePhone()
  const many = items.length > 1
  const pager = useSensePager(items.map((_, i) => String(i)), String(at), true, (id) => setPage(Number(id)), true)
  const go = (i: number) => {
    if (i >= 0 && i < items.length) pager.go(String(i))
  }
  // 上面還有整張表單：預覽出現時直接捲到這裡
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'start' })
  }, [])
  // 清單太長而捲動時，讓目前這張的詞留在看得到的地方（只捲清單，不動整個視窗）
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const box = list.current
    const row = box?.children[at] as HTMLElement | undefined
    if (!box || !row) return
    const a = box.getBoundingClientRect()
    const b = row.getBoundingClientRect()
    if (b.left < a.left || b.right > a.right) box.scrollLeft += b.left - a.left - (a.width - b.width) / 2
    if (b.top < a.top || b.bottom > a.bottom) box.scrollTop += b.top - a.top - (a.height - b.height) / 2
  }, [at])
  const onKeyDown = (e: KeyboardEvent) => {
    if (opened || full || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    go(at + (e.key === 'ArrowRight' ? 1 : -1))
  }
  const cardOf = (i: number) => {
    const word = preview.graph.word(preview.senseIds[i] ?? '')
    return word && <SenseGroup graph={preview.graph} word={word} settings={settings} compact />
  }
  const unsureOf = (item: BatchItem) => item.links.filter((l) => l.choice.kind === 'unsure').length

  return (
    <div className="batch-cards" ref={root} onKeyDown={onKeyDown}>
      <ul className="batch-index" aria-label={m.list} ref={list}>
        {items.map((item, i) => (
          <li key={i} className={['batch-index-item', i === at ? 'active' : '', item.accepted ? '' : 'skipped'].filter(Boolean).join(' ')}>
            <input type="checkbox" checked={item.accepted} aria-label={m.keepForm(item.card.form)} onChange={() => onToggle(i)} />
            <button type="button" lang={cardLang} aria-current={i === at ? 'true' : undefined} onClick={() => go(i)}>
              {item.card.form}
            </button>
            {unsureOf(item) > 0 && <span className="batch-index-unsure" role="img" aria-label={m.unsure(unsureOf(item))} title={m.unsure(unsureOf(item))} />}
          </li>
        ))}
      </ul>
      <div className="batch-stage">
        {many && !phone && (
          <div className="batch-stage-head">
            <button type="button" className="icon-button batch-previous" aria-label={m.previous} title={m.previous} disabled={at === 0} onClick={() => go(at - 1)}>
              <Icon name="arrowRight" size={16} />
            </button>
            <span className="muted small" role="status">
              {at + 1} / {items.length}
            </span>
            <button type="button" className="icon-button" aria-label={m.next} title={m.next} disabled={at === items.length - 1} onClick={() => go(at + 1)}>
              <Icon name="arrowRight" size={16} />
            </button>
          </div>
        )}
        {/* 手機上旁邊露出來的卡是 inert，點它會落在這一層：左邊換上一張、右邊換下一張（鍵盤用方向鍵或清單） */}
        <ol
          className={many && phone ? 'batch-pages many' : 'batch-pages'}
          aria-label={m.cards}
          ref={pager.ref}
          onClick={(e) => {
            if (!phone || e.target !== e.currentTarget) return
            const box = e.currentTarget.getBoundingClientRect()
            go(at + (e.clientX < box.left + box.width / 2 ? -1 : 1))
          }}
        >
          {items.map((item, i) => {
            const word = preview.graph.word(preview.senseIds[i] ?? '')
            return (
              <li key={i} className={i === at ? 'batch-page' : i < at ? 'batch-page before' : 'batch-page after'} inert={i !== at}>
                {phone ? word && (
                  <ul className={item.accepted ? 'library-list grid batch-card' : 'library-list grid batch-card skipped'}>
                    <LibraryWordCard graph={preview.graph} lexeme={word.lexeme} senses={[word.sense]} total={1} settings={settings} showLang={false}
                      selected={new Set(item.accepted ? [word.sense.id] : [])} onSelect={() => onToggle(i)} onOpen={() => setFull(true)} />
                  </ul>
                ) : (
                  <div className={item.accepted ? 'batch-card framed' : 'batch-card framed skipped'}>
                    <ol className="sense-groups compact batch-card-scroll" tabIndex={0} aria-label={item.card.form}>{cardOf(i)}</ol>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
        {many && phone && (
          <p className="batch-dots">
            {items.map((_, i) => <i key={i} className={i === at ? 'now' : undefined} aria-hidden="true" />)}
            <span className="visually-hidden" role="status">{at + 1} / {items.length}</span>
          </p>
        )}
        {noteOf(at) && <p className="muted small">{noteOf(at)}</p>}
        <div className="batch-card-actions">
          {current.links.length > 0 && (
            <button type="button" aria-haspopup="dialog" onClick={() => setOpened(true)}>
              <Icon name="graph" size={16} /> {m.adjust}
              {unsureOf(current) > 0 && <span className="batch-unsure small">{m.unsure(unsureOf(current))}</span>}
            </button>
          )}
          <button type="button" className="ghost-button" onClick={() => onToggle(at)}>
            {current.accepted ? m.leaveOut : m.addBack}
          </button>
        </div>
      </div>
      <Modal open={opened} onClose={() => setOpened(false)} title={current.card.form} subtitle={m.adjust} className="batch-detail">
        {opened && renderLinks(at)}
      </Modal>
      <Modal open={full && phone} onClose={() => setFull(false)} title={current.card.form} className="batch-detail">
        {full && phone && <ol className="sense-groups compact batch-full">{cardOf(at)}</ol>}
      </Modal>
    </div>
  )
}
