import { isPlaceholderId } from '../../shared/placeholders.ts'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ENRICH_BATCH_LIMIT,
  buildEnrichPrompt,
  enrichedSense,
  enrichmentFile,
  missingRelations,
  needsEnrichment,
  parseEnrichReply,
  type SenseEnrichment,
} from '../../shared/enrichBridge.ts'
import type { ValidationIssue } from '../../shared/exchange.ts'
import { noteIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Sense } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { enrichLinks, enrichRelationsDraft, type EnrichLink } from '../enrichDraft.ts'
import { RELATION_LABELS, senseTitle } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { LangPicker } from './LangPicker.tsx'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { Modal } from './Modal.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { BRIDGE } from '../bridgeMessages.ts'
import { copyText } from '../clipboard.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    preview: (n: number) => `${n} 個意思有新的用法、例句或相關的詞，確認後寫入`,
    nothing: '回答裡沒有新的內容',
    done: (n: number) => `已補上 ${n} 個意思`,
    missing: (lang: string, n: number) => `${lang}有 ${n} 個意思還缺補充說明、例句或相關的詞`,
    trigger: '補充用法',
    title: '補充用法、例句與相關的詞',
    whichLang: '補哪個語言的卡',
    allDone: (lang: string) => `${lang}的卡都有補充說明、例句與相關的詞了。`,
    pickTitle: (n: number, max: number) => `要補的意思（已選 ${n}，一次最多 ${max} 個）`,
    clear: '清除',
    first: (n: number) => `選前 ${n} 個`,
    pickLabel: '要補的意思',
    noUsage: '缺用法',
    noExamples: '缺例句',
    noRelations: '缺關係',
    sep: '、',
    newWord: '未新增',
    ambiguous: '有好幾個意思，沒有接，請自己連',
    related: '相關的詞',
    notesHint: '例：例句偏口語、補充說明提一下印尼與馬來西亞的差別',
    useApi: '用 LLM API 補充',
    tooMany: (max: number) => `一次最多 ${max} 個，太多時 LLM 容易漏寫。`,
    promptLabel: '補充用的 Prompt',
    usage: '用法',
    discard: '放棄',
    save: (n: number) => `寫入 ${n} 個意思`,
    footer: (system: string) => `只補缺的：已有的補充說明不會被覆蓋，新例句接在原本的後面；例句附${system}翻譯。卡庫裡沒有的相關詞是未註冊的詞，不放卡庫。`,
  },
  en: {
    preview: (n: number) => `${n} meaning${n === 1 ? ' has' : 's have'} new usage notes, examples or related words. Nothing is saved until you confirm.`,
    nothing: 'Nothing new in the reply',
    done: (n: number) => `Filled in ${n} meaning${n === 1 ? '' : 's'}`,
    missing: (lang: string, n: number) => `${n} ${lang} meaning${n === 1 ? ' is' : 's are'} missing a usage note, examples or related words`,
    trigger: 'Add usage',
    title: 'Add usage notes, examples and related words',
    whichLang: 'Which language',
    allDone: (lang: string) => `Every ${lang} card has a usage note, examples and related words.`,
    pickTitle: (n: number, max: number) => `Meanings to fill in (${n} selected, up to ${max} at a time)`,
    clear: 'Clear',
    first: (n: number) => `Select first ${n}`,
    pickLabel: 'Meanings to fill in',
    noUsage: 'no usage',
    noExamples: 'no examples',
    noRelations: 'no related words',
    sep: ', ',
    newWord: 'not added',
    ambiguous: 'has several meanings; not linked, link it yourself',
    related: 'Related words',
    notesHint: 'e.g. casual examples; note differences between Indonesia and Malaysia',
    useApi: 'Fill in with LLM API',
    tooMany: (max: number) => `Up to ${max} at a time; with more, the LLM tends to skip some.`,
    promptLabel: 'Usage prompt',
    usage: 'Usage',
    discard: 'Discard',
    save: (n: number) => `Save ${n} meaning${n === 1 ? '' : 's'}`,
    footer: (system: string) => `Only fills gaps: existing usage notes are kept and new examples go after the old ones, with ${system} translations. Related words not in the library are added as unregistered words.`,
  },
})

interface Props {
  graph: ContentGraph
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  actionsSlot?: HTMLElement | null
}

/** 一筆預覽：補充後的詞義（沒有新的用法、例句時沒有）、這次新增的東西與要加的關係 */
interface Preview {
  senseId: string
  next?: Sense
  note?: string
  examples: Sense['examples']
  links: EnrichLink[]
}

/**
 * 補充用法與例句（卡庫頁首右上角的按鈕＋彈出視窗）：替已有定義、但缺用法說明或例句的詞義，請 LLM（API 或 Prompt Bridge）補上。
 * 結果先預覽、可逐個取消，確認後一次送 /api/import 覆蓋那些詞義（已有的內容保留）。
 */
