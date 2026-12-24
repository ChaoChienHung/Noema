import { useMemo, useRef, useState } from 'react'
import { api, type VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { LibraryWordCard } from '../components/LibraryWordCard.tsx'
import { Modal } from '../components/Modal.tsx'
import { Pager } from '../components/Pager.tsx'
import { WordDetail } from '../components/WordDetail.tsx'
import { BookmarkTrail } from '../components/BookmarkTrail.tsx'
import { follow, jumpTo, startTrail, type Trail } from '../bookmarks.ts'
import { ContentGraph } from '../../shared/graph.ts'
import { parseExchangeFile } from '../../shared/exchange.ts'
import { formKey } from '../../shared/placeholders.ts'
import { paginate } from '../library.ts'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'
import { packLabel, type ContentPack } from '../contentPacks.ts'
import { languageName } from '../../shared/languages.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { existingFor, fillResolutions, type PackView } from '../../shared/packLibrary.ts'
import { addedItems, PACK_PICK_KINDS, pickEverything, pickFromPack, remainingCounts, type PackPickKind } from '../../shared/packSelect.ts'
import type { Settings } from '../settings.ts'
import { useMessages } from '../i18n.ts'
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
    added: '已加入',
    sameWord: '卡庫已有這個詞',
    fill: '補上你的卡',
    twin: (definition: string) => `已有你自己的卡。內容包裡的意思：${definition}`,
    addTwin: '仍要加入',
    addedHead: (n: number) => `已加入（${n}）`,
    hint: '只加你要的：選好後按「加入選取的」，已加入的排在最底下，不能再選。題目用到的卡會一起加入。',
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
    added: 'Added',
    sameWord: 'Word already in library',
    fill: 'Completes your card',
    twin: (definition: string) => `You already have your own card. Meaning in this pack: ${definition}`,
    addTwin: 'Add anyway',
    addedHead: (n: number) => `Added (${n})`,
    hint: 'Add only what you want: pick items and press “Add selected”; added items move to the bottom and cannot be picked again. Cards used by a question come along.',
  },
  id: { back: '‹ Paket konten', kinds: { senses: 'Kartu', symbols: 'Huruf / bunyi', questions: 'Soal' }, view: 'Tampilan', layout: 'Gaya daftar', layouts: { list: 'Daftar', grid: 'Kartu' }, selectWord: (word: string) => `Pilih ${word}`, previewTitle: (word: string) => `Kartu: ${word}`, previewNote: 'Pratinjau paket konten; tambahkan ke koleksi untuk mengedit.', summary: (words: number, senses: number, symbols: number, questions: number): string => [words && `${words} kata`, senses && `${senses} makna`, symbols && `${symbols} huruf / bunyi`, questions && `${questions} soal`].filter(Boolean).join(' · ') || 'Semua sudah ditambahkan', selectAll: 'Pilih semua', clearAll: 'Hapus pilihan', picked: (n: number) => `${n} dipilih`, add: (n: number) => `Tambahkan pilihan (${n})`, adding: 'Menambahkan…', empty: 'Semua item di sini sudah ada di Vault.', added: 'Ditambahkan', sameWord: 'Kata sudah ada di koleksi', fill: 'Melengkapi kartu Anda', twin: (definition: string) => `Anda sudah punya kartu sendiri. Makna di paket ini: ${definition}`, addTwin: 'Tetap tambahkan', addedHead: (n: number) => `Ditambahkan (${n})`, hint: 'Pilih item lalu tekan “Tambahkan pilihan”. Item yang sudah ditambahkan berada di bagian bawah dan tidak dapat dipilih. Kartu yang digunakan soal ikut ditambahkan.' },
  ko: { back: '‹ 콘텐츠 팩', kinds: { senses: '카드', symbols: '문자 / 발음', questions: '문제' }, view: '보기', layout: '목록 형식', layouts: { list: '목록', grid: '카드' }, selectWord: (word: string) => `${word} 선택`, previewTitle: (word: string) => `카드: ${word}`, previewNote: '콘텐츠 팩 미리보기입니다. 보관함에 추가한 후 편집할 수 있습니다.', summary: (words: number, senses: number, symbols: number, questions: number): string => [words && `단어 ${words}개`, senses && `뜻 ${senses}개`, symbols && `문자 / 발음 ${symbols}개`, questions && `문제 ${questions}개`].filter(Boolean).join(' · ') || '모두 추가됨', selectAll: '모두 선택', clearAll: '선택 지우기', picked: (n: number) => `${n}개 선택됨`, add: (n: number) => `선택 항목 추가 (${n})`, adding: '추가 중…', empty: '이 항목은 모두 Vault에 있습니다.', added: '추가됨', sameWord: '보관함에 있는 단어', fill: '내 카드 채우기', twin: (definition: string) => `이미 내 카드가 있습니다. 이 팩의 뜻: ${definition}`, addTwin: '그래도 추가', addedHead: (n: number) => `추가됨 (${n})`, hint: '항목을 선택하고 “선택 항목 추가”를 누르세요. 추가된 항목은 맨 아래에 있으며 다시 선택할 수 없습니다. 문제에 연결된 카드도 함께 추가됩니다.' },
})

