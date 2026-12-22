import { CARD_STATE_LABELS } from '../cardStatus.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type ContentGraph, type WordSense } from '../../shared/graph.ts'
import type { Lexeme } from '../../shared/model.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    title: (words: number, senses: number) => `目標詞彙（已選 ${words} 個詞、${senses} 個意思）`,
    clear: '清除',
    search: '搜尋詞或意思',
    searchLabel: '搜尋詞',
    selectShown: (n: number) => `全選列出的 ${n} 個詞`,
    list: '目標詞彙',
    none: '沒有符合的詞',
    partial: (k: number, n: number) => `${k}／${n} 個意思`,
    senses: (n: number) => `${n} 個意思`,
    sensesOf: (form: string) => `${form} 的意思`,
    locked: CARD_STATE_LABELS['zh-Hant'].locked,
  },
  en: {
    title: (words: number, senses: number) => `Target vocabulary (${words} word${words === 1 ? '' : 's'}, ${senses} meaning${senses === 1 ? '' : 's'} selected)`,
    clear: 'Clear',
    search: 'Search words or meanings',
    searchLabel: 'Search words',
    selectShown: (n: number) => `Select all ${n} shown`,
    list: 'Target vocabulary',
    none: 'No matching words',
    partial: (k: number, n: number) => `${k}/${n} meanings`,
    senses: (n: number) => `${n} meaning${n === 1 ? '' : 's'}`,
    sensesOf: (form: string) => `Meanings of ${form}`,
    locked: CARD_STATE_LABELS.en.locked,
  },
  id: { title: (words: number, senses: number) => `Kosakata target (${words} kata, ${senses} makna dipilih)`, clear: 'Hapus pilihan', search: 'Cari kata atau makna', searchLabel: 'Cari kata', selectShown: (n: number) => `Pilih semua ${n} kata`, list: 'Kosakata target', none: 'Tidak ada kata yang cocok', partial: (k: number, n: number) => `${k}/${n} makna`, senses: (n: number) => `${n} makna`, sensesOf: (form: string) => `Makna ${form}`, locked: CARD_STATE_LABELS.id.locked },
  ko: { title: (words: number, senses: number) => `목표 어휘 (단어 ${words}개, 뜻 ${senses}개 선택)`, clear: '지우기', search: '단어 또는 뜻 검색', searchLabel: '단어 검색', selectShown: (n: number) => `표시된 단어 ${n}개 모두 선택`, list: '목표 어휘', none: '일치하는 단어가 없습니다', partial: (k: number, n: number) => `뜻 ${k}/${n}개`, senses: (n: number) => `뜻 ${n}개`, sensesOf: (form: string) => `${form}의 뜻`, locked: CARD_STATE_LABELS.ko.locked },
})

/**
 * 先選多個詞、再各自選意思（AI 出題用）：勾詞＝選它所有的意思；一詞多義時，選了之後展開，可以只留其中幾個意思。
 * 搜尋用 shared/similarForms.ts 的 searchForms（寫法與意思都比對），和新增卡片的推薦同一套。
 */
export function WordSensePicker({
  graph,
  settings,
  lang,
  selected,
  onChange,
}: {
  graph: ContentGraph
  settings: Settings
  lang: string
  /** 選到的詞義 ID */
  selected: string[]
  onChange: (senseIds: string[]) => void
}) {
  const m = useMessages(M)
  const [query, setQuery] = useState('')
  const chosen = useMemo(() => new Set(selected), [selected])

  const words = useMemo(
    () =>
      graph.content.lexemes
        .filter((l) => l.lang === lang && !graph.isUnregistered(l.id))
        .map((lexeme) => ({ lexeme, senses: graph.sensesOf(lexeme.id).map((sense): WordSense => ({ lexeme, sense })) }))
        .filter((w) => w.senses.length > 0)
        .sort((a, b) => a.lexeme.form.localeCompare(b.lexeme.form)),
    [graph, lang],
  )
  const shown = useMemo(() => {
    if (!query.trim()) return words
    const meanings = (w: (typeof words)[number]) => w.senses.map((s) => senseGloss(graph, s, settings))
    return searchForms(query, words, (w) => w.lexeme.form, meanings, 50).map((h) => h.item)
  }, [words, query, graph, settings])

  const pickedWords = words.filter((w) => w.senses.some((s) => chosen.has(s.sense.id))).length
  const set = (ids: string[], on: boolean) => {
    const next = new Set(chosen)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    onChange([...next])
  }

  return (
    <div className="field">
      <span className="field-label">
        {m.title(pickedWords, selected.length)}
        {selected.length > 0 && (
          <button type="button" className="link small" onClick={() => onChange([])}>
            {m.clear}
          </button>
        )}
      </span>
      <div className="row">
        <input type="search" placeholder={m.search} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={m.searchLabel} />
        <button
          type="button"
          className="link small"
          disabled={!shown.length}
          onClick={() => set(shown.flatMap((w) => w.senses.map((s) => s.sense.id)), true)}
        >
          {m.selectShown(shown.length)}
        </button>
      </div>
      <ul className="word-sense-pick" aria-label={m.list}>
        {shown.map((w) => (
          <WordRow key={w.lexeme.id} lexeme={w.lexeme} senses={w.senses} graph={graph} settings={settings} chosen={chosen} onSet={set} />
        ))}
        {!shown.length && <li className="muted small">{m.none}</li>}
      </ul>
    </div>
  )
}

function WordRow({
  lexeme,
  senses,
  graph,
  settings,
  chosen,
  onSet,
}: {
  lexeme: Lexeme
  senses: WordSense[]
  graph: ContentGraph
  settings: Settings
  chosen: ReadonlySet<string>
  onSet: (ids: string[], on: boolean) => void
}) {
  const m = useMessages(M)
  const ids = senses.map((s) => s.sense.id)
  const count = ids.filter((id) => chosen.has(id)).length
  const all = count === ids.length
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = count > 0 && !all
  }, [count, all])
  const multi = senses.length > 1

  return (
    <li className={count ? 'word-pick chosen' : 'word-pick'}>
      <label className="word-pick-head">
        <input ref={box} type="checkbox" checked={all} onChange={() => onSet(ids, !all)} />
        <span className="word-pick-form" lang={lexeme.lang}>
          {lexeme.form}
        </span>
        <span className="muted small">
          {multi ? (count && !all ? m.partial(count, senses.length) : m.senses(senses.length)) : senseGloss(graph, senses[0], settings)}
        </span>
      </label>
      {multi && count > 0 && (
        <div className="word-pick-senses" role="group" aria-label={m.sensesOf(lexeme.form)}>
          {senses.map((s, i) => (
            <label key={s.sense.id} className={chosen.has(s.sense.id) ? 'pick chosen' : 'pick'}>
              <input type="checkbox" checked={chosen.has(s.sense.id)} onChange={() => onSet([s.sense.id], !chosen.has(s.sense.id))} />
              <span>
                {'①②③④⑤⑥⑦⑧⑨⑩'[i] ?? `${i + 1}.`} {senseGloss(graph, s, settings) || m.locked}
              </span>
            </label>
          ))}
        </div>
      )}
    </li>
  )
}
