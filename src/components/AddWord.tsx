import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { definitionIn, type ContentGraph, type RelationKind } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { toDateString } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { senseCardState } from '../../shared/cardState.ts'
import { CARD_STATE_LABELS, progressMap, senseKey, wordCardSummary } from '../cardStatus.ts'
import { splitForm } from '../../shared/splitForms.ts'
import { RELATION_LABELS, senseGloss, senseMark, senseTitle } from '../senseLabel.ts'
import { LANGUAGES } from '../../shared/languages.ts'
import type { Settings } from '../settings.ts'
import { addSense, emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { langInText } from '../langInText.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'
import { AiAddCards } from './AiAddCards.tsx'
import { IssueList } from './IssueList.tsx'
import { Select } from './Select.tsx'
import { SensePicker, TranslationChoices } from './SensePicker.tsx'
import { useTranslationTarget } from '../useTranslationTarget.ts'
import { WordSuggestions } from './WordSuggestions.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    translationOf: (forms: string) => `${forms} 的翻譯`,
    sep: '、',
    ambiguous: (t: string) => `「${t}」有好幾個意思，請先選一個`,
    added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) =>
      `已新增「${form}」` +
      (nth ? `（第 ${nth} 個意思）` : '') +
      (startNow ? '，今天開始複習' : '，先放在鎖定') +
      (placeholders ? `；另外建了 ${placeholders} 張鎖定的卡，補上定義、解鎖後才會複習` : ''),
    add: '新增單字',
    aiAdd: 'AI 新增單字',
    aiSub: '給主題或詞清單，先預覽，確認後才寫入',
    manualSub: '一個意思就是一張字卡',
    toManual: '手動新增',
    toAi: 'AI 新增',
    cardLang: '卡片語言',
    monoHint: '和系統語言相同：只要一個定義，沒有翻譯',
    biHint: (system: string, own: string) => `一定要有${system}的定義；${own}的定義、翻譯、例句都是選填`,
    word: '單字',
    wordHint: (own: string) => `${own}的單字`.trim(),
    pron: '讀音',
    similar: '卡庫裡相近的詞',
    useSimilar: (f: string) => `改用「${f}」，加它的新意思`,
    existing: (form: string, n: number, list: string) => `「${form}」已經有 ${n} 個意思：${list}。這次會加上新的意思。`,
    locked: '鎖定',
    listSep: '；',
    definition: '定義',
    required: (lang: string) => `用${lang}寫，必填`,
    optional: (lang: string) => `用${lang}寫，選填`,
    translation: '翻譯',
    translationHint: (lang: string) => `${lang}的詞，選填；多個詞用「、」分開`,
    translationLang: '翻譯的語言',
    otherLangHint: (system: string, trans: string) => `卡片上只顯示${system}的翻譯；${trans}的翻譯會存著，換系統語言時出現。`,
    inLibrary: '卡庫裡已經有的詞',
    useTranslation: (f: string) => `翻譯用「${f}」`,
    usage: '補充說明',
    usageHint: (lang: string) => `用${lang}寫，選填：語感、搭配詞、正式程度、地區差異…`,
    etymology: '詞根／詞源',
    etymologyHint: '選填：詞根、詞綴拆解或漢字詞源',
    example: '例句',
    exampleHint: (own: string) => `${own}的句子，選填`.trim(),
    exampleTranslation: '例句翻譯',
    exampleFirst: '先填例句',
    relations: '同義、反義、容易混淆',
    relation: '關係',
    newLocked: (form: string) => `${form}（新的詞，鎖定）`,
    change: '換',
    removeRelation: '移除這條關係',
    addRelation: '加一條關係',
    startNow: '加入後開始複習',
    close: '關閉',
    submit: '加入字卡',
  },
  en: {
    translationOf: (forms: string) => `translation of ${forms}`,
    sep: ', ',
    ambiguous: (t: string) => `“${t}” has several meanings. Pick one first.`,
    added: (form: string, nth: number | undefined, startNow: boolean, placeholders: number) =>
      `Added “${form}”` +
      (nth ? ` (meaning ${nth})` : '') +
      (startNow ? ', in review from today' : ', locked for now') +
      (placeholders ? `. Also made ${placeholders} locked card${placeholders === 1 ? '' : 's'}; they join review once defined and unlocked.` : ''),
    add: 'Add word',
    aiAdd: 'Add words with AI',
    aiSub: 'Give a topic or word list. Preview first; nothing is saved until you confirm.',
    manualSub: 'Each meaning is one card',
    toManual: 'Add by hand',
    toAi: 'Add with AI',
    cardLang: 'Card language',
    monoHint: 'Same as the system language: one definition, no translation',
    biHint: (system: string, own: string) => `Required: a definition in ${system.trim()}. Optional: a definition in ${own.trim()}, translations and examples.`,
    word: 'Word',
    wordHint: (own: string) => `Word in ${own.trim()}`,
    pron: 'Pronunciation',
    similar: 'Similar words in your library',
    useSimilar: (f: string) => `Use “${f}” and add a new meaning to it`,
    existing: (form: string, n: number, list: string) => `“${form}” already has ${n} meaning${n === 1 ? '' : 's'}: ${list}. This adds a new one.`,
    locked: 'Locked',
    listSep: '; ',
    definition: 'Definition',
    required: (lang: string) => `In ${lang.trim()}, required`,
    optional: (lang: string) => `In ${lang.trim()}, optional`,
    translation: 'Translation',
    translationHint: (lang: string) => `${lang.trim()} word, optional; separate several with “、”`,
    translationLang: 'Translation language',
    otherLangHint: (system: string, trans: string) => `Cards show only ${system} translations. The ${trans} translation is kept and appears if you switch the system language.`,
    inLibrary: 'Already in your library',
    useTranslation: (f: string) => `Translate as “${f}”`,
    usage: 'Usage note',
    usageHint: (lang: string) => `In ${lang.trim()}, optional: nuance, collocations, formality, regional use…`,
    etymology: 'Root / Etymology',
    etymologyHint: 'Optional: root/affix breakdown or character origin',
    example: 'Example',
    exampleHint: (own: string) => `Sentence in ${own.trim()}, optional`,
    exampleTranslation: 'Example translation',
    exampleFirst: 'Write the example first',
    relations: 'Synonyms, antonyms, easily confused',
    relation: 'Relation',
    newLocked: (form: string) => `${form} (new word, locked)`,
    change: 'Change',
    removeRelation: 'Remove this relation',
    addRelation: 'Add a relation',
    startNow: 'Start reviewing once added',
    close: 'Close',
    submit: 'Add card',
  },
})

