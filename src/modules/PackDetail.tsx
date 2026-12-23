import { useMemo, useRef, useState } from 'react'
import type { VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { LibraryWordCard } from '../components/LibraryWordCard.tsx'
import { Modal } from '../components/Modal.tsx'
import { Pager } from '../components/Pager.tsx'
import { WordDetail } from '../components/WordDetail.tsx'
import { BookmarkTrail } from '../components/BookmarkTrail.tsx'
import { follow, jumpTo, startTrail, type Trail } from '../bookmarks.ts'
import { ContentGraph } from '../../shared/graph.ts'
import { parseExchangeFile } from '../../shared/exchange.ts'
import { paginate } from '../library.ts'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'
import { packLabel, type ContentPack } from '../contentPacks.ts'
import { languageName } from '../../shared/languages.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { existingIdsOf, PACK_PICK_KINDS, pickFromPack, remainingCounts, type PackPickKind } from '../../shared/packSelect.ts'
import type { Settings } from '../settings.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import { CARD_STATE_LABELS } from '../cardStatus.ts'

const M = defineMessages({
  'zh-Hant': {
    back: '‹ 內容包',
    kinds: { senses: '卡片', symbols: '字母／音標', questions: '題目' } as Record<PackPickKind, string>,
    view: '檢視',
    layout: '清單樣式',
    layouts: { list: '列表', grid: '卡片' },
    selectWord: (word: string) => `選取 ${word}`,
    previewTitle: (word: string) => `卡片：${word}`,
    previewNote: '內容包預覽；加入卡庫後才能編輯。',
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
    layout: 'List style',
    layouts: { list: 'List', grid: 'Cards' },
    selectWord: (word: string) => `Select ${word}`,
    previewTitle: (word: string) => `Card: ${word}`,
    previewNote: 'Content pack preview; add it to your library to edit.',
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
  id: { back: '‹ Paket konten', kinds: { senses: 'Kartu', symbols: 'Huruf / bunyi', questions: 'Soal' }, view: 'Tampilan', layout: 'Gaya daftar', layouts: { list: 'Daftar', grid: 'Kartu' }, selectWord: (word: string) => `Pilih ${word}`, previewTitle: (word: string) => `Kartu: ${word}`, previewNote: 'Pratinjau paket konten; tambahkan ke koleksi untuk mengedit.', summary: (words: number, senses: number, symbols: number, questions: number): string => [words && `${words} kata`, senses && `${senses} makna`, symbols && `${symbols} huruf / bunyi`, questions && `${questions} soal`].filter(Boolean).join(' · ') || 'Semua sudah ditambahkan', selectAll: 'Pilih semua', clearAll: 'Hapus pilihan', picked: (n: number) => `${n} dipilih`, add: (n: number) => `Tambahkan pilihan (${n})`, adding: 'Menambahkan…', empty: 'Semua item di sini sudah ada di Vault.', hint: 'Pilih item lalu tekan “Tambahkan pilihan”. Kartu yang digunakan soal ikut ditambahkan.' },
  ko: { back: '‹ 콘텐츠 팩', kinds: { senses: '카드', symbols: '문자 / 발음', questions: '문제' }, view: '보기', layout: '목록 형식', layouts: { list: '목록', grid: '카드' }, selectWord: (word: string) => `${word} 선택`, previewTitle: (word: string) => `카드: ${word}`, previewNote: '콘텐츠 팩 미리보기입니다. 보관함에 추가한 후 편집할 수 있습니다.', summary: (words: number, senses: number, symbols: number, questions: number): string => [words && `단어 ${words}개`, senses && `뜻 ${senses}개`, symbols && `문자 / 발음 ${symbols}개`, questions && `문제 ${questions}개`].filter(Boolean).join(' · ') || '모두 추가됨', selectAll: '모두 선택', clearAll: '선택 지우기', picked: (n: number) => `${n}개 선택됨`, add: (n: number) => `선택 항목 추가 (${n})`, adding: '추가 중…', empty: '이 항목은 모두 Vault에 있습니다.', hint: '항목을 선택하고 “선택 항목 추가”를 누르세요. 문제에 연결된 카드도 함께 추가됩니다.' },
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
  const stateLabels = useMessages(CARD_STATE_LABELS)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [layout, setLayout] = useState<'list' | 'grid'>('list')
  const [cardPage, setCardPage] = useState(0)
  const gridTop = useRef<HTMLElement>(null)
  const [trail, setTrail] = useState<Trail>([])
  const packGraph = useMemo(() => {
    const parsed = parseExchangeFile(pack.data)
    return parsed.ok ? new ContentGraph(parsed.value) : undefined
  }, [pack])
  const current = trail.at(-1)
  const previewLexeme = current && packGraph?.lexeme(current.lexemeId)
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
            {kind === 'senses' && packGraph && packGraph.missing(item.id, settings.systemLang).length > 0 && <span className="state-chip locked">{stateLabels.locked}</span>}
          </span>
        </label>
      </li>
    )
  }

  const cardGroups = new Map<string, Item[]>()
  if (kind === 'senses') {
    for (const item of items) {
      const id = String(item.lexemeId)
      const group = cardGroups.get(id) ?? []
      group.push(item)
      cardGroups.set(id, group)
    }
  }

  const selectedSenses = new Set((left.senses as Item[]).filter((sense) => picked.has(key('senses', sense.id))).map((sense) => sense.id))
  // 每張卡都要量標題寬度，整包一次畫會卡好幾秒，所以和卡庫一樣分頁；加入後卡變少，頁碼跟著收回來
  const cardPages = paginate([...cardGroups])
  const cardPageIndex = Math.min(cardPage, Math.max(0, cardPages.length - 1))
  const goToCards = (n: number) => {
    setCardPage(n)
    gridTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const cards = packGraph && (cardPages[cardPageIndex] ?? []).map(([lexemeId, remaining]) => {
    const lexeme = packGraph.lexeme(lexemeId)
    const senses = remaining.map((item) => packGraph.sense(item.id)).filter((sense) => sense !== undefined)
    if (!lexeme || !senses.length) return null
    return <LibraryWordCard key={lexemeId} graph={packGraph} lexeme={lexeme} senses={senses} total={packGraph.sensesOf(lexemeId).length}
      selected={selectedSenses} onSelect={setMany} onOpen={(senseId) => setTrail(startTrail({ lexemeId, ...(senseId ? { senseId, only: true } : {}) }))}
      showLang={settings.langs.length > 1} settings={settings}
      badge={(sense) => packGraph.missing(sense.id, settings.systemLang).length > 0 ? <span className="card-badges"><span className="state-chip locked" title={stateLabels.locked}>{stateLabels.locked}</span></span> : null} />
  })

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
      <Modal open={!!previewLexeme} onClose={() => setTrail([])} title={m.previewTitle(previewLexeme?.form ?? '')} className="card-peek"
        head={trail.length > 1 && packGraph ? <BookmarkTrail graph={packGraph} trail={trail} onJump={(i) => setTrail(jumpTo(trail, i))} /> : <p className="muted small">{m.previewNote}</p>}>
        {previewLexeme && packGraph && current && <WordDetail key={`${previewLexeme.id}:${current.senseId ?? ''}`} graph={packGraph} lexeme={previewLexeme}
          settings={settings} focusSenseId={current.senseId} onlySense={current.only} showPreviewLock
          onNavigate={(senseId) => {
            const sense = packGraph.sense(senseId)
            if (sense) setTrail((previous) => follow(previous, { lexemeId: sense.lexemeId, senseId }))
          }} />}
      </Modal>
      <div className="pack-page-body">
        <section className="pack-page-main" ref={gridTop}>
          <div className="pack-toolbar">
            <button type="button" disabled={!items.length} onClick={() => setMany(items.map((i) => i.id), true)}>
              {m.selectAll}
            </button>
            <button type="button" disabled={!pickedHere} onClick={() => setMany(items.map((i) => i.id), false)}>
              {m.clearAll}
            </button>
            <span className="muted small">{m.picked(pickedNow.length)}</span>
            {kind === 'senses' && <div className="segmented small library-view" role="radiogroup" aria-label={m.layout}>
              {(['list', 'grid'] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={layout === v}
                aria-label={m.layouts[v]} title={m.layouts[v]} className={layout === v ? 'active' : ''} onClick={() => setLayout(v)}>
                <Icon name={v} size={16} />
              </button>)}
            </div>}
            <button type="button" className="primary pack-toolbar-add" disabled={busy || !pickedNow.length} onClick={() => void add()}>
              {busy ? m.adding : (
                <>
                  <Icon name="plus" size={14} /> {m.add(pickedNow.length)}
                </>
              )}
            </button>
          </div>
          {items.length ? (kind === 'senses' && layout === 'grid' ? <>
            <ul className="library-list grid pack-card-grid">{cards}</ul>
            <Pager index={cardPageIndex} total={cardPages.length} onGo={goToCards} />
          </> : <ul className="pack-items">{items.map(row)}</ul>) : <p className="muted pack-empty">{m.empty}</p>}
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