type Item = Record<string, unknown> & { id: string }

/** 一個內容包的整頁檢視：右邊小側欄切換卡片／字母／題目，勾選要的再加入；已加入的排在最底下、不能勾選。 */
export function PackDetail({
  pack,
  library,
  snapshot,
  settings,
  onBack,
  onChange,
}: {
  pack: ContentPack
  /** 內建擴充包才有：要補空欄位的卡，以及靠拼法對應到使用者的卡時字庫原本的卡 */
  library?: { id: string } & Pick<PackView, 'fill' | 'twins'>
  snapshot: VaultSnapshot
  settings: Settings
  onBack: () => void
  onChange: () => Promise<void>
}) {
  const m = useMessages(M)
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

  const existing = useMemo(() => existingFor(snapshot.content, library?.fill ?? []), [snapshot, library?.fill])
  const { left, words } = useMemo(() => remainingCounts(pack.data, existing), [pack, existing])
  const kinds = PACK_PICK_KINDS.filter((k) => Array.isArray(pack.data[k]) && (pack.data[k] as unknown[]).length)
  const [kind, setKind] = useState<PackPickKind>(kinds[0] ?? 'senses')
  const items = left[kind] as Item[]
  const added = useMemo(() => addedItems(pack.data, existing), [pack, existing])
  const addedHere = added[kind] as Item[]
  const key = (k: PackPickKind, id: string) => `${k}:${id}`
  // 只算還在清單裡的
  const pickedNow = PACK_PICK_KINDS.flatMap((k) => (left[k] as Item[]).filter((i) => picked.has(key(k, i.id))).map((i) => [k, i.id] as const))
  const pickedHere = items.filter((i) => picked.has(key(kind, i.id))).length

  const lexemeForm = useMemo(() => {
    const map = new Map<string, { form: string; lang: string }>()
    for (const l of (pack.data.lexemes as Item[] | undefined) ?? []) map.set(l.id, { form: String(l.form), lang: String(l.lang) })
    return map
  }, [pack])

  // 卡庫裡同一個寫法、但不是從這個內容包來的詞（id 不同，意思可能也不同）：只提示，仍可加入
  const ownForms = useMemo(() => {
    const own = snapshot.content
    const graph = new ContentGraph(own)
    return new Set(own.lexemes.filter((l) => !graph.isUnregistered(l.id)).map((l) => `${l.lang}:${formKey(l.form)}`))
  }, [snapshot])
  const sameWord = (lexemeId: string) => {
    const lex = lexemeForm.get(lexemeId)
    return !!lex && !existing.lexemes.has(lexemeId) && ownForms.has(`${lex.lang}:${formKey(lex.form)}`)
  }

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
    await importer.preview(pickFromPack(pack.data, chosen, existing), fillResolutions(library?.fill ?? []))
    setBusy(false)
  }

  /** 對應到的其實是另一個意思：把字庫那張加成新的意思，連同它的關係 */
  async function addTwin(senseId: string) {
    if (!library) return
    setBusy(true)
    try {
      const { contextSenses: _, ...file } = (await api.pack(library.id, senseId)).data
      await importer.preview(pickEverything(file, existing))
    } catch (err) {
      importer.fail(err)
    }
    setBusy(false)
  }

  const gloss = (sense: Item) => {
    const tr = sense.definitionTranslations as Record<string, string> | undefined
    return tr?.[settings.systemLang] ?? (sense.definition as string | undefined) ?? (sense.note as string | undefined)
  }

  const row = (item: Item) => {
    const isAdded = existing[kind].has(item.id)
    const twin = isAdded && kind === 'senses' ? library?.twins[item.id] : undefined
    const on = !isAdded && picked.has(key(kind, item.id))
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
      <li key={item.id} className={isAdded ? 'pack-item is-added' : on ? 'pack-item picked' : 'pack-item'}>
        <label>
          <input type="checkbox" checked={on} disabled={isAdded} onChange={() => setMany([item.id], !on)} />
          <span className="pack-item-body">
            <span className="pack-item-title" lang={lang}>
              {title}
              {lang && <span className="badge">{languageName(lang)}</span>}
              {kind === 'senses' && !isAdded && sameWord(String(item.lexemeId)) && <span className="badge">{m.sameWord}</span>}
              {kind === 'senses' && library?.fill.includes(item.id) && <span className="badge">{m.fill}</span>}
            </span>
            {detail && <span className="muted small">{detail}</span>}
            {isAdded ? <span className="state-chip">{m.added}</span> : kind === 'senses' && packGraph && packGraph.missing(item.id, settings.systemLang).length > 0 && <span className="state-chip locked">{stateLabels.locked}</span>}
          </span>
        </label>
        {twin && <p className="pack-item-twin muted small">
          {m.twin(gloss(twin as unknown as Item) ?? '')}{' '}
          <button type="button" className="link-button" disabled={busy} onClick={() => void addTwin(twin.id)}>{m.addTwin}</button>
        </p>}
      </li>
    )
  }

  const cardGroups = new Map<string, Item[]>()
  if (kind === 'senses') {
    // 還有沒加入的意思的詞在前，整個詞都加入的在最後；同一個詞的意思照原本編號
    for (const item of [...items, ...addedHere]) {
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
    const shown = new Set(remaining.map((item) => item.id))
    const senses = packGraph.sensesOf(lexemeId).filter((sense) => shown.has(sense.id))
    if (!lexeme || !senses.length) return null
    return <LibraryWordCard key={lexemeId} disabled={existing.senses} extra={sameWord(lexemeId) ? m.sameWord : undefined} graph={packGraph} lexeme={lexeme} senses={senses} total={packGraph.sensesOf(lexemeId).length}
      selected={selectedSenses} onSelect={setMany} onOpen={(senseId) => setTrail(startTrail({ lexemeId, ...(senseId ? { senseId, only: true } : {}) }))}
      showLang={settings.langs.length > 1} settings={settings}
      badge={(sense) => existing.senses.has(sense.id) ? <span className="card-badges"><span className="state-chip added" title={m.added}>{m.added}</span></span> : packGraph.missing(sense.id, settings.systemLang).length > 0 ? <span className="card-badges"><span className="state-chip locked" title={stateLabels.locked}>{stateLabels.locked}</span></span> : null} />
  })

  return (
    <div className="pack-page">
      <div className="pack-page-head">
        <button type="button" className="link-button" onClick={onBack}>
          {m.back}
        </button>
        <h2 lang={pack.lang}>{packLabel(pack)}</h2>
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
            // 包外的詞（未註冊）在內容包裡沒有卡可看
            if (sense && !packGraph.isUnregistered(sense.lexemeId)) setTrail((previous) => follow(previous, { lexemeId: sense.lexemeId, senseId }))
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
          {!items.length && <p className="muted pack-empty">{m.empty}</p>}
          {items.length + addedHere.length > 0 && (kind === 'senses' && layout === 'grid' ? <>
            <ul className="library-list grid pack-card-grid">{cards}</ul>
            <Pager index={cardPageIndex} total={cardPages.length} onGo={goToCards} />
          </> : <>
            {items.length > 0 && <ul className="pack-items">{items.map(row)}</ul>}
            {addedHere.length > 0 && <>
              <h3 className="pack-added-head">{m.addedHead(addedHere.length)}</h3>
              <ul className="pack-items">{addedHere.map(row)}</ul>
            </>}
          </>)}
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