/** 新增單字時能加的關係（翻譯另有欄位） */
const ROW_KINDS: RelationKind[] = ['synonym', 'antonym', 'contrast']

interface RelationRow {
  key: string
  kind: RelationKind
  target?: Target
}

/**
 * 新增單字：一個新的詞義，也就是一張新的字卡。欄位規則見 docs/design/card-language-design.md〈新增卡片〉。
 * - 最上面先選卡片語言（預設上次用的）。欄位只看「卡片語言是否等於系統語言」決定，placeholder 寫明語言與必填／選填。
 * - 系統語言的定義必填；卡片語言不同時多一個選填的原文定義。用法說明存成系統語言那一份（noteIn）。
 * - 同一個詞已經存在時，加的是它的新意思（一詞多義）。
 * - 卡庫裡寫法相近的詞列在單字下方當推薦：點了就改用那個詞（加它的新意思），也可以查看；不點就照常新增。
 *   翻譯欄同樣推薦系統語言裡已經有的詞。比對都是 shared/similarForms.ts 的 searchForms。
 * - 翻譯（卡片語言不同時、選填）是連到系統語言的詞義；多個詞用「、」分開，每個各自成為一個詞（見 shared/splitForms.ts）。
 * - 例句是原文、選填；卡片語言不同時可附系統語言的翻譯。
 * - 可以加多條同義、反義、容易混淆，只能連同語言的卡；受詞是現有的詞義，或當場新增的詞（還沒有定義，是一張已鎖定的卡）。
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
  external?: { form: string; nonce: number }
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
    setMode('manual')
    setOpen(true)
  }
  const [pronunciation, setPronunciation] = useState('')
  const [translation, setTranslation] = useState('')
  // 翻譯的語言（預設系統語言）：卡片上只顯示系統語言的翻譯，其他語言的存著，換系統語言時就會出現
  const [translationLang, setTranslationLang] = useState(systemLang)
  const transLang = translationLang === cardLang ? systemLang : translationLang
  const trans = langInText(transLang)
  const [definition, setDefinition] = useState('')
  const [ownDefinition, setOwnDefinition] = useState('')
  const [note, setNote] = useState('')
  const [etymology, setEtymology] = useState('')
  const [example, setExample] = useState('')
  const [exampleTranslation, setExampleTranslation] = useState('')
  const [relations, setRelations] = useState<RelationRow[]>([])
  // 主要那個詞預設加入複習；翻譯、關係另一端新建的詞是封存或已鎖定
  const [startNow, setStartNow] = useState(true)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const translationTarget = useTranslationTarget(graph, transLang, mono ? '' : translation)

  // 同一個詞已經有的意思：新增的會是另一個意思
  const existing = graph.lexemesByForm(cardLang, form)[0]
  const existingSenses = existing ? graph.sensesOf(existing.id).map((sense) => ({ lexeme: existing, sense })) : []

  // 推薦卡庫裡寫法相近的詞（同一個詞另有「已經有 N 個意思」的說明）
  const similar = useMemo(() => {
    const same = new Set(graph.lexemesByForm(cardLang, form).map((l) => l.id))
    const candidates = graph.content.lexemes.filter((l) => l.lang === cardLang && !same.has(l.id))
    return searchForms(form, candidates, (l) => l.form, undefined, 5).map((s) => s.item)
  }, [graph, cardLang, form])

  // 翻譯欄：推薦系統語言裡已經有的詞（多個翻譯用「、」分開時，看正在打的最後一個）
  const translationParts = translation.split('、')
  const translationTyping = translationParts[translationParts.length - 1]
  const translationSuggestions = useMemo(() => {
    if (mono) return []
    const same = new Set(graph.lexemesByForm(transLang, translationTyping).map((l) => l.id))
    const candidates = graph.content.lexemes.filter((l) => l.lang === transLang && !same.has(l.id))
    return searchForms(translationTyping, candidates, (l) => l.form, undefined, 5).map((s) => s.item)
  }, [graph, transLang, translationTyping, mono])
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
    setPronunciation('')
    setTranslation('')
    setDefinition('')
    setOwnDefinition('')
    setNote('')
    setEtymology('')
    setExample('')
    setExampleTranslation('')
    setRelations([])
    translationTarget.setChosen(undefined)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !definition.trim()) return
    if (translationTarget.ambiguous && splitForm(translation).length <= 1) {
      setMessage(m.ambiguous(translation.trim()))
      return
    }
    const draft = emptyDraft()
    const senseId = addSense(graph, draft, cardLang, form, {
      pronunciation,
      etymology,
      definitions: mono ? { [systemLang]: definition } : { [systemLang]: definition, [cardLang]: ownDefinition },
      notes: { [systemLang]: note },
      example,
      exampleTranslations: mono ? {} : { [systemLang]: exampleTranslation },
      source: 'manual',
      tags: ['manual'],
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
    // 好幾個翻譯（「鹿、梅花鹿」）各自連一個詞：已經有、而且只有一個意思的詞直接連，其他新增已鎖定的
    const parts = mono ? [] : splitForm(translation)
    if (parts.length > 1) {
      for (const part of parts) {
        const senses = graph.lexemesByForm(transLang, part).flatMap((l) => graph.sensesOf(l.id))
        link('translation', senses.length === 1 ? { kind: 'existing', senseId: senses[0].id } : { kind: 'new', lang: transLang, form: part })
      }
    } else if (translationTarget.target) link('translation', translationTarget.target)
    for (const row of relations) if (row.target) link(row.kind, row.target)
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

  const updateRow = (key: string, patch: Partial<RelationRow>) =>
    setRelations((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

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
          <AiAddCards key={external?.nonce ?? 'ai'} graph={graph} settings={settings} onCardLang={onCardLang} onChange={onChange} initialTopic={form} />
        ) : (
        <form className="add-word-form" onSubmit={(e) => void submit(e)}>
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
                translationTarget.setChosen(undefined)
                setRelations([])
              }}
            />
            <span className="field-hint">
              {mono ? m.monoHint : m.biHint(system, own.trimStart())}
            </span>
          </div>
          <label className="field">
            <FieldLabel text={m.word} lang={cardLang} />
            <input lang={cardLang} required autoFocus placeholder={m.wordHint(own)} value={form} onChange={(e) => setForm(e.target.value)} />
          </label>
          <label className="field">
            <FieldLabel text={m.pron} optional />
            <input value={pronunciation} onChange={(e) => setPronunciation(e.target.value)} />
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
                    const text = senseGloss(graph, w, settings) || m.locked
                    return mark ? `${mark} ${text}` : text
                  })
                  .join(m.listSep),
              )}
            </p>
          )}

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

          {!mono && (
            <div className="field wide-all">
              <FieldLabel text={m.translation} lang={transLang} optional />
              <div className="translation-row">
                <input
                  lang={transLang}
                  aria-label={m.translation}
                  placeholder={m.translationHint(trans.trimStart())}
                  value={translation}
                  onChange={(e) => {
                    setTranslation(e.target.value)
                    translationTarget.setChosen(undefined)
                  }}
                />
                <Select
                  ariaLabel={m.translationLang}
                  className="translation-lang"
                  value={transLang}
                  options={LANGUAGES.filter((l) => l.code !== cardLang).map((l) => ({ value: l.code, label: l.name }))}
                  onChange={(lang) => {
                    setTranslationLang(lang)
                    translationTarget.setChosen(undefined)
                  }}
                />
              </div>
              {transLang !== systemLang && (
                <span className="field-hint">{m.otherLangHint(system.trim(), trans.trim())}</span>
              )}
            </div>
          )}
          {!mono && (
            <WordSuggestions
              title={m.inLibrary}
              items={translationSuggestions.map((l) => ({ id: l.id, form: l.form, lang: l.lang, info: describe(l.id) }))}
              pickLabel={m.useTranslation}
              onPick={(item) => {
                setTranslation([...translationParts.slice(0, -1), item.form].join('、'))
                translationTarget.setChosen(undefined)
              }}
            />
          )}
          {!mono && splitForm(translation).length <= 1 && (
            <TranslationChoices graph={graph} settings={settings} text={translation} state={translationTarget} />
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
          {(!existing || !existing.etymology) && (
            <label className="field wide-all">
              <FieldLabel text={m.etymology} optional />
              <input placeholder={m.etymologyHint} value={etymology} onChange={(e) => setEtymology(e.target.value)} />
            </label>
          )}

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
            {relations.map((row) => (
              <div key={row.key} className="relation-row">
                <Select
                  ariaLabel={m.relation}
                  value={row.kind}
                  options={ROW_KINDS.map((k) => ({ value: k, label: rel[k] }))}
                  onChange={(v) => updateRow(row.key, { kind: v as RelationKind })}
                />
                {row.target ? (
                  <span className="target-chosen">
                    <span>
                      {row.target.kind === 'existing'
                        ? (() => {
                            const w = graph.word(row.target.senseId)!
                            const gloss = senseGloss(graph, w, settings)
                            return `${senseTitle(graph, w)}${gloss ? `（${gloss}）` : ''}`
                          })()
                        : m.newLocked(row.target.form)}
                    </span>
                    <button type="button" className="link small" onClick={() => updateRow(row.key, { target: undefined })}>
                      {m.change}
                    </button>
                  </span>
                ) : (
                  <SensePicker graph={graph} settings={settings} lang={cardLang} onPick={(target) => updateRow(row.key, { target })} />
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={m.removeRelation}
                  onClick={() => setRelations((rows) => rows.filter((r) => r.key !== row.key))}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ghost-button small"
              onClick={() => setRelations((rows) => [...rows, { key: crypto.randomUUID(), kind: 'synonym' }])}
            >
              <Icon name="plus" size={14} /> {m.addRelation}
            </button>
          </fieldset>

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
