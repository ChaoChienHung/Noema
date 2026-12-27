import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { definitionIn, RELATION_KINDS, type ContentGraph, type RelationKind } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { toDateString } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { senseCardState } from '../../shared/cardState.ts'
import { CARD_STATE_LABELS, progressMap, senseKey, wordCardSummary } from '../cardStatus.ts'
import { RELATION_LABELS, senseGloss, senseMark } from '../senseLabel.ts'
import { LANGUAGES, languageName } from '../../shared/languages.ts'
import type { Settings } from '../settings.ts'
import { addSense, emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { SenseMetaFields, type SenseMeta } from './SenseMetaFields.tsx'
import { langInText } from '../langInText.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'
import { AiAddCards } from './AiAddCards.tsx'
import { IssueList } from './IssueList.tsx'
import { Select } from './Select.tsx'
import { SenseOption, SensePicker } from './SensePicker.tsx'
import { WordSuggestions } from './WordSuggestions.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    translationOf: (forms: string) => `${forms} 的翻譯`,
    sep: '、',
    added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) =>
      `已新增「${form}」` +
      (nth ? `（第 ${nth} 個意思）` : '') +
      (startNow ? '，今天開始複習' : '，先放在鎖定') +
      (placeholders ? `；另外連到 ${placeholders} 個還沒新增的詞（不放卡庫，點連結就能新增）` : ''),
    add: '新增單字',
    aiAdd: 'AI 新增單字',
    newMeaningTopic: (form: string, list: string) => `${form}\n（只做這個詞的新意思，不要重複已經有的意思：${list}）`,
    aiSub: '給主題或詞清單，先預覽，確認後才寫入',
    manualSub: '一個意思就是一張字卡',
    toManual: '手動新增',
    toAi: 'AI 新增',
    lexemeSection: '詞條',
    senseSection: '意思（字卡）',
    cardLang: '卡片語言',
    monoHint: '和系統語言相同：只要一個定義，沒有翻譯',
    biHint: (system: string, own: string) => `一定要有${system}的定義；${own}的定義、翻譯、例句都是選填`,
    word: '單字',
    wordHint: (own: string) => `${own}的單字`.trim(),
    similar: '卡庫裡相近的詞',
    useSimilar: (f: string) => `改用「${f}」，加它的新意思`,
    existing: (form: string, n: number, list: string) => `「${form}」已經有 ${n} 個意思：${list}。這次會加上新的意思。`,
    waiting: (form: string, list: string) => `已經有詞連到「${form}」（${list}）：新增後會自動接上。`,
    locked: CARD_STATE_LABELS['zh-Hant'].locked,
    listSep: '；',
    definition: '定義',
    required: (lang: string) => `用${lang}寫，必填`,
    optional: (lang: string) => `用${lang}寫，選填`,
    translationLang: '翻譯的語言',
    usage: '補充說明',
    usageHint: (lang: string) => `用${lang}寫，選填：語感、正式程度、地區差異…`,
    collocations: '搭配詞',
    collocationHint: (own: string) => `${own}的搭配詞`.trim(),
    addCollocation: '搭配詞',
    removeCollocation: '刪除這個搭配詞',
    etymology: '詞根／詞源',
    etymologyHint: '選填：詞根、詞綴拆解或漢字詞源',
    example: '例句',
    exampleHint: (own: string) => `${own}的句子，選填`.trim(),
    exampleTranslation: '例句翻譯',
    exampleFirst: '先填例句',
    relations: '關係',
    remove: (kind: string, form: string) => `移除${kind}：${form}`,
    addKind: (kind: string) => `新增${kind}`,
    addTranslation: (lang: string) => `加${lang}的翻譯`,
    startNow: '加入後開始複習',
    close: '關閉',
    submit: '加入字卡',
  },
  en: {
    translationOf: (forms: string) => `translation of ${forms}`,
    sep: ', ',
    added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) =>
      `Added “${form}”` +
      (nth ? ` (meaning ${nth})` : '') +
      (startNow ? ', in review from today' : ', locked for now') +
      (placeholders ? `. Also linked ${placeholders} word${placeholders === 1 ? '' : 's'} not added yet (kept out of the library; tap the link to add one).` : ''),
    add: 'Add word',
    aiAdd: 'Add words with AI',
    newMeaningTopic: (form: string, list: string) => `${form}\n(Only new meanings of this word; do not repeat the ones I already have: ${list})`,
    aiSub: 'Give a topic or word list. Preview first; nothing is saved until you confirm.',
    manualSub: 'Each meaning is one card',
    toManual: 'Add by hand',
    toAi: 'Add with AI',
    lexemeSection: 'Word',
    senseSection: 'Meaning (Card)',
    cardLang: 'Card language',
    monoHint: 'Same as the system language: one definition, no translation',
    biHint: (system: string, own: string) => `Required: a definition in ${system.trim()}. Optional: a definition in ${own.trim()}, translations and examples.`,
    word: 'Word',
    wordHint: (own: string) => `Word in ${own.trim()}`,
    similar: 'Similar words in your library',
    useSimilar: (f: string) => `Use “${f}” and add a new meaning to it`,
    existing: (form: string, n: number, list: string) => `“${form}” already has ${n} meaning${n === 1 ? '' : 's'}: ${list}. This adds a new one.`,
    waiting: (form: string, list: string) => `Some words already link to “${form}” (${list}); they connect once you add it.`,
    locked: CARD_STATE_LABELS.en.locked,
    listSep: '; ',
    definition: 'Definition',
    required: (lang: string) => `In ${lang.trim()}, required`,
    optional: (lang: string) => `In ${lang.trim()}, optional`,
    translationLang: 'Translation language',
    usage: 'Usage note',
    usageHint: (lang: string) => `In ${lang.trim()}, optional: nuance, formality, regional use…`,
    collocations: 'Collocations',
    collocationHint: (own: string) => `Collocation in ${own.trim()}`,
    addCollocation: 'Collocation',
    removeCollocation: 'Remove this collocation',
    etymology: 'Root / Etymology',
    etymologyHint: 'Optional: root/affix breakdown or character origin',
    example: 'Example',
    exampleHint: (own: string) => `Sentence in ${own.trim()}, optional`,
    exampleTranslation: 'Example translation',
    exampleFirst: 'Write the example first',
    relations: 'Relations',
    remove: (kind: string, form: string) => `Remove ${kind.toLowerCase()}: ${form}`,
    addKind: (kind: string) => `Add ${kind.toLowerCase()}`,
    addTranslation: (lang: string) => `Add a translation in ${lang}`,
    startNow: 'Start reviewing once added',
    close: 'Close',
    submit: 'Add card',
  },
  id: { newMeaningTopic: (form: string, list: string) => `${form}\n(Hanya makna baru kata ini; jangan ulangi makna yang sudah ada: ${list})`, translationOf: (forms: string) => `terjemahan dari ${forms}`, sep: ', ', added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) => `“${form}” ditambahkan${nth ? ` (makna ${nth})` : ''}${startNow ? ', mulai ulasan hari ini' : ', terkunci untuk saat ini'}${placeholders ? `; terhubung ke ${placeholders} kata yang belum ditambahkan` : ''}`, add: 'Tambah kata', aiAdd: 'Tambah kata dengan AI', aiSub: 'Masukkan topik atau daftar kata, lalu tinjau sebelum menyimpan.', manualSub: 'Satu makna adalah satu kartu', toManual: 'Tambah manual', toAi: 'Tambah dengan AI', lexemeSection: 'Kata', senseSection: 'Makna (kartu)', cardLang: 'Bahasa kartu', monoHint: 'Sama dengan bahasa sistem: satu definisi, tanpa terjemahan', biHint: (system: string, own: string) => `Definisi ${system} wajib; definisi ${own}, terjemahan, dan contoh opsional.`, word: 'Kata', wordHint: (own: string) => `Kata dalam ${own}`, similar: 'Kata serupa di koleksi', useSimilar: (f: string) => `Gunakan “${f}” dan tambahkan makna baru`, existing: (form: string, n: number, list: string) => `“${form}” memiliki ${n} makna: ${list}. Makna baru akan ditambahkan.`, waiting: (form: string, list: string) => `Kata lain sudah mengarah ke “${form}” (${list}) dan akan terhubung setelah ditambahkan.`, locked: CARD_STATE_LABELS.id.locked, listSep: '; ', definition: 'Definisi', required: (lang: string) => `Dalam ${lang}, wajib`, optional: (lang: string) => `Dalam ${lang}, opsional`, translationLang: 'Bahasa terjemahan', usage: 'Catatan penggunaan', usageHint: (lang: string) => `Dalam ${lang}, opsional: nuansa, formalitas, penggunaan daerah…`, collocations: 'Kolokasi', collocationHint: (own: string) => `Kolokasi dalam ${own}`, addCollocation: 'Kolokasi', removeCollocation: 'Hapus kolokasi ini', etymology: 'Akar / etimologi', etymologyHint: 'Opsional: akar, imbuhan, atau asal karakter', example: 'Contoh', exampleHint: (own: string) => `Kalimat dalam ${own}, opsional`, exampleTranslation: 'Terjemahan contoh', exampleFirst: 'Tulis contoh dahulu', relations: 'Hubungan', remove: (kind: string, form: string) => `Hapus ${kind}: ${form}`, addKind: (kind: string) => `Tambah ${kind}`, addTranslation: (lang: string) => `Tambah terjemahan ${lang}`, startNow: 'Mulai ulasan setelah ditambahkan', close: 'Tutup', submit: 'Tambah kartu' },
  ko: { newMeaningTopic: (form: string, list: string) => `${form}\n(이 단어의 새로운 뜻만; 이미 있는 뜻은 반복하지 않기: ${list})`, translationOf: (forms: string) => `${forms}의 번역`, sep: ', ', added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) => `“${form}” 추가됨${nth ? ` (뜻 ${nth})` : ''}${startNow ? ', 오늘부터 복습' : ', 현재 잠김'}${placeholders ? `; 아직 추가하지 않은 단어 ${placeholders}개에도 연결됨` : ''}`, add: '단어 추가', aiAdd: 'AI로 단어 추가', aiSub: '주제나 단어 목록을 입력하고 저장 전에 확인하세요.', manualSub: '뜻 하나가 카드 한 장입니다', toManual: '직접 추가', toAi: 'AI로 추가', lexemeSection: '단어', senseSection: '뜻 (카드)', cardLang: '카드 언어', monoHint: '시스템 언어와 같아 정의 하나만 사용하고 번역은 표시하지 않습니다', biHint: (system: string, own: string) => `${system} 정의는 필수이며 ${own} 정의, 번역, 예문은 선택입니다.`, word: '단어', wordHint: (own: string) => `${own} 단어`, similar: '보관함의 비슷한 단어', useSimilar: (f: string) => `“${f}”에 새 뜻 추가`, existing: (form: string, n: number, list: string) => `“${form}”에 이미 뜻 ${n}개가 있습니다: ${list}. 새 뜻을 추가합니다.`, waiting: (form: string, list: string) => `다른 단어가 “${form}”을(를) 가리킵니다 (${list}). 추가하면 연결됩니다.`, locked: CARD_STATE_LABELS.ko.locked, listSep: '; ', definition: '정의', required: (lang: string) => `${lang}로 작성, 필수`, optional: (lang: string) => `${lang}로 작성, 선택`, translationLang: '번역 언어', usage: '사용 설명', usageHint: (lang: string) => `${lang}로 작성, 선택: 어감, 격식, 지역 차이…`, collocations: '연어', collocationHint: (own: string) => `${own} 연어`, addCollocation: '연어', removeCollocation: '이 연어 삭제', etymology: '어근 / 어원', etymologyHint: '선택: 어근, 접사 또는 한자 어원', example: '예문', exampleHint: (own: string) => `${own} 문장, 선택`, exampleTranslation: '예문 번역', exampleFirst: '예문을 먼저 작성하세요', relations: '관계', remove: (kind: string, form: string) => `${kind} 제거: ${form}`, addKind: (kind: string) => `${kind} 추가`, addTranslation: (lang: string) => `${lang} 번역 추가`, startNow: '추가 후 복습 시작', close: '닫기', submit: '카드 추가' },
})

