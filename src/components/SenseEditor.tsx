import { useState, type ReactNode } from 'react'
import { noteIn, withNoteIn, type ContentGraph, type RelationKind, type WordSense } from '../../shared/graph.ts'
import { normalizeForm } from '../../shared/similarForms.ts'

import { PARTS_OF_SPEECH, REGISTERS, type PartOfSpeech, type Sense } from '../../shared/model.ts'
import { PART_OF_SPEECH_LABELS, REGISTER_LABELS } from '../partOfSpeech.ts'
import { Select } from './Select.tsx'
import { AiFillPanel } from './AiFillPanel.tsx'
import type { SenseFill } from '../../shared/senseFillBridge.ts'
import { api, ApiError } from '../api.ts'
import type { Settings } from '../settings.ts'
import { emptyDraft, exampleOf, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { matchForm } from '../../shared/cardBridge.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { langInText } from '../langInText.ts'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { RELATION_LABELS } from '../senseLabel.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    aiFill: 'AI 填寫',
    pos: '詞性',
    register: '語體',
    unset: '不指定',
    pron: '讀音',
    definition: '定義',
    required: (lang: string) => `用${lang}寫，必填`,
    optional: (lang: string) => `用${lang}寫，選填`,
    usage: '補充說明',
    usageHint: (lang: string) => `用${lang}寫，選填：語感、正式程度、地區差異…`,
    collocations: '搭配詞',
    collocationLabel: (lang: string) => `搭配詞（${lang}）`,
    collocationHint: (lang: string) => `${lang}的搭配詞`.trim(),
    removeCollocation: '刪除這個搭配詞',
    addCollocation: '加搭配詞',
    examples: '例句',
    exampleLabel: (lang: string) => `例句（${lang}）`,
    sentence: (lang: string) => `${lang}的句子`.trim(),
    translationLabel: (lang: string) => `翻譯 · ${lang}`,
    translationHint: (lang: string) => `${lang}翻譯，選填`.trim(),
    relationsHint: 'AI 建議的關係，勾選的在儲存時連上',
    newWord: '新的詞',
    ambiguous: (n: number) => `卡庫有 ${n} 個意思，存檔後在關係列選`,
    removeExample: '刪除這個例句',
    addExample: '加例句',
    cancel: '取消',
    save: '儲存',
    startAfter: '補上後開始複習',
  },
  en: {
    aiFill: 'AI fill',
    pos: 'Part of speech',
    register: 'Register',
    unset: 'Not set',
    pron: 'Pronunciation',
    definition: 'Definition',
    required: (lang: string) => `In ${lang.trim()}, required`,
    optional: (lang: string) => `In ${lang.trim()}, optional`,
    usage: 'Usage note',
    usageHint: (lang: string) => `In ${lang.trim()}, optional: nuance, formality, regional use…`,
    collocations: 'Collocations',
    collocationLabel: (lang: string) => `Collocation (${lang})`,
    collocationHint: (lang: string) => `A collocation in ${lang.trim()}`,
    removeCollocation: 'Remove this collocation',
    addCollocation: 'Add collocation',
    examples: 'Examples',
    exampleLabel: (lang: string) => `Example (${lang})`,
    sentence: (lang: string) => `A sentence in ${lang.trim()}`,
    translationLabel: (lang: string) => `Translation · ${lang}`,
    translationHint: (lang: string) => `${lang.trim()} translation, optional`,
    relationsHint: 'Suggested by AI; checked ones are linked when you save',
    newWord: 'new word',
    ambiguous: (n: number) => `${n} meanings in your library; pick one in the relations row after saving`,
    removeExample: 'Remove this example',
    addExample: 'Add example',
    cancel: 'Cancel',
    save: 'Save',
    startAfter: 'Start reviewing after filling in',
  },
})

interface Props {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  onChange: () => Promise<void>
  onDone: () => void
  /** 放在表單最上方、AI 填寫旁的標記（例：缺中文定義） */
  badge?: ReactNode
  /** 鎖住且還沒進度的卡：補上後直接加入複習 */
  activate?: { checked: boolean; set: (v: boolean) => void }
  cancelLabel?: string
  submitLabel?: string
}

/**
 * 編輯一個詞義，欄位規則和新增單字相同（docs/design/card-language-design.md〈新增卡片〉）：
 * - 系統語言的定義（必填）；詞和系統語言不同語言時，多一個選填的原文定義。
 * - 用法說明編輯的是系統語言那一份（noteIn），其他語言的版本保留不動。
 * - 例句是原文，詞和系統語言不同語言時可附系統語言的翻譯。
 * 寫入走一般的匯入流程，以這份為準覆蓋原本的詞義。
 */
