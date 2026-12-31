import { Fragment, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ENRICH_BATCH_LIMIT,
  buildEnrichPrompt,
  enrichedSense,
  enrichmentFile,
  missingRelations,
  enrichCandidates,
  lockedSenseIds,
  missingDefinition,
  missingMeta,
  type MetaField,
  parseEnrichReply,
  type SenseEnrichment,
} from '../../shared/enrichBridge.ts'
import type { ValidationIssue } from '../../shared/exchange.ts'
import { definitionIn, noteIn, type ContentGraph, type WordSense } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState, Sense } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { enrichLinks, enrichRelationsDraft, type EnrichLink } from '../enrichDraft.ts'
import { RELATION_LABELS, senseTitle, UNSURE_LABEL } from '../senseLabel.ts'
import { loadRewritten, saveRewritten } from '../rewrittenSenses.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { LangPicker } from './LangPicker.tsx'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { Modal } from './Modal.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { BRIDGE } from '../bridgeMessages.ts'
import { PART_OF_SPEECH_LABELS, REGISTER_LABELS } from '../partOfSpeech.ts'
import { progressMap, senseKey } from '../cardStatus.ts'
import { normalizeForm } from '../../shared/similarForms.ts'
import { copyText } from '../clipboard.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    preview: (n: number) => `${n} 個意思有新的內容，確認後寫入`,
    nothing: '回答裡沒有新的內容',
    done: (n: number) => `已補上 ${n} 個意思`,
    missing: (lang: string, n: number) => `${lang} 有 ${n} 個意思的資料還沒補齊`,
    lockedPart: (n: number) => `，其中 ${n} 個鎖定中，排在最前面`,
    otherLangs: '其他語言也有要補的：',
    more: (n: number) => `再列出一些（還有 ${n} 個）`,
    noDefinition: '缺定義',
    definition: '定義',
    trigger: '補充',
    title: '補齊單字卡資料',
    whichLang: '語言',
    allDone: (lang: string) => `${lang}的卡都補齊了。`,
    pickTitle: (n: number, max: number) => `要補的意思（已選 ${n}，一次最多 ${max} 個）`,
    clear: '清除',
    first: (n: number) => `選下 ${n} 個`,
    pickLabel: '要補的意思',
    noUsage: '缺用法',
    noExamples: '缺例句',
    noMeta: { partOfSpeech: '缺詞性', register: '缺語體', pronunciation: '缺讀音' } as Record<MetaField, string>,
    meta: '詞性／語體／讀音',
    noRelations: '缺關係',
    sep: '、',
    newWord: '未新增',
    ambiguous: '有好幾個意思：先連上，之後點連結選是哪一個',
    related: '相關的詞',
    notesHint: '例：例句偏口語、補充說明提一下印尼與馬來西亞的差別',
    useApi: '用 LLM API 補充',
    tooMany: (max: number) => `一次最多 ${max} 個，太多時 LLM 容易漏寫。`,
    promptLabel: '補充用的 Prompt',
    usage: '用法',
    discard: '放棄',
    save: (n: number) => `寫入 ${n} 個意思`,
    overwrite: '覆蓋原本內容（不勾只補缺的）',
    overwriteHint: '定義會改寫成詞典式的正式寫法，詞性、語體、讀音、用法與例句也一起重寫；相關的詞只加不刪，複習進度不變。寫入前先預覽，每張卡都會列出原本的內容。',
    rewriteSubtitle: (lang: string, n: number, done: number) => `${lang} 有 ${n} 個意思可以重寫${done ? `，已重寫 ${done} 個，排在最後面` : ''}`,
    rewriteTitle: (n: number, max: number) => `要重寫的意思（已選 ${n}，一次最多 ${max} 個）`,
    rewritten: '已重寫',
    search: '搜尋要重寫的詞',
    doneRewrite: (n: number) => `已重寫 ${n} 個意思`,
    before: '原本',
    ownDefinition: (lang: string) => `${lang}定義`,
    examples: '例句',
    rewriteApi: '用 LLM API 重寫',
    footer: (system: string) => `只補缺的：已有的內容不會被覆蓋，新例句接在原本的後面；例句附${system}翻譯。卡庫裡沒有的相關詞是未註冊的詞，不放卡庫。`,
  },
  en: {
    preview: (n: number) => `${n} meaning${n === 1 ? ' has' : 's have'} new details. Nothing is saved until you confirm.`,
    nothing: 'Nothing new in the reply',
    done: (n: number) => `Filled in ${n} meaning${n === 1 ? '' : 's'}`,
    missing: (lang: string, n: number) => `${n} ${lang} meaning${n === 1 ? ' has' : 's have'} details missing`,
    lockedPart: (n: number) => `; ${n} locked, listed first`,
    otherLangs: 'Other languages with gaps: ',
    more: (n: number) => `Show more (${n} left)`,
    noDefinition: 'no definition',
    definition: 'Definition',
    trigger: 'Fill gaps',
    title: 'Fill in missing card details',
    whichLang: 'Language',
    allDone: (lang: string) => `Every ${lang} card is complete.`,
    pickTitle: (n: number, max: number) => `Meanings to fill in (${n} selected, up to ${max} at a time)`,
    clear: 'Clear',
    first: (n: number) => `Select next ${n}`,
    pickLabel: 'Meanings to fill in',
    noUsage: 'no usage',
    noExamples: 'no examples',
    noMeta: { partOfSpeech: 'no part of speech', register: 'no register', pronunciation: 'no pronunciation' } as Record<MetaField, string>,
    meta: 'Part of speech / register / pronunciation',
    noRelations: 'no related words',
    sep: ', ',
    newWord: 'not added',
    ambiguous: 'has several meanings; linked for now, tap the link later to pick one',
    related: 'Related words',
    notesHint: 'e.g. casual examples; note differences between Indonesia and Malaysia',
    useApi: 'Fill in with LLM API',
    tooMany: (max: number) => `Up to ${max} at a time; with more, the LLM tends to skip some.`,
    promptLabel: 'Usage prompt',
    usage: 'Usage',
    discard: 'Discard',
    save: (n: number) => `Save ${n} meaning${n === 1 ? '' : 's'}`,
    overwrite: 'Overwrite existing content (otherwise only gaps are filled)',
    overwriteHint: 'Definitions are rewritten in a formal dictionary style, along with part of speech, register, pronunciation, usage and examples. Related words are only added, and review progress stays the same. You preview everything first, next to the current content.',
    rewriteSubtitle: (lang: string, n: number, done: number) => `${n} ${lang} meaning${n === 1 ? '' : 's'} can be rewritten${done ? `; ${done} already done, listed last` : ''}`,
    rewriteTitle: (n: number, max: number) => `Meanings to rewrite (${n} selected, up to ${max} at a time)`,
    rewritten: 'rewritten',
    search: 'Search words to rewrite',
    doneRewrite: (n: number) => `Rewrote ${n} meaning${n === 1 ? '' : 's'}`,
    before: 'Before',
    ownDefinition: (lang: string) => `${lang} definition`,
    examples: 'Examples',
    rewriteApi: 'Rewrite with LLM API',
    footer: (system: string) => `Only fills gaps: existing details are kept and new examples go after the old ones, with ${system} translations. Related words not in the library are added as unregistered words.`,
  },
})