interface RelationItem {
  key: string
  kind: RelationKind
  target: Target
}

function sameTarget(a: Target, b: Target): boolean {
  if (a.kind !== b.kind) return false
  return a.kind === 'existing'
    ? b.kind === 'existing' && a.senseId === b.senseId
    : b.kind === 'new' && a.lang === b.lang && a.form.trim().toLowerCase() === b.form.trim().toLowerCase()
}

/**
 * 新增單字：一個新的詞義，也就是一張新的字卡。欄位規則見 docs/design/card-language-design.md〈新增卡片〉。
 * - 最上面先選卡片語言（預設上次用的）。欄位只看「卡片語言是否等於系統語言」決定，placeholder 寫明語言與必填／選填。
 * - 系統語言的定義必填；卡片語言不同時多一個選填的原文定義。用法說明存成系統語言那一份（noteIn）。
 * - 同一個詞已經存在時，加的是它的新意思（一詞多義）。
 * - 卡庫裡寫法相近的詞列在單字下方當推薦：點了就改用那個詞（加它的新意思），也可以查看；不點就照常新增。
 * - 例句是原文、選填；卡片語言不同時可附系統語言的翻譯。
 * - 關係區與單字詳情（WordDetail 的 RelationList）共用同一套排版：依同義詞、（非單語時）翻譯、反義詞、容易混淆分列，
 *   點各列的「＋」用 SensePicker 連到既有詞義或當場新建（鎖定的卡）；新增翻譯時可選翻譯語言（預設系統語言）。
 * 全部走一般的匯入流程（驗證、合併、參照檢查）。
 */
interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  /** 記住這次選的卡片語言，下次預設用它 */
  onCardLang: (lang: string) => void
  onChange: () => Promise<void>
  /** 在卡庫打開某個詞（新增表單的內容保留） */
  onOpenWord: (lexemeId: string) => void
  /** 頁首右上角放「新增單字」按鈕的位置（App 的 page-actions）；沒有時按鈕放在原地 */
  actionsSlot?: HTMLElement | null
  /** 不渲染觸發按鈕（供反白浮動工具列以彈窗呼叫） */
  hideTrigger?: boolean
  /** 外部開啟（例：反白文字後點「建立新卡」） */
  external?: { form: string; nonce: number; lang?: string; ai?: boolean }
}

export function AddWord({ graph, progress, settings, onCardLang, onChange, onOpenWord, actionsSlot, hideTrigger, external }: Props) {
  const m = useMessages(M)
  const lang = useUiLang()
  const stateLabels = useMessages(CARD_STATE_LABELS)
  const rel = useMessages(RELATION_LABELS)
  const { systemLang } = settings
  const cardLang = settings.lastLang
  const mono = cardLang === systemLang
  const system = langInText(systemLang)
  const own = langInText(cardLang)
  const [open, setOpen] = useState(false)
  const [seenNonce, setSeenNonce] = useState<number>()
  // 右上角切到「AI 新增」：給主題或詞清單，請 LLM 一次產生幾張卡
  const [mode, setMode] = useState<'manual' | 'ai'>('manual')
  const [form, setForm] = useState('')
  if (external && external.nonce !== seenNonce) {
    setSeenNonce(external.nonce)
    setForm(external.form)
    setMode(external.ai ? 'ai' : 'manual')
    setOpen(true)
  }
  // 換卡片語言會改到 App 的設定，不能在 render 裡做
  const requestedLang = external?.lang
  const requestNonce = external?.nonce
  const changeLang = useRef(onCardLang)
  useEffect(() => {
    changeLang.current = onCardLang
  })
  useEffect(() => {
    if (requestedLang) changeLang.current(requestedLang)
  }, [requestedLang, requestNonce])
  const [meta, setMeta] = useState<SenseMeta>({ partOfSpeech: '', register: '', pronunciation: '' })
  // 新增翻譯時預設連到系統語言，可以選別的語言（卡片上只顯示系統語言的翻譯）
  const [translationLang, setTranslationLang] = useState(systemLang)
  const transLang = translationLang === cardLang ? systemLang : translationLang
  const [definition, setDefinition] = useState('')
  const [ownDefinition, setOwnDefinition] = useState('')
  const [note, setNote] = useState('')
  const [etymology, setEtymology] = useState('')
  const [collocations, setCollocations] = useState<{ key: string; text: string }[]>([])
  const [example, setExample] = useState('')
  const [exampleTranslation, setExampleTranslation] = useState('')
  const [relations, setRelations] = useState<RelationItem[]>([])
  const [adding, setAdding] = useState<RelationKind>()
  // 主要那個詞預設加入複習；翻譯、關係另一端新建的詞是封存或已鎖定
  const [startNow, setStartNow] = useState(true)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const kinds = RELATION_KINDS.filter((k) => !(mono && k === 'translation'))
  const targetLang = (kind: RelationKind) => (kind === 'translation' ? transLang : cardLang)

  // 同一個詞已經有的意思：新增的會是另一個意思
  // 同拼法的未註冊詞（新增別的詞時順帶出現的）不算已經有的詞：這次新增就是註冊它，連到它的關係存檔時自動接上
  const existing = graph.lexemesByForm(cardLang, form).find((l) => !graph.isUnregistered(l.id))
  const waiting = graph.lexemesByForm(cardLang, form).find((l) => graph.isUnregistered(l.id))
  const waitingLinks = waiting ? graph.sensesOf(waiting.id).flatMap((s) => graph.neighbors(s.id)) : []
  const existingSenses = existing ? graph.sensesOf(existing.id).map((sense) => ({ lexeme: existing, sense })) : []

  // 推薦卡庫裡寫法相近的詞（同一個詞另有「已經有 N 個意思」的說明）
  const similar = useMemo(() => {
    const same = new Set(graph.lexemesByForm(cardLang, form).map((l) => l.id))
    const candidates = graph.content.lexemes.filter((l) => l.lang === cardLang && !same.has(l.id) && !graph.isUnregistered(l.id))
    return searchForms(form, candidates, (l) => l.form, undefined, 5).map((s) => s.item)
  }, [graph, cardLang, form])

  const states = useMemo(() => progressMap(progress), [progress])

  /** 推薦詞的狀態與第一個意思，例：「複習中 · 運輸工具」；只當翻譯用、沒有定義的詞，例：「已鎖定 · angkutan 的翻譯」 */
  function describe(lexemeId: string): string {
    const lexeme = graph.lexeme(lexemeId)!
    const senses = graph.sensesOf(lexemeId)
    const cards = senses.map((sense) => ({ state: states.get(senseKey(sense.id)), locked: graph.missing(sense.id, systemLang).length > 0 }))
    const status =
      cards.length === 1
        ? stateLabels[senseCardState(cards[0].state, cards[0].locked)]
        : wordCardSummary(cards, toDateString(new Date()), lang)
    const of = senses.flatMap((sense) => graph.translations(sense.id).map((t) => t.lexeme.form))
    if (!senses.some((sense) => definitionIn({ lexeme, sense }, systemLang) || sense.definition) && of.length) {
      return `${status} · ${m.translationOf([...new Set(of)].join(m.sep))}`
    }
    const first = senses[0]
    const gloss = first
      ? senseGloss(graph, { lexeme, sense: first }, settings) ||
        graph
          .translations(first.id)
          .map((t) => t.lexeme.form)
          .join(m.sep)
      : ''
    return gloss ? `${status} · ${gloss}` : status
  }

  function reset() {
    setForm('')
    setMeta({ partOfSpeech: '', register: '', pronunciation: '' })
    setDefinition('')
    setOwnDefinition('')
    setNote('')
    setEtymology('')
    setCollocations([])
    setExample('')
    setExampleTranslation('')
    setRelations([])
    setAdding(undefined)
  }

  function addRelation(kind: RelationKind, target: Target) {
    setRelations((rows) => (rows.some((r) => r.kind === kind && sameTarget(r.target, target)) ? rows : [...rows, { key: crypto.randomUUID(), kind, target }]))
    setAdding(undefined)
  }

  function excludeFor(kind: RelationKind): Set<string> {
    const ids = new Set<string>()
    for (const r of relations) {
      if (r.target.kind !== 'existing') continue
      if (r.kind === kind || (kind === 'contrast' && (r.kind === 'synonym' || r.kind === 'antonym'))) ids.add(r.target.senseId)
    }
    return ids
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !definition.trim()) return
    const draft = emptyDraft()
    const builtCollocations = collocations.map((col) => col.text.trim()).filter(Boolean)
    const senseId = addSense(graph, draft, cardLang, form, {
      pronunciation: meta.pronunciation,
      partOfSpeech: meta.partOfSpeech || undefined,
      register: meta.register || undefined,
      etymology,
      collocations: builtCollocations,
      definitions: mono ? { [systemLang]: definition } : { [systemLang]: definition, [cardLang]: ownDefinition },
      notes: { [systemLang]: note },
      example,
      exampleTranslations: mono ? {} : { [systemLang]: exampleTranslation },
      source: 'manual',
    })!
    // 舊詞條沒有詞源時，補上這次填的詞源（已有就保留舊的）
    const resolutions: Record<string, 'incoming'> = {}
    if (existing && !existing.etymology && etymology.trim()) {
      draft.lexemes.push({ ...existing, etymology: etymology.trim() })
      resolutions[`lexemes:${existing.id}`] = 'incoming'
    }
    let placeholders = 0
    const link = (kind: RelationKind, target: Target) => {
      const other = resolveTarget(graph, draft, target)
      if (target.kind === 'new') placeholders++
      if (other) relate(graph, draft, senseId, kind, other)
    }
    for (const row of relations) {
      if (mono && row.kind === 'translation') continue
      link(row.kind, row.target)
    }
    try {
      await api.importContent(toExchangeFile(draft), { resolutions })
      if (startNow) await api.setArchived({ itemType: 'sense', itemId: senseId }, false)
      setMessage(
        m.added(form.trim(), existing ? existingSenses.length + 1 : undefined, startNow, placeholders),
      )
      setIssues([])
      reset()
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    }
  }

  const trigger = (
    <button type="button" className="primary add-word-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="plus" size={16} />
      {m.add}
    </button>
  )

  return (
    <>
      {!hideTrigger && (actionsSlot ? createPortal(trigger, actionsSlot) : trigger)}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={m.add}
        className={mode === 'ai' ? 'add-word-modal ai' : 'add-word-modal'}
        head={
          <div className="add-word-head">
            <div>
              <h2>{mode === 'ai' ? m.aiAdd : m.add}</h2>
              <p className="muted small">{mode === 'ai' ? m.aiSub : m.manualSub}</p>
            </div>
            <button type="button" className="add-word-mode" onClick={() => setMode(mode === 'ai' ? 'manual' : 'ai')}>
              <Icon name={mode === 'ai' ? 'edit' : 'sparkle'} size={15} />
              {mode === 'ai' ? m.toManual : m.toAi}
            </button>
          </div>
        }
      >
        {mode === 'ai' ? (
          <AiAddCards key={external?.nonce ?? 'ai'} graph={graph} settings={settings} onCardLang={onCardLang} onChange={onChange} initialTopic={existingSenses.length ? m.newMeaningTopic(form, existingSenses.map((w) => senseGloss(graph, w, settings)).filter(Boolean).join(m.listSep)) : form} />
        ) : (
        <form className="add-word-form" onSubmit={(e) => void submit(e)}>
          <section className="add-word-section wide-all">
            <h3 className="add-word-section-title">{m.lexemeSection}</h3>
            <div className="add-word-section-grid">
              <div className="field wide-all">
                <span className="field-label" id="card-lang-label">
                  {m.cardLang}
                </span>
                <Select
                  value={cardLang}
                  labelId="card-lang-label"
                  options={LANGUAGES.map((l) => ({ value: l.code, label: l.name }))}
                  onChange={(v) => {
                    onCardLang(v)
                    setRelations([])
                    setAdding(undefined)
                  }}
                />
                <span className="field-hint">
                  {mono ? m.monoHint : m.biHint(system, own.trimStart())}
                </span>
              </div>
              <label className="field wide-all">
                <FieldLabel text={m.word} lang={cardLang} />
                <input lang={cardLang} required autoFocus placeholder={m.wordHint(own)} value={form} onChange={(e) => setForm(e.target.value)} />
              </label>

              <WordSuggestions
                title={m.similar}
                items={similar.map((l) => ({ id: l.id, form: l.form, lang: l.lang, info: describe(l.id) }))}
                pickLabel={m.useSimilar}
                onPick={(item) => setForm(item.form)}
                onView={(item) => {
                  setOpen(false)
                  onOpenWord(item.id)
                }}
              />

              {existingSenses.length > 0 && (
                <p className="form-note wide-all">
                  {m.existing(
                    existing!.form,
                    existingSenses.length,
                    existingSenses
                      .map((w) => {
                        const mark = senseMark(graph, w.sense.id)
                        const text = (senseGloss(graph, w, settings) || m.locked).replace(/[。.]$/, '')
                        return mark ? `${mark} ${text}` : text
                      })
                      .join(m.listSep),
                  )}
                </p>
              )}

              {!existing && waitingLinks.length > 0 && (
                <p className="form-note wide-all">
                  {m.waiting(
                    waiting!.form,
                    waitingLinks.map((n) => n.lexeme.form).join(m.listSep),
                  )}
                </p>
              )}

              {(!existing || !existing.etymology) && (
                <label className="field wide-all">
                  <FieldLabel text={m.etymology} optional />
                  <input placeholder={m.etymologyHint} value={etymology} onChange={(e) => setEtymology(e.target.value)} />
                </label>
              )}
            </div>
          </section>

          <section className="add-word-section wide-all">
            <h3 className="add-word-section-title">{m.senseSection}</h3>
            <div className="add-word-section-grid">
              <div className="wide-all">
                <SenseMetaFields
                  value={meta}
                  onChange={(patch) => setMeta((v) => ({ ...v, ...patch }))}
                  pronunciationHint={existingSenses[0]?.sense.pronunciation ?? ''}
                />
              </div>
              <label className="field wide-all">
                <FieldLabel text={m.definition} lang={systemLang} />
                <input
                  lang={systemLang}
                  required
                  placeholder={m.required(system)}
                  value={definition}
                  onChange={(e) => setDefinition(e.target.value)}
                />
              </label>
              {!mono && (
                <label className="field wide-all">
                  <FieldLabel text={m.definition} lang={cardLang} optional />
                  <input
                    lang={cardLang}
                    placeholder={m.optional(own)}
                    value={ownDefinition}
                    onChange={(e) => setOwnDefinition(e.target.value)}
                  />
                </label>
              )}

              <label className="field wide-all">
                <FieldLabel text={m.usage} lang={systemLang} optional />
                <textarea
                  className="prose-input"
                  rows={2}
                  lang={systemLang}
                  placeholder={m.usageHint(system)}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>

              <div className="field wide-all">
                <FieldLabel text={m.collocations} lang={cardLang} optional />
                {collocations.map((col) => (
                  <div key={col.key} className="example-edit">
                    <div className="example-edit-fields">
                      <input
                        lang={cardLang}
                        placeholder={m.collocationHint(own)}
                        value={col.text}
                        onChange={(e) => setCollocations((list) => list.map((x) => (x.key === col.key ? { ...x, text: e.target.value } : x)))}
                      />
                    </div>
                    <button
                      type="button"
                      className="icon-button example-remove"
                      aria-label={m.removeCollocation}
                      onClick={() => setCollocations((list) => list.filter((x) => x.key !== col.key))}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="ghost-button small"
                  onClick={() => setCollocations((list) => [...list, { key: crypto.randomUUID(), text: '' }])}
                >
                  <Icon name="plus" size={14} /> {m.addCollocation}
                </button>
              </div>

              <label className="field wide-all">
                <FieldLabel text={m.example} lang={cardLang} optional />
                <input lang={cardLang} placeholder={m.exampleHint(own)} value={example} onChange={(e) => setExample(e.target.value)} />
              </label>
              {!mono && (
                <label className="field wide-all">
                  <FieldLabel text={m.exampleTranslation} lang={systemLang} optional />
                  <input
                    lang={systemLang}
                    value={exampleTranslation}
                    disabled={!example.trim()}
                    placeholder={example.trim() ? m.optional(system) : m.exampleFirst}
                    onChange={(e) => setExampleTranslation(e.target.value)}
                  />
                </label>
              )}

              <fieldset className="relations wide-all">
                <legend>
                  <FieldLabel text={m.relations} optional />
                </legend>
                <dl className="neighbors">
                  {kinds.map((kind) => {
                    const items = relations.filter((r) => r.kind === kind)
                    return (
                      <div key={kind} className={`neighbor-row relation-${kind}`}>
                        <dt>{rel[kind]}</dt>
                        <dd>
                          {items.map((item) => {
                            const existingWord = item.target.kind === 'existing' ? graph.word(item.target.senseId) : undefined
                            const itemForm = existingWord ? existingWord.lexeme.form : item.target.kind === 'new' ? item.target.form : ''
                            const itemLang = existingWord ? existingWord.lexeme.lang : item.target.kind === 'new' ? item.target.lang : cardLang
                            return (
                              <span key={item.key} className={`chip relation-${kind}`}>
                                {existingWord ? (
                                  <>
                                    <SenseOption graph={graph} word={existingWord} settings={settings} bare={kind === 'translation'} />
                                    {kind === 'translation' && existingWord.lexeme.lang !== systemLang && (
                                      <span className="chip-note">{languageName(existingWord.lexeme.lang)}</span>
                                    )}
                                  </>
                                ) : (
                                  <span className="sense-option">
                                    <span lang={itemLang}>{itemForm}</span>
                                    {kind === 'translation' && itemLang !== systemLang && (
                                      <span className="chip-note">{languageName(itemLang)}</span>
                                    )}
                                    <span className="chip-pending">{m.locked}</span>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className="chip-remove"
                                  aria-label={m.remove(rel[kind], itemForm)}
                                  onClick={() => setRelations((rows) => rows.filter((r) => r.key !== item.key))}
                                >
                                  <Icon name="close" size={12} />
                                </button>
                              </span>
                            )
                          })}
                          {adding !== kind && (
                            <button
                              type="button"
                              className="ghost-button small relation-add-button"
                              aria-label={m.addKind(rel[kind])}
                              title={kind === 'translation' ? m.addTranslation(languageName(systemLang)) : undefined}
                              onClick={() => setAdding(kind)}
                            >
                              <Icon name="plus" size={12} /> {rel[kind]}
                            </button>
                          )}
                          {adding === kind && kind === 'translation' && (
                            <Select
                              ariaLabel={m.translationLang}
                              className="translation-lang"
                              value={transLang}
                              options={LANGUAGES.filter((l) => l.code !== cardLang).map((l) => ({ value: l.code, label: l.name }))}
                              onChange={setTranslationLang}
                            />
                          )}
                          {adding === kind && (
                            <SensePicker
                              key={kind === 'translation' ? transLang : kind}
                              graph={graph}
                              settings={settings}
                              lang={targetLang(kind)}
                              exclude={excludeFor(kind)}
                              onPick={(target) => addRelation(kind, target)}
                              onCancel={() => setAdding(undefined)}
                            />
                          )}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
              </fieldset>
            </div>
          </section>

          <div className="form-actions wide-all">
            {message && <p className="message">{message}</p>}
            <label className="mastered-toggle">
              <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} />
              {m.startNow}
            </label>
            <button type="button" className="link" onClick={() => setOpen(false)}>
              {m.close}
            </button>
            <button className="primary" type="submit" disabled={!form.trim() || !definition.trim()}>
              {m.submit}
            </button>
          </div>
          <IssueList issues={issues} />
        </form>
        )}
      </Modal>
    </>
  )
}