export function EnrichPanel({ graph, settings, updateSettings, onChange, actionsSlot }: Props) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const rel = useMessages(RELATION_LABELS)
  const uiLang = useUiLang()
  const { systemLang } = settings
  // 一次補一個語言（預設上次選的）
  const learnLang = settings.lastLang
  const mono = learnLang === systemLang
  const candidates = useMemo(
    () =>
      graph.content.lexemes
        .filter((l) => l.lang === learnLang && !isPlaceholderId(l.id))
        .flatMap((lexeme) => graph.sensesOf(lexeme.id).map((sense) => ({ lexeme, sense })))
        .filter((w) => needsEnrichment(w, systemLang, graph)),
    [graph, learnLang, systemLang],
  )
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>(() => candidates.slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))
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

  // 補完或換語言後，不再缺的就不算選了
  const selected = picked.filter((id) => candidates.some((w) => w.sense.id === id))
  const setSelected = setPicked
  const firstBatch = () => setPicked(candidates.slice(0, ENRICH_BATCH_LIMIT).map((w) => w.sense.id))

  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const request = { senseIds: selected, learnLang, systemLang, notes }

  const toPreviews = (items: SenseEnrichment[]): Preview[] =>
    items.flatMap((item) => {
      const word = graph.word(item.senseId)
      if (!word) return []
      const next = enrichedSense(word, item, systemLang)
      const links = enrichLinks(graph, item, systemLang)
      if (!next && !links.length) return []
      const before = noteIn(word, systemLang)
      return [
        {
          senseId: item.senseId,
          next,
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
    const result = parseEnrichReply(reply, new Set(selected))
    if (!result.ok) return report(b.parseFailed, result.issues)
    setReply('')
    preview(result.items)
  }

  async function parseAndSave() {
    const result = parseEnrichReply(reply, new Set(selected))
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
      report(m.done(list.length))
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
    <button type="button" className="add-word-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)} title={m.missing(languageName(learnLang), candidates.length)}>
      <Icon name="sparkle" size={16} />
      {m.trigger}
      <span className="trigger-count">{candidates.length}</span>
    </button>
  )
  const ready = selected.length > 0 && !tooMany

  return (
    <>
      {(candidates.length > 0 || open) && (actionsSlot ? createPortal(trigger, actionsSlot) : trigger)}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={m.title}
        subtitle={m.missing(languageName(learnLang), candidates.length)}
        className="enrich"
      >
        <div className="enrich-body">
          <LangPicker
            label={m.whichLang}
            value={learnLang}
            onChange={(lastLang) => {
              setSelected([])
              updateSettings({ lastLang })
            }}
          />
          {!candidates.length && <p className="muted">{m.allDone(languageName(learnLang))}</p>}
          <div className="field" hidden={!candidates.length}>
            <span className="field-label">
              {m.pickTitle(selected.length, ENRICH_BATCH_LIMIT)}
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
            <div className="sense-pick-list" role="group" aria-label={m.pickLabel}>
              {candidates.map((w) => (
                <label key={w.sense.id} className={selected.includes(w.sense.id) ? 'pick chosen' : 'pick'}>
                  <input type="checkbox" checked={selected.includes(w.sense.id)} onChange={() => toggle(w.sense.id)} />
                  <span lang={learnLang}>{senseTitle(graph, w)}</span>
                  <span className="muted small">
                    {[!noteIn(w, systemLang) && m.noUsage, !w.sense.examples.length && m.noExamples, missingRelations(graph, w) && m.noRelations]
                      .filter(Boolean)
                      .join(m.sep)}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="field-label">{b.notes}</span>
            <input value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
          </label>

          <div className="ai-actions">
            <button className="primary" disabled={!ready || busy || !ai?.available} onClick={() => void generateWithApi()} title={ai?.model}>
              <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
              {busy ? b.busy : m.useApi}
            </button>
            <button disabled={!ready} onClick={() => void copyPrompt(buildEnrichPrompt(graph, request, uiLang))}>
              <Icon name="copy" size={15} /> {b.copyPrompt}
            </button>
            {tooMany && <p className="muted small">{m.tooMany(ENRICH_BATCH_LIMIT)}</p>}
            {ai && !ai.available && <p className="muted small">{b.noApi}</p>}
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
                <button type="button" className="primary" disabled={busy || !reply.trim()} onClick={() => void parseAndSave()}>
                  {b.parseAndSave}
                </button>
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
                      {p.note && (
                        <p className="sense-note">
                          <span className="sense-note-label">{m.usage}</span>
                          {p.note}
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
                      {p.links.length > 0 && (
                        <p className="enrich-links">
                          <span className="sense-note-label">{m.related}</span>
                          {p.links.map((l) => (
                            <span
                              key={`${l.kind}:${l.lang}:${l.form}`}
                              className={`chip relation-${l.kind}${l.existing ? '' : ' unregistered'}`}
                              title={l.ambiguous ? m.ambiguous : undefined}
                            >
                              <span className="muted small">{rel[l.kind]}</span> <span lang={l.lang}>{l.form}</span>
                              {!l.existing && !l.ambiguous && <span className="chip-pending">{m.newWord}</span>}
                              {l.ambiguous && <span className="chip-pending">?</span>}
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
          {!mono && <p className="muted small">{m.footer(languageName(systemLang))}</p>}
        </div>
      </Modal>
    </>
  )
}
