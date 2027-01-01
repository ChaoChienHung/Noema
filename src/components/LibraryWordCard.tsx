import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { sharedPronunciation, type ContentGraph } from '../../shared/graph.ts'
import type { Lexeme, Sense } from '../../shared/model.ts'
import { languageName } from '../../shared/languages.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { userTags } from '../../shared/tags.ts'
import { wordPick } from '../library.ts'
import { senseGloss, senseMark } from '../senseLabel.ts'
import { PART_OF_SPEECH_LABELS } from '../partOfSpeech.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { FitText } from './FitText.tsx'
import { SensePick } from './SensePick.tsx'

const M = defineMessages({
  'zh-Hant': { select: (name: string) => `選取「${name}」`, senses: (n: number) => `${n} 個意思`, noDefinition: '（還沒有定義）' },
  en: { select: (name: string) => `Select “${name}”`, senses: (n: number) => `${n} meaning${n === 1 ? '' : 's'}`, noDefinition: '(no definition yet)' },
  id: { select: (name: string) => `Pilih “${name}”`, senses: (n: number) => `${n} makna`, noDefinition: '(belum ada definisi)' },
  ko: { select: (name: string) => `“${name}” 선택`, senses: (n: number) => `뜻 ${n}개`, noDefinition: '(정의 없음)' },
})

/** 卡庫與內容包共用的詞卡：勾選詞或詞義，開啟詞或個別詞義。 */
export function LibraryWordCard({ graph, lexeme, senses, total, selected, onSelect, onOpen, showLang, settings, tagFilter, extra, badge, note, disabled }: {
  graph: ContentGraph
  lexeme: Lexeme
  senses: Sense[]
  total: number
  selected: ReadonlySet<string>
  onSelect: (ids: string[], on: boolean) => void
  onOpen: (senseId?: string) => void
  showLang: boolean
  settings: Settings
  tagFilter?: readonly string[]
  extra?: string
  badge?: (sense: Sense) => ReactNode
  /** 意思那一列下面的補充說明（列表模式） */
  note?: (sense: Sense) => ReactNode
  /** 不能勾選的意思（內容包裡已加入的） */
  disabled?: ReadonlySet<string>
}) {
  const m = useMessages(M)
  const ids = senses.map((sense) => sense.id).filter((id) => !disabled?.has(id))
  const picked = wordPick(ids, selected)
  const tags = [...new Set(senses.flatMap((sense) => sense.tags))]
  const own = userTags(tags).sort((a, b) => a.localeCompare(b))
  const corner = (tagFilter && own.find((tag) => tagFilter.includes(tag))) || own[0]
  const single = total === 1
  const only = single ? senses[0] : undefined
  const pronunciation = sharedPronunciation(senses)
  const gloss = (sense: Sense) => senseGloss(graph, { lexeme, sense }, settings) || graph.translations(sense.id).map((t) => t.lexeme.form).join('、') || m.noDefinition
  return (
    <li className={['library-word', picked !== 'none' && 'picked', !ids.length && 'is-added'].filter(Boolean).join(' ')}>
      <div className="library-row">
        <input type="checkbox" aria-label={m.select(lexeme.form)} checked={picked === 'all'} disabled={!ids.length}
          ref={(el) => { if (el) el.indeterminate = picked === 'some' }} onChange={() => onSelect(ids, picked !== 'all')} />
        {corner && <span className="tag user-tag library-corner-tag" title={userTags(tags).join('、')}>{corner}</span>}
        <button type="button" className="library-open" onClick={() => onOpen()}>
          <span className="library-title">
            <FitText className="library-form" text={lexeme.form} lang={lexeme.lang} box=".library-list.grid .library-word" ratio={0.78} minPx={12} />
            {pronunciation && <span className="muted small library-word-pron" style={{ '--form-em': formEm(pronunciation) } as CSSProperties}>{pronunciation}</span>}
            {(showLang || only?.partOfSpeech) && <span className="library-badges">
              {showLang && <span className="badge">{languageName(lexeme.lang)}</span>}
              {only && <PosTag sense={only} />}
            </span>}
            {!single && <span className="muted small">{m.senses(total)}</span>}
            {extra && <span className="muted small">{extra}</span>}
          </span>
          {only && <span className="library-gloss">{gloss(only)}</span>}
        </button>
        {only && badge?.(only)}
      </div>
      {only && note?.(only)}
      {!single && <ul className="library-senses">{senses.map((sense) => <Fragment key={sense.id}>
        <li className={selected.has(sense.id) ? 'library-row sense picked' : 'library-row sense'}>
          <SensePick mark={senseMark(graph, sense.id)} label={m.select(`${lexeme.form}${senseMark(graph, sense.id)}`)}
            checked={selected.has(sense.id)} disabled={disabled?.has(sense.id)} onChange={(on) => onSelect([sense.id], on)} />
          <button type="button" className="library-open" onClick={() => onOpen(sense.id)}>
            <PosTag sense={sense} />
            {sense.pronunciation && <span className="muted small library-pron">{sense.pronunciation}</span>}
            <span className="library-gloss">{gloss(sense)}</span>
          </button>
          {badge?.(sense)}
        </li>
        {note?.(sense) && <li>{note(sense)}</li>}
      </Fragment>)}</ul>}
    </li>
  )
}

/** 估計詞的字寬（em）：全形字約 1em、其他約 0.6em，讓卡片標題依字長縮小 */
const formEm = (form: string) =>
  Math.max(1, [...form].reduce((sum, ch) => sum + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/u.test(ch) ? 1 : 0.6), 0))

/** 詞性小標籤（有填才顯示）：放在語言旁邊或意思編號後面，不放進定義裡 */
function PosTag({ sense }: { sense: Sense }) {
  const pos = useMessages(PART_OF_SPEECH_LABELS)
  return sense.partOfSpeech ? <span className="badge pos-badge">{pos[sense.partOfSpeech]}</span> : null
}

