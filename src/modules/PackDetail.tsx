import { useMemo, useState } from 'react'
import type { VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'
import { packLabel, type ContentPack } from '../contentPacks.ts'
import { languageName } from '../../shared/languages.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { existingIdsOf, PACK_PICK_KINDS, pickFromPack, remainingCounts, type PackPickKind } from '../../shared/packSelect.ts'
import type { Settings } from '../settings.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    back: '‹ 內容包',
    kinds: { senses: '卡片', symbols: '字母／音標', questions: '題目' } as Record<PackPickKind, string>,
    view: '檢視',
    summary: (words: number, senses: number, symbols: number, questions: number): string =>
      [words && `詞 ${words}`, senses && `詞義 ${senses}`, symbols && `字母／音標 ${symbols}`, questions && `題目 ${questions}`]
        .filter(Boolean)
        .join(' · ') || '全部都加入了',
    selectAll: '全選',
    clearAll: '全部清除',
    picked: (n: number) => `已選 ${n} 個`,
    add: (n: number) => `加入選取的（${n}）`,
    adding: '加入中…',
    empty: '這一類都已經在你的 Vault 裡了。',
    hint: '只加你要的：選好後按「加入選取的」，加入的項目會從這裡消失。題目用到的卡會一起加入。',
  },
  en: {
    back: '‹ Content packs',
    kinds: { senses: 'Cards', symbols: 'Letters/sounds', questions: 'Questions' } as Record<PackPickKind, string>,
    view: 'View',
    summary: (words: number, senses: number, symbols: number, questions: number): string =>
      [words && `${words} words`, senses && `${senses} meanings`, symbols && `${symbols} letters/sounds`, questions && `${questions} questions`]
        .filter(Boolean)
        .join(' · ') || 'Everything is added',
    selectAll: 'Select all',
    clearAll: 'Clear all',
    picked: (n: number) => `${n} selected`,
    add: (n: number) => `Add selected (${n})`,
    adding: 'Adding…',
    empty: 'Everything here is already in your Vault.',
    hint: 'Add only what you want: pick items and press “Add selected”; added items disappear from here. Cards used by a question come along.',
  },
})

type Item = Record<string, unknown> & { id: string }

/** 一個內容包的整頁檢視：右邊小側欄切換卡片／字母／題目，勾選要的再加入；加入的會從清單消失。 */
export function PackDetail({
  pack,
  snapshot,
  settings,
  onBack,
  onChange,
}: {
  pack: ContentPack
  snapshot: VaultSnapshot
  settings: Settings
  onBack: () => void
  onChange: () => Promise<void>
}) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const importer = useImporter(onChange, () => setPicked(new Set()))

  const existing = useMemo(() => existingIdsOf(snapshot.content), [snapshot])
  const { left, words } = useMemo(() => remainingCounts(pack.data, existing), [pack, existing])
  const kinds = PACK_PICK_KINDS.filter((k) => Array.isArray(pack.data[k]) && (pack.data[k] as unknown[]).length)
  const [kind, setKind] = useState<PackPickKind>(kinds[0] ?? 'senses')
  const items = left[kind] as Item[]
  const key = (k: PackPickKind, id: string) => `${k}:${id}`
  // 只算還在清單裡的
  const pickedNow = PACK_PICK_KINDS.flatMap((k) => (left[k] as Item[]).filter((i) => picked.has(key(k, i.id))).map((i) => [k, i.id] as const))
  const pickedHere = items.filter((i) => picked.has(key(kind, i.id))).length

  const lexemeForm = useMemo(() => {
    const map = new Map<string, { form: string; lang: string }>()
    for (const l of (pack.data.lexemes as Item[] | undefined) ?? []) map.set(l.id, { form: String(l.form), lang: String(l.lang) })
    return map
  }, [pack])

  const setMany = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(key(kind, id))
        else next.delete(key(kind, id))
      }
      return next
    })

  async function add() {
    const chosen = Object.fromEntries(PACK_PICK_KINDS.map((k) => [k, new Set(pickedNow.filter(([pk]) => pk === k).map(([, id]) => id))])) as Record<
      PackPickKind,
      Set<string>
    >
    setBusy(true)
    await importer.preview(pickFromPack(pack.data, chosen, existing))
    setBusy(false)
  }

  const gloss = (sense: Item) => {
    const tr = sense.definitionTranslations as Record<string, string> | undefined
    return tr?.[settings.systemLang] ?? (sense.definition as string | undefined) ?? (sense.note as string | undefined)
  }

  const row = (item: Item) => {
    const on = picked.has(key(kind, item.id))
    let title: string
    let lang: string | undefined
    let detail: string | undefined
    if (kind === 'senses') {
      const lex = lexemeForm.get(String(item.lexemeId))
      title = lex?.form ?? String(item.lexemeId)
      lang = lex?.lang
      detail = gloss(item) ?? (item.pronunciation as string | undefined)
    } else if (kind === 'symbols') {
      title = String(item.symbol)
      lang = String(item.lang)
      detail = [item.group, Object.values((item.readings as Record<string, string>) ?? {}).join(' ')].filter(Boolean).join(' · ')
    } else {
      title = String(item.prompt)
      lang = String(item.lang)
      detail = Array.isArray(item.options) ? (item.options as string[]).join(' / ') : (item.answer as string | undefined)
    }
    return (
      <li key={item.id} className={on ? 'pack-item picked' : 'pack-item'}>
        <label>
          <input type="checkbox" checked={on} onChange={() => setMany([item.id], !on)} />
          <span className="pack-item-body">
            <span className="pack-item-title" lang={lang}>
              {title}
              {lang && <span className="badge">{languageName(lang)}</span>}
            </span>
            {detail && <span className="muted small">{detail}</span>}
          </span>
        </label>
      </li>
    )
  }

  return (
    <div className="pack-page">
      <div className="pack-page-head">
        <button type="button" className="link-button" onClick={onBack}>
          {m.back}
        </button>
        <h2 lang={pack.lang}>{packLabel(pack, uiLang)}</h2>
        <p className="muted small">{m.summary(words, left.senses.length, left.symbols.length, left.questions.length)}</p>
        <p className="muted small">{m.hint}</p>
      </div>
      <ImportResult importer={importer} />
      <div className="pack-page-body">
        <section className="pack-page-main">
          <div className="pack-toolbar">
            <button type="button" disabled={!items.length} onClick={() => setMany(items.map((i) => i.id), true)}>
              {m.selectAll}
            </button>
            <button type="button" disabled={!pickedHere} onClick={() => setMany(items.map((i) => i.id), false)}>
              {m.clearAll}
            </button>
            <span className="muted small">{m.picked(pickedNow.length)}</span>
            <button type="button" className="primary pack-toolbar-add" disabled={busy || !pickedNow.length} onClick={() => void add()}>
              {busy ? m.adding : (
                <>
                  <Icon name="plus" size={14} /> {m.add(pickedNow.length)}
                </>
              )}
            </button>
          </div>
          {items.length ? <ul className="pack-items">{items.map(row)}</ul> : <p className="muted pack-empty">{m.empty}</p>}
        </section>
        <aside className="pack-side" aria-label={m.view}>
          {kinds.map((k) => (
            <button key={k} type="button" className={k === kind ? 'pack-side-tab active' : 'pack-side-tab'} onClick={() => setKind(k)}>
              <span>{m.kinds[k]}</span>
              <span className="pack-side-count">{left[k].length}</span>
            </button>
          ))}
        </aside>
      </div>
    </div>
  )
}