export function SenseEditor({ graph, word, settings, onChange, onDone, badge, activate, cancelLabel, submitLabel }: Props) {
  const m = useMessages(M)
  const posLabels = useMessages(PART_OF_SPEECH_LABELS)
  const regLabels = useMessages(REGISTER_LABELS)
  const relLabels = useMessages(RELATION_LABELS)
  const { lexeme, sense } = word
  const { systemLang } = settings
  const sameLang = lexeme.lang === systemLang
  const mono = sameLang
  const system = langInText(systemLang)
  const own = langInText(lexeme.lang)
  const [definition, setDefinition] = useState((sameLang ? sense.definition : sense.definitionTranslations?.[systemLang]) ?? '')
  const [ownDefinition, setOwnDefinition] = useState(sameLang ? '' : (sense.definition ?? ''))
  const [note, setNote] = useState(noteIn(word, systemLang) ?? '')
  const [partOfSpeech, setPartOfSpeech] = useState<PartOfSpeech | ''>(sense.partOfSpeech ?? '')
  const [pronunciation, setPronunciation] = useState(sense.pronunciation ?? '')
  const [register, setRegister] = useState<NonNullable<Sense['register']> | ''>(sense.register ?? '')
  const [collocations, setCollocations] = useState(
    (sense.collocations ?? []).map((col) => ({ key: crypto.randomUUID(), text: col.text, translation: col.translations?.[systemLang] ?? '', rest: col.translations })),
  )
  const [examples, setExamples] = useState(
    sense.examples.map((ex) => ({ key: crypto.randomUUID(), text: ex.text, translation: ex.translations?.[systemLang] ?? '', rest: ex.translations })),
  )
  /** AI 建議的關係（翻譯、同義、反義、容易混淆）：target 是要連的詞義或新詞；卡庫有好幾個同字的意思時沒有 target，請使用者之後自己選 */
  const [suggested, setSuggested] = useState<{ kind: RelationKind; lang: string; form: string; target?: Target; senses: number; on: boolean }[]>([])
  const [aiOpen, setAiOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  function build(): Sense {
    const { definition: _d, definitionTranslations: _t, note: _n, noteTranslations: _nt, partOfSpeech: _p, pronunciation: _pr, register: _rg, collocations: _col, ...rest } = withNoteIn(word, systemLang, note)
    const translations = { ...sense.definitionTranslations }
    let own: string | undefined
    if (sameLang) own = definition.trim() || undefined
    else {
      own = ownDefinition.trim() || undefined
      if (definition.trim()) translations[systemLang] = definition.trim()
      else delete translations[systemLang]
    }
    const nextCollocations = collocations
      .filter((col) => col.text.trim())
      .map((col) => {
        const others = Object.fromEntries(Object.entries(col.rest ?? {}).filter(([l]) => l !== systemLang))
        return exampleOf(col.text, mono ? others : { ...others, [systemLang]: col.translation })
      })
    return {
      ...rest,
      ...(own ? { definition: own } : {}),
      ...(Object.keys(translations).length ? { definitionTranslations: translations } : {}),
      ...(_n ? { note: _n } : {}),
      ...(_nt ? { noteTranslations: _nt } : {}),
      ...(partOfSpeech ? { partOfSpeech } : {}),
      ...(pronunciation.trim() ? { pronunciation: pronunciation.trim() } : {}),
      ...(register ? { register } : {}),
      ...(nextCollocations.length ? { collocations: nextCollocations } : {}),
      examples: examples
        .filter((ex) => ex.text.trim())
        .map((ex) => {
          const others = Object.fromEntries(Object.entries(ex.rest ?? {}).filter(([l]) => l !== systemLang))
          return exampleOf(ex.text, mono ? others : { ...others, [systemLang]: ex.translation })
        }),
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      // 勾選的關係和這個詞義一起寫入（同一次匯入，失敗就都不寫）
      const draft = emptyDraft()
      const created = new Map<string, string>()
      for (const item of suggested) {
        if (!item.on || !item.target) continue
        let other: string | undefined
        if (item.target.kind === 'new') {
          const key = `${item.target.lang}\0${normalizeForm(item.target.form)}`
          other = created.get(key) ?? resolveTarget(graph, draft, item.target, 'ai')
          if (other) created.set(key, other)
        } else {
          other = resolveTarget(graph, draft, item.target, 'ai')
        }
        if (other) relate(graph, draft, sense.id, item.kind, other)
      }
      await api.importContent(
        toExchangeFile({
          ...draft,
          senses: [build(), ...draft.senses],
        }),
        {
          resolutions: {
            [`senses:${sense.id}`]: 'incoming',
          },
        },
      )
      if (activate?.checked) await api.setArchived({ itemType: 'sense', itemId: sense.id }, false)
      onDone()
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  /** AI 填寫的結果填進表單：預設只填空的欄位，replace 時也取代已經填的 */
  function fill(f: SenseFill, replace: boolean) {
    const put = (value: string, next: string | undefined, set: (v: string) => void) => {
      if (next && (replace || !value.trim())) set(next)
    }
    if (f.partOfSpeech && (replace || !partOfSpeech)) setPartOfSpeech(f.partOfSpeech)
    if (f.register && (replace || !register)) setRegister(f.register)
    put(pronunciation, f.pronunciation, setPronunciation)
    put(definition, f.definition, setDefinition)
    if (!sameLang) put(ownDefinition, f.originalDefinition, setOwnDefinition)
    put(note, f.note, setNote)
    const selfNorm = normalizeForm(lexeme.form)
    const collect = (kind: RelationKind, lang: string, forms: string[], excludeSelf: boolean) => {
      const linked = new Set(
        [
          ...(kind === 'translation' ? graph.translations(sense.id, lang) : graph.related(sense.id, kind)),
          ...(kind === 'contrast' ? [...graph.related(sense.id, 'synonym'), ...graph.related(sense.id, 'antonym')] : []),
        ].map((w) => normalizeForm(w.lexeme.form)),
      )
      const seen = new Set<string>()
      return forms.flatMap((form) => {
        const key = normalizeForm(form)
        if (!key || (excludeSelf && key === selfNorm) || linked.has(key) || seen.has(key)) return []
        seen.add(key)
        const exact = matchForm(graph, lang, form).exact
        const target: Target | undefined =
          exact.length === 0 ? { kind: 'new', lang, form } : exact.length === 1 ? { kind: 'existing', senseId: exact[0].sense.id } : undefined
        return [{ kind, lang, form, target, senses: exact.length, on: !!target }]
      })
    }
    const nextSuggested = [
      ...(mono ? [] : collect('translation', systemLang, f.translations, false)),
      ...collect('synonym', lexeme.lang, f.synonyms, true),
      ...collect('antonym', lexeme.lang, f.antonyms, true),
      ...collect('contrast', lexeme.lang, f.contrasts, true),
    ]
    if (nextSuggested.length) setSuggested(nextSuggested)
    const hasCollocations = collocations.some((col) => col.text.trim())
    if (f.collocations.length && (replace || !hasCollocations))
      setCollocations(f.collocations.map((col) => ({ key: crypto.randomUUID(), text: col.text, translation: mono ? '' : (col.translation ?? ''), rest: undefined })))
    const hasExamples = examples.some((ex) => ex.text.trim())
    if (f.examples.length && (replace || !hasExamples))
      setExamples(f.examples.map((ex) => ({ key: crypto.randomUUID(), text: ex.text, translation: mono ? '' : (ex.translation ?? ''), rest: undefined })))
  }

  const updateCollocation = (key: string, patch: Partial<{ text: string; translation: string }>) =>
    setCollocations((list) => list.map((col) => (col.key === key ? { ...col, ...patch } : col)))
  const updateExample = (key: string, patch: Partial<{ text: string; translation: string }>) =>
    setExamples((list) => list.map((ex) => (ex.key === key ? { ...ex, ...patch } : ex)))

  return (
    <form className="sense-editor" onSubmit={(e) => void submit(e)}>
      {aiOpen ? (
        <AiFillPanel
          graph={graph}
          senseId={sense.id}
          systemLang={systemLang}
          current={{
            partOfSpeech: partOfSpeech || undefined,
            register: register || undefined,
            pronunciation: pronunciation || undefined,
            definition,
            originalDefinition: sameLang ? undefined : ownDefinition,
            note,
            etymology: lexeme.etymology,
            collocations: collocations.map((col) => col.text),
            examples: examples.map((ex) => ex.text),
          }}
          onFill={fill}
          onClose={() => setAiOpen(false)}
        />
      ) : (
        <div className="sense-editor-head">
          <button type="button" className="ghost-button small ai-fill-open" onClick={() => setAiOpen(true)}>
            <Icon name="sparkle" size={14} /> {m.aiFill}
          </button>
          {badge}
        </div>
      )}
      <div className="sense-editor-row">
        <div className="field">
          <FieldLabel text={m.pos} optional />
          <Select
            ariaLabel={m.pos}
            value={partOfSpeech}
            options={[{ value: '', label: m.unset }, ...PARTS_OF_SPEECH.map((p) => ({ value: p, label: posLabels[p] }))]}
            onChange={(v) => setPartOfSpeech(v as PartOfSpeech | '')}
          />
        </div>
        <div className="field">
          <FieldLabel text={m.register} optional />
          <Select
            ariaLabel={m.register}
            value={register}
            options={[{ value: '', label: m.unset }, ...REGISTERS.map((r) => ({ value: r, label: regLabels[r] }))]}
            onChange={(v) => setRegister(v as NonNullable<Sense['register']> | '')}
          />
        </div>
        <label className="field">
          <FieldLabel text={m.pron} optional />
          <input
            value={pronunciation}
            onChange={(e) => setPronunciation(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <FieldLabel text={m.definition} lang={systemLang} />
        <textarea
          className="prose-input"
          rows={2}
          lang={systemLang}
          required
          placeholder={m.required(system)}
          value={definition}
          onChange={(e) => setDefinition(e.target.value)}
        />
      </label>
      {suggested.length > 0 && (
        <div className="field">
          <p className="muted small">{m.relationsHint}</p>
          {(['translation', 'synonym', 'antonym', 'contrast'] as const).map((kind) => {
            const items = suggested.map((item, idx) => ({ item, idx })).filter(({ item }) => item.kind === kind)
            if (!items.length) return null
            const lang = items[0].item.lang
            return (
              <div key={kind} className="field">
                <FieldLabel text={relLabels[kind]} lang={lang} optional />
                <div className="fill-translations">
                  {items.map(({ item, idx }) => (
                    <label key={`${item.kind}:${item.form}`} className={item.target ? 'mastered-toggle' : 'mastered-toggle disabled'}>
                      <input
                        type="checkbox"
                        disabled={!item.target}
                        checked={item.on}
                        onChange={(e) => setSuggested((list) => list.map((x, j) => (j === idx ? { ...x, on: e.target.checked } : x)))}
                      />
                      <span lang={item.lang}>{item.form}</span>
                      {!item.target ? (
                        <span className="muted small">{m.ambiguous(item.senses)}</span>
                      ) : (
                        item.target.kind === 'new' && <span className="muted small">{m.newWord}</span>
                      )}
                    </label>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {!sameLang && (
        <label className="field">
          <FieldLabel text={m.definition} lang={lexeme.lang} optional />
          <textarea
            className="prose-input"
            rows={2}
            lang={lexeme.lang}
            placeholder={m.optional(own)}
            value={ownDefinition}
            onChange={(e) => setOwnDefinition(e.target.value)}
          />
        </label>
      )}
      <label className="field">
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
      <div className="field">
        <FieldLabel text={m.collocations} lang={lexeme.lang} optional />
        {collocations.map((col) => (
          <div key={col.key} className="example-edit">
            <div className="example-edit-fields">
              <input
                lang={lexeme.lang}
                aria-label={m.collocationLabel(own.trim())}
                placeholder={m.collocationHint(own)}
                value={col.text}
                onChange={(e) => updateCollocation(col.key, { text: e.target.value })}
              />
              {!mono && (
                <label className="field">
                  <span className="example-input-label">{m.translationLabel(system.trim())}</span>
                  <input
                    lang={systemLang}
                    placeholder={m.translationHint(system)}
                    value={col.translation}
                    onChange={(e) => updateCollocation(col.key, { translation: e.target.value })}
                  />
                </label>
              )}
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
          onClick={() => setCollocations((list) => [...list, { key: crypto.randomUUID(), text: '', translation: '', rest: undefined }])}
        >
          <Icon name="plus" size={14} /> {m.addCollocation}
        </button>
      </div>
      <div className="field">
        <FieldLabel text={m.examples} lang={lexeme.lang} optional />
        {examples.map((ex) => (
          <div key={ex.key} className="example-edit">
            <div className="example-edit-fields">
              <input
                lang={lexeme.lang}
                aria-label={m.exampleLabel(own.trim())}
                placeholder={m.sentence(own)}
                value={ex.text}
                onChange={(e) => updateExample(ex.key, { text: e.target.value })}
              />
              {!mono && (
                <label className="field">
                <span className="example-input-label">{m.translationLabel(system.trim())}</span>
                <input
                  lang={systemLang}
                  placeholder={m.translationHint(system)}
                  value={ex.translation}
                  onChange={(e) => updateExample(ex.key, { translation: e.target.value })}
                />
                </label>
              )}
            </div>
            <button
              type="button"
              className="icon-button example-remove"
              aria-label={m.removeExample}
              onClick={() => setExamples((list) => list.filter((x) => x.key !== ex.key))}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="ghost-button small"
          onClick={() => setExamples((list) => [...list, { key: crypto.randomUUID(), text: '', translation: '', rest: undefined }])}
        >
          <Icon name="plus" size={14} /> {m.addExample}
        </button>
      </div>
      <div className="form-actions">
        {activate && (
          <label className="mastered-toggle sense-editor-activate">
            <input type="checkbox" checked={activate.checked} onChange={(e) => activate.set(e.target.checked)} />
            {m.startAfter}
          </label>
        )}
        {message && <p className="error-text">{message}</p>}
        <button type="button" className="link" onClick={onDone}>
          {cancelLabel ?? m.cancel}
        </button>
        <button className="primary" type="submit" disabled={busy || !definition.trim()}>
          {submitLabel ?? m.save}
        </button>
      </div>
      <IssueList issues={issues} />
    </form>
  )
}