/** 清單一次列幾個：鎖住的卡可能有上千張，全部畫出來會卡 */
const PAGE = 60

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  actionsSlot?: HTMLElement | null
}

/** 一筆預覽：補充後的詞義（沒有新的用法、例句時沒有）、這次新增的東西與要加的關係 */
interface Preview {
  senseId: string
  next?: Sense
  definition?: string
  /** 新補上的詞性、語體、讀音 */
  meta: { partOfSpeech?: Sense['partOfSpeech']; register?: Sense['register']; pronunciation?: string }
  note?: string
  examples: Sense['examples']
  links: EnrichLink[]
  /** 覆蓋時：詞本身語言的新定義，與被取代的原本內容 */
  ownDefinition?: string
  before?: { definition?: string; ownDefinition?: string; meta?: string; note?: string; examples?: string[] }
}

/**
 * 補充用法與例句（卡庫頁首右上角的按鈕＋彈出視窗）：替缺定義（鎖住）、用法說明、例句或關係的詞義，請 LLM（API 或 Prompt Bridge）補上。
 * 結果先預覽、可逐個取消，確認後一次送 /api/import 覆蓋那些詞義（已有的內容保留）。
 * 打開「覆蓋原本內容」時列出全部的卡、整份重寫，預覽並列原本的內容，而且一定要先預覽才能寫入。
 */
