import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import type { BatchItem } from '../cardBatch.ts'
import { useMessages } from '../i18n.ts'
import { PART_OF_SPEECH_LABELS } from '../partOfSpeech.ts'
import { RELATION_LABELS } from '../senseLabel.ts'
import { useSensePager } from '../sensePager.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'

const M = defineMessages({
  'zh-Hant': {
    list: '這批的詞',
    cards: '這批的卡片',
    keep: '收下這張',
    keepForm: (form: string) => `收下「${form}」`,
    previous: '上一張',
    next: '下一張',
    open: (form: string) => `看「${form}」的完整內容`,
    more: '點卡片看完整內容、調整關係',
    unsure: (n: number) => `${n} 條關係待確認`,
    sep: '、',
  },
  en: {
    list: 'Words in this batch',
    cards: 'Cards in this batch',
    keep: 'Keep this card',
    keepForm: (form: string) => `Keep “${form}”`,
    previous: 'Previous card',
    next: 'Next card',
    open: (form: string) => `See everything on “${form}”`,
    more: 'Tap the card to see everything and adjust links',
    unsure: (n: number) => `${n} relation${n === 1 ? '' : 's'} to confirm`,
    sep: ', ',
  },
  id: {
    list: 'Kata dalam kelompok ini',
    cards: 'Kartu dalam kelompok ini',
    keep: 'Simpan kartu ini',
    keepForm: (form: string) => `Simpan “${form}”`,
    previous: 'Kartu sebelumnya',
    next: 'Kartu berikutnya',
    open: (form: string) => `Lihat isi lengkap “${form}”`,
    more: 'Ketuk kartu untuk melihat isi lengkap dan mengatur hubungan',
    unsure: (n: number) => `${n} hubungan perlu dikonfirmasi`,
    sep: ', ',
  },
  ko: {
    list: '이번 단어 목록',
    cards: '이번 카드',
    keep: '이 카드 추가',
    keepForm: (form: string) => `“${form}” 추가`,
    previous: '이전 카드',
    next: '다음 카드',
    open: (form: string) => `“${form}” 전체 내용 보기`,
    more: '카드를 누르면 전체 내용을 보고 관계를 조정할 수 있습니다',
    unsure: (n: number) => `확인할 관계 ${n}개`,
    sep: ', ',
  },
})

/**
 * AI 新增單字的預覽：一次看一張（左右滑、箭頭按鈕或方向鍵），旁邊的清單只寫詞，用來一眼看完、勾掉不要的、跳到那一張。
 * 卡片只放重點；點開才看完整內容與每條關係的連法（renderDetail）。
 */
export function BatchCards({ items, cardLang, onToggle, noteOf, renderDetail }: { items: BatchItem[]; cardLang: string; onToggle: (index: number) => void; noteOf: (index: number) => string | undefined; renderDetail: (index: number) => ReactNode }) {
  const m = useMessages(M)
  const rel = useMessages(RELATION_LABELS)
  const pos = useMessages(PART_OF_SPEECH_LABELS)
  const [page, setPage] = useState(0)
  const [opened, setOpened] = useState(false)
  const at = Math.min(page, items.length - 1)
  const pager = useSensePager(items.map((_, i) => String(i)), String(at), true, (id) => setPage(Number(id)))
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
    if (opened || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    go(at + (e.key === 'ArrowRight' ? 1 : -1))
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
        <ol className="batch-pages" aria-label={m.cards} ref={pager.ref}>
          {items.map((item, i) => {
            const c = item.card
            const kinds = [...new Set(item.links.map((l) => l.kind))]
            const unsure = unsureOf(item)
            const note = noteOf(i)
            return (
              <li key={i} className="batch-page" inert={i !== at}>
                <div className={item.accepted ? 'batch-card' : 'batch-card skipped'}>
                  <label className="batch-keep">
                    <input type="checkbox" checked={item.accepted} onChange={() => onToggle(i)} />
                    {m.keep}
                  </label>
                  <button type="button" className="batch-open" aria-label={m.open(c.form)} aria-haspopup="dialog" onClick={() => setOpened(true)}>
                    <strong lang={cardLang}>{c.form}</strong>
                    <span className="batch-open-meta">
                      {c.partOfSpeech && <span className="badge pos">{pos[c.partOfSpeech]}</span>}
                      {c.pronunciation && <span className="muted small">{c.pronunciation}</span>}
                    </span>
                    <span className="batch-open-definition">{c.definition}</span>
                    {c.examples[0] && (
                      <span className="batch-open-example">
                        <span lang={cardLang}>{c.examples[0].text}</span>
                        {c.examples[0].translation && <span className="muted small">{c.examples[0].translation}</span>}
                      </span>
                    )}
                    {kinds.map((kind) => (
                      <span key={kind} className="batch-open-relation">
                        <span className="batch-link-kind">{rel[kind]}</span>
                        <span>{item.links.filter((l) => l.kind === kind).map((l) => l.form).join(m.sep)}</span>
                      </span>
                    ))}
                    {note && <span className="muted small">{note}</span>}
                    {unsure > 0 && <span className="batch-open-unsure small">{m.unsure(unsure)}</span>}
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
        <p className="muted small">{m.more}</p>
      </div>
      <Modal open={opened} onClose={() => setOpened(false)} title={items[at].card.form} subtitle={items[at].card.pronunciation} className="batch-detail">
        {opened && renderDetail(at)}
      </Modal>
    </div>
  )
}