export function EnrichPanel({ graph, progress, settings, updateSettings, onChange, actionsSlot }: Props) {
  const m = useMessages(M)
  const posLabels = useMessages(PART_OF_SPEECH_LABELS)
  const registerLabels = useMessages(REGISTER_LABELS)
  const b = useMessages(BRIDGE)
  const rel = useMessages(RELATION_LABELS)
  const { unsure: unsureLabel } = useMessages(UNSURE_LABEL)
  const uiLang = useUiLang()
  const { systemLang } = settings
  // 一次補一個語言（預設上次選的）
  const learnLang = settings.lastLang
  const mono = learnLang === systemLang
  // 按鈕上的數字是篩選中的全部語言，不只這次選的，免得別的語言缺的卡看不到
  const langs = settings.langs
  const byLang = useMemo(
    () => new Map([...new Set([learnLang, ...langs])].map((lang) => [lang, enrichCandidates(graph, lang, systemLang)])),
    [graph, langs, learnLang, systemLang],
  )
  const [overwrite, setOverwrite] = useState(false)
  const [rewritten, setRewritten] = useState<ReadonlySet<string>>(loadRewritten)
  const [search, setSearch] = useState('')
  /** 覆蓋時列全部的卡：複習中的最前面，再來是有定義的、鎖住的，重寫過的排最後面 */
  const rewriteList = (lang: string) => {
    const all = enrichCandidates(graph, lang, systemLang, true)
    const states = progressMap(progress)
    const rank = (w: WordSense) => {
      if (rewritten.has(w.sense.id)) return 3
      if (missingDefinition(w, systemLang)) return 2
      const state = states.get(senseKey(w.sense.id))
      return state && !state.archived ? 0 : 1
    }
    return all.map((w) => ({ w, r: rank(w) })).sort((a, z) => a.r - z.r).map(({ w }) => w)
  }
  const gaps = byLang.get(learnLang) ?? []
  const candidates = overwrite ? rewriteList(learnLang) : gaps
  const total = [...byLang.values()].reduce((n, list) => n + list.length, 0)
  const lockedCount = gaps.filter((w) => missingDefinition(w, systemLang)).length
  const otherLangs = [...byLang].filter(([lang, list]) => lang !== learnLang && list.length > 0)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>(() => candidates.slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))
  // 這次開著時已經補過的：AI 找不到關係的卡會一直算「缺」，不記住就會每次都選到同一批
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set())
  const [shown, setShown] = useState(PAGE)
  const [notes, setNotes] = useState('')
  const [ai, setAi] = useState<{ available: boolean; model?: string }>()
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [previews, setPreviews] = useState<Preview[]>([])
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])

  useEffect(() => {
    if (open && !ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [open, ai])

  const query = overwrite ? normalizeForm(search) : ''
  const listed = query ? candidates.filter((w) => normalizeForm(w.lexeme.form).includes(query)) : candidates

  // 補完或換語言後，不再缺的就不算選了
  const selected = picked.filter((id) => candidates.some((w) => w.sense.id === id))
  const setSelected = setPicked
  const nextBatch = (skip: ReadonlySet<string>) =>
    setPicked(candidates.filter((w) => !skip.has(w.sense.id)).slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))
  const firstBatch = () => nextBatch(candidates.every((w) => handled.has(w.sense.id)) ? new Set() : handled)

  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const request = { senseIds: selected, learnLang, systemLang, notes, overwrite }

  const parse = () => parseEnrichReply(reply, new Set(selected), lockedSenseIds(graph, selected, systemLang, overwrite))
  const switchLang = (lastLang: string) => {
    const list = overwrite ? rewriteList(lastLang) : (byLang.get(lastLang) ?? enrichCandidates(graph, lastLang, systemLang))
    setPicked(list.slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))
    setShown(PAGE)
    updateSettings({ lastLang })
  }

  /** 兩種模式的 Prompt 不同：換了就丟掉還沒寫入的回答，免得用錯規則 */
  const switchMode = (on: boolean) => {
    setOverwrite(on)
    setPicked((on ? rewriteList(learnLang) : gaps).slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))
    setHandled(new Set())
    setSearch('')
    setShown(PAGE)
    setPrompt(undefined)
    setReply('')
    setPreviews([])
    report()
  }

  const metaText = (meta: Preview['meta']) =>
    [meta.partOfSpeech && posLabels[meta.partOfSpeech], meta.register && registerLabels[meta.register], meta.pronunciation].filter(Boolean).join(' · ')

  /** 覆蓋：只列有變的欄位，附上原本的 */
  const rewritePreview = (word: WordSense, next: Sense, links: EnrichLink[]): Preview => {
    const { sense } = word
    const after = { ...word, sense: next }
    const changed = <T,>(a: T, z: T) => (JSON.stringify(a) === JSON.stringify(z) ? undefined : z)
    const definition = changed(definitionIn(word, systemLang), definitionIn(after, systemLang))
    const ownDefinition = mono ? undefined : changed(sense.definition, next.definition)
    const note = changed(noteIn(word, systemLang), noteIn(after, systemLang))
    const metaOf = (s: Sense): Preview['meta'] => ({ partOfSpeech: s.partOfSpeech, register: s.register, pronunciation: s.pronunciation })
    const meta = changed(metaOf(sense), metaOf(next))
    const examples = changed(sense.examples, next.examples)
    return {
      senseId: sense.id,
      next,
      definition,
      ownDefinition,
      meta: meta ?? {},
      note,
      examples: examples ?? [],
      links,
      before: {
        definition: definition && definitionIn(word, systemLang),
        ownDefinition: ownDefinition && sense.definition,
        meta: meta && metaText(metaOf(sense)),
        note: note && noteIn(word, systemLang),
        examples: examples && sense.examples.map((e) => e.text),
      },
    }
  }

  const toPreviews = (items: SenseEnrichment[]): Preview[] =>
    items.flatMap((item) => {
      const word = graph.word(item.senseId)
      if (!word) return []
      const next = enrichedSense(word, item, systemLang, overwrite)
      const links = enrichLinks(graph, item, systemLang)
      if (!next && !links.length) return []
      if (overwrite && next) return [rewritePreview(word, next, links)]
      const before = noteIn(word, systemLang)
      return [
        {
          senseId: item.senseId,
          next,
          definition: next && missingDefinition(word, systemLang) ? definitionIn({ ...word, sense: next }, systemLang) : undefined,
          meta: next ? Object.fromEntries(missingMeta(word).flatMap((f) => (next[f] ? [[f, next[f]]] : []))) : {},
          note: next && !before ? noteIn({ ...word, sense: next }, systemLang) : undefined,
          examples: next ? next.examples.slice(word.sense.examples.length) : [],
          links,
        },
      ]
    })

  const preview = (items: SenseEnrichment[]) => {
    const list = toPreviews(items)
    setPreviews(list)
    setAccepted(new Set(list.map((p) => p.senseId)))
    report(list.length ? m.preview(list.length) : m.nothing)
  }

  async function generateWithApi() {
    setBusy(true)
    report(b.working)
    try {
      const { items } = await api.aiEnrich(request)
      preview(items)
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parse()
    if (!result.ok) return report(b.parseFailed, result.issues)
    setReply('')
    preview(result.items)
  }

  async function parseAndSave() {
    const result = parse()
    if (!result.ok) return report(b.parseFailed, result.issues)
    const list = toPreviews(result.items)
    if (!list.length) return report(m.nothing)
    setReply('')
    await savePreviews(list)
  }

  /** 一鍵：組 Prompt、複製、打開貼回的欄位 */
  async function copyPrompt(text = prompt): Promise<boolean> {
    if (!text) return false
    setPrompt(text)
    const ok = await copyText(text)
    report(ok ? b.copied : b.noClipboard)
    return ok
  }

  async function savePreviews(list: Preview[]) {
    if (!list.length) return
    setBusy(true)
    try {
      const senses = list.flatMap((p) => (p.next ? [p.next] : []))
      const draft = enrichRelationsDraft(graph, list.flatMap((p) => p.links))
      const { file, resolutions } = enrichmentFile(senses)
      // 關係用的新詞（未註冊）、它們的意思與新關係一起寫入；新的詞義不用覆蓋設定
      await api.importContent({ ...file, lexemes: draft.lexemes, senses: [...file.senses, ...draft.senses], relations: draft.relations }, { resolutions })
      setPreviews([])
      setPrompt(undefined)
      report((overwrite ? m.doneRewrite : m.done)(list.length))
      // 接著選下一批；還鎖著、這次沒寫入的留著再補一次
      const saved = new Set(list.map((p) => p.senseId))
      const locked = lockedSenseIds(graph, selected, systemLang)
      const skip = new Set([...handled, ...saved, ...selected.filter((id) => !locked.has(id))])
      setHandled(skip)
      if (overwrite) {
        const all = new Set([...rewritten, ...saved])
        setRewritten(all)
        saveRewritten(all)
      }
      nextBatch(skip)
      await onChange()
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const save = () => savePreviews(previews.filter((p) => accepted.has(p.senseId)))

  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const tooMany = selected.length > ENRICH_BATCH_LIMIT
  const trigger = (
    <button type="button" className="add-word-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)} title={[...byLang].filter(([, l]) => l.length).map(([lang, l]) => m.missing(languageName(lang), l.length)).join('\n')}>
      <Icon name="sparkle" size={16} />
      {m.trigger}
      {total > 0 && <span className="trigger-count">{total}</span>}
    </button>
  )
  const before = (text?: string, what = '') =>
    text ? (
      <span className="enrich-before muted small">
        {m.before}
        {what} {text}
      </span>
    ) : null
  const ready = selected.length > 0 && !tooMany

  return (
    <>
      {(graph.content.lexemes.length > 0 || open) && (actionsSlot ? createPortal(trigger, actionsSlot) : trigger)}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={m.title}
        subtitle={
          overwrite
            ? m.rewriteSubtitle(languageName(learnLang), candidates.length, candidates.filter((w) => rewritten.has(w.sense.id)).length)
            : m.missing(languageName(learnLang), candidates.length) + (lockedCount ? m.lockedPart(lockedCount) : '')
        }
        className="enrich"
      >
        <div className="enrich-body">
          <LangPicker
            label={m.whichLang}
            value={learnLang}
            onChange={switchLang}
          />
          <label className="mastered-toggle">
            <input type="checkbox" checked={overwrite} disabled={busy} onChange={(e) => switchMode(e.target.checked)} />
            {m.overwrite}
          </label>
          {overwrite && <p className="muted small">{m.overwriteHint}</p>}
          {!overwrite && otherLangs.length > 0 && (
            <p className="muted small">
              {m.otherLangs}
              {otherLangs.map(([lang, list], i) => (
                <Fragment key={lang}>
                {i > 0 && m.sep}
                <button type="button" className="link small" onClick={() => switchLang(lang)}>
                  {languageName(lang)} {list.length}
                </button>
                </Fragment>
              ))}
            </p>
          )}
          {!overwrite && !candidates.length && <p className="muted">{m.allDone(languageName(learnLang))}</p>}
          <div className="field" hidden={!candidates.length}>
            <span className="field-label">
              {(overwrite ? m.rewriteTitle : m.pickTitle)(selected.length, ENRICH_BATCH_LIMIT)}
              {selected.length > 0 ? (
                <button className="link small" onClick={() => setSelected([])}>
                  {m.clear}
                </button>
              ) : (
                <button className="link small" onClick={firstBatch}>
                  {m.first(Math.min(ENRICH_BATCH_LIMIT, candidates.length))}
                </button>
              )}
            </span>
            {overwrite && (
              <input
                type="search"
                value={search}
                placeholder={m.search}
                aria-label={m.search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setShown(PAGE)
                }}
              />
            )}
            <div className="sense-pick-list" role="group" aria-label={m.pickLabel}>
              {listed.slice(0, shown).map((w) => (
                <label key={w.sense.id} className={selected.includes(w.sense.id) ? 'pick chosen' : 'pick'}>
                  <input type="checkbox" checked={selected.includes(w.sense.id)} onChange={() => toggle(w.sense.id)} />
                  <span lang={learnLang}>{senseTitle(graph, w)}</span>
                  <span className="muted small">
                    {[overwrite && rewritten.has(w.sense.id) && m.rewritten, missingDefinition(w, systemLang) && m.noDefinition, ...missingMeta(w).map((f) => m.noMeta[f]), !noteIn(w, systemLang) && m.noUsage, !w.sense.examples.length && m.noExamples, missingRelations(graph, w) && m.noRelations]
                      .filter(Boolean)
                      .join(m.sep)}
                  </span>
                </label>
              ))}
              {listed.length > shown && (
                <button type="button" className="link small" onClick={() => setShown(shown + PAGE)}>
                  {m.more(listed.length - shown)}
                </button>
              )}
            </div>
          </div>
          <label className="field">
            <span className="field-label">{b.notes}</span>
            <input value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
          </label>

          <div className="ai-actions">
            <button className="primary llm-direct" disabled={!ready || busy || !ai?.available} onClick={() => void generateWithApi()} title={ai?.model}>
              <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
              {busy ? b.busy : overwrite ? m.rewriteApi : m.useApi}
            </button>
            {/* 都沒勾時自動選前面幾個；貼回時要對得上，所以勾選也跟著更新 */}
            <button disabled={tooMany || !candidates.length} onClick={() => {
              const senseIds = selected.length ? selected : candidates.slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id)
              setSelected(senseIds)
              void copyPrompt(buildEnrichPrompt(graph, { ...request, senseIds }, uiLang))
            }}>
              <Icon name="copy" size={15} /> {b.copyPrompt}
            </button>
            {tooMany && <p className="muted small">{m.tooMany(ENRICH_BATCH_LIMIT)}</p>}
            {ai && !ai.available && <p className="muted small llm-direct">{b.noApi}</p>}
          </div>

          {prompt && (
            <div className="bridge">
              <div className="field">
                <span className="field-label">
                  {b.step1}
                  <button className="link small" onClick={() => void copyPrompt()}>
                    {b.copyAgain}
                  </button>
                  <OpenLlmButtons onCopy={() => copyPrompt()} />
                </span>
                <textarea readOnly rows={6} value={prompt} aria-label={m.promptLabel} onFocus={(e) => e.currentTarget.select()} />
              </div>
              <div className="field">
                <span className="field-label">{b.step2}</span>
                <textarea rows={6} value={reply} aria-label={b.reply} placeholder={'```json\n{"senses": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
              </div>
              <div className="bridge-actions">
                <button type="button" className="ghost-button" disabled={busy || !reply.trim()} onClick={parseReply}>
                  {b.parse}
                </button>
                {!overwrite && (
                  <button type="button" className="primary" disabled={busy || !reply.trim()} onClick={() => void parseAndSave()}>
                    {b.parseAndSave}
                  </button>
                )}
              </div>
            </div>
          )}

          {message && <p className="muted small" role="status">{message}</p>}
          <IssueList issues={issues} />

          {previews.length > 0 && (
            <div className="enrich-preview">
              <ul>
                {previews.map((p) => {
                  const word = graph.word(p.senseId)!
                  return (
                    <li key={p.senseId} className={accepted.has(p.senseId) ? 'enrich-item' : 'enrich-item skipped'}>
                      <label className="enrich-item-head">
                        <input
                          type="checkbox"
                          checked={accepted.has(p.senseId)}
                          onChange={() =>
                            setAccepted((s) => {
                              const n = new Set(s)
                              if (n.has(p.senseId)) n.delete(p.senseId)
                              else n.add(p.senseId)
                              return n
                            })
                          }
                        />
                        <strong lang={learnLang}>{senseTitle(graph, word)}</strong>
                      </label>
                      {p.definition && (
                        <p className="sense-note">
                          <span className="sense-note-label">{m.definition}</span>
                          <span className="enrich-after">{p.definition}</span>
                          {before(p.before?.definition)}
                        </p>
                      )}
                      {p.ownDefinition && (
                        <p className="sense-note">
                          <span className="sense-note-label">{m.ownDefinition(languageName(learnLang))}</span>
                          <span className="enrich-after" lang={learnLang}>{p.ownDefinition}</span>
                          {before(p.before?.ownDefinition)}
                        </p>
                      )}
                      {Object.keys(p.meta).length > 0 && (
                        <p className="sense-note">
                          <span className="sense-note-label">{m.meta}</span>
                          <span className="enrich-after">{metaText(p.meta)}</span>
                          {before(p.before?.meta)}
                        </p>
                      )}
                      {p.note && (
                        <p className="sense-note">
                          <span className="sense-note-label">{m.usage}</span>
                          <span className="enrich-after">{p.note}</span>
                          {before(p.before?.note)}
                        </p>
                      )}
                      {p.examples.length > 0 && (
                        <ul className="examples">
                          {p.examples.map((e) => (
                            <li key={e.text}>
                              <span lang={learnLang}>{e.text}</span>
                              {e.translations?.[systemLang] && <span className="muted small">{e.translations[systemLang]}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {p.examples.length > 0 && before(p.before?.examples?.join(' / '), m.examples)}
                      {p.links.length > 0 && (
                        <p className="enrich-links">
                          <span className="sense-note-label">{m.related}</span>
                          {p.links.map((l) => (
                            <span
                              key={`${l.kind}:${l.lang}:${l.form}`}
                              className={`chip relation-${l.kind}${l.existing ? '' : l.ambiguous ? ' unsure' : ' unregistered'}`}
                              title={l.ambiguous ? m.ambiguous : undefined}
                            >
                              <span className="muted small">{rel[l.kind]}</span> <span lang={l.lang}>{l.form}</span>
                              {!l.existing && !l.ambiguous && <span className="chip-pending">{m.newWord}</span>}
                              {l.ambiguous && <span className="chip-pending">{unsureLabel}</span>}
                            </span>
                          ))}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
              <div className="form-actions">
                <button type="button" className="ghost-button" onClick={() => setPreviews([])}>
                  {m.discard}
                </button>
                <button className="primary" disabled={busy || !accepted.size} onClick={() => void save()}>
                  {m.save(accepted.size)}
                </button>
              </div>
            </div>
          )}
          {!mono && !overwrite && <p className="muted small">{m.footer(languageName(systemLang))}</p>}
        </div>
      </Modal>
    </>
  )
}
