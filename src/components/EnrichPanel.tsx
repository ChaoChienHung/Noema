import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ENRICH_BATCH_LIMIT,
  buildEnrichPrompt,
  enrichedSense,
  enrichmentFile,
  needsEnrichment,
  parseEnrichReply,
  type SenseEnrichment,
} from '../../shared/enrichBridge.ts'
import type { ValidationIssue } from '../../shared/exchange.ts'
import { noteIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Sense } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { senseTitle } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { LangPicker } from './LangPicker.tsx'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { Modal } from './Modal.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'

interface Props {
  graph: ContentGraph
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  actionsSlot?: HTMLElement | null
}

/** 一筆預覽：補充後的詞義與這次新增的東西 */
interface Preview {
  next: Sense
  note?: string
  examples: Sense['examples']
}

/**
 * 補充用法與例句（卡庫頁首右上角的按鈕＋彈出視窗）：替已有定義、但缺用法說明或例句的詞義，請 LLM（API 或 Prompt Bridge）補上。
 * 結果先預覽、可逐個取消，確認後一次送 /api/import 覆蓋那些詞義（已有的內容保留）。
 */
export function EnrichPanel({ graph, settings, updateSettings, onChange, actionsSlot }: Props) {
  const { systemLang } = settings
  // 一次補一個語言（預設上次選的）
  const learnLang = settings.lastLang
  const mono = learnLang === systemLang
  const candidates = useMemo(
    () =>
      graph.content.lexemes
        .filter((l) => l.lang === learnLang)
        .flatMap((lexeme) => graph.sensesOf(lexeme.id).map((sense) => ({ lexeme, sense })))
        .filter((w) => needsEnrichment(w, systemLang)),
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

  const preview = (items: SenseEnrichment[]) => {
    const list = items.flatMap((item) => {
      const word = graph.word(item.senseId)
      const next = word && enrichedSense(word, item, systemLang)
      if (!word || !next) return []
      const before = noteIn(word, systemLang)
      return [{ next, note: before ? undefined : noteIn({ ...word, sense: next }, systemLang), examples: next.examples.slice(word.sense.examples.length) }]
    })
    setPreviews(list)
    setAccepted(new Set(list.map((p) => p.next.id)))
    report(list.length ? `${list.length} 個意思有新的用法或例句，確認後寫入` : '回答裡沒有新的內容')
  }

  async function generateWithApi() {
    setBusy(true)
    report('正在請 LLM 補充…')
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
    if (!result.ok) return report('解析失敗，修正後再試一次（可以直接改下面的文字）', result.issues)
    setReply('')
    preview(result.items)
  }

  async function copyPrompt(): Promise<boolean> {
    if (!prompt) return false
    try {
      await navigator.clipboard.writeText(prompt)
      report('已複製 Prompt，貼到任何 LLM，再把回答貼到下面')
      return true
    } catch {
      report('無法存取剪貼簿，請手動選取上面的文字複製')
      return false
    }
  }

  async function save() {
    const senses = previews.filter((p) => accepted.has(p.next.id)).map((p) => p.next)
    if (!senses.length) return
    setBusy(true)
    try {
      const { file, resolutions } = enrichmentFile(senses)
      await api.importContent(file, { resolutions })
      setPreviews([])
      setPrompt(undefined)
      report(`已補上 ${senses.length} 個意思`)
      await onChange()
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const tooMany = selected.length > ENRICH_BATCH_LIMIT
  const trigger = (
    <button type="button" className="add-word-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)} title={`${languageName(learnLang)}有 ${candidates.length} 個意思還缺用法說明或例句`}>
      <Icon name="sparkle" size={16} />
      補充用法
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
        title="補充用法與例句"
        subtitle={`${languageName(learnLang)}有 ${candidates.length} 個意思還缺用法說明或例句`}
        className="enrich"
      >
        <div className="enrich-body">
          <LangPicker
            label="補哪個語言的卡"
            value={learnLang}
            onChange={(lastLang) => {
              setSelected([])
              updateSettings({ lastLang })
            }}
          />
          {!candidates.length && <p className="muted">{languageName(learnLang)}的卡都有用法說明與例句了。</p>}
          <div className="field" hidden={!candidates.length}>
            <span className="field-label">
              要補的意思（已選 {selected.length}，一次最多 {ENRICH_BATCH_LIMIT} 個）
              {selected.length > 0 ? (
                <button className="link small" onClick={() => setSelected([])}>
                  清除
                </button>
              ) : (
                <button className="link small" onClick={firstBatch}>
                  選前 {Math.min(ENRICH_BATCH_LIMIT, candidates.length)} 個
                </button>
              )}
            </span>
            <div className="sense-pick-list" role="group" aria-label="要補的意思">
              {candidates.map((w) => (
                <label key={w.sense.id} className={selected.includes(w.sense.id) ? 'pick chosen' : 'pick'}>
                  <input type="checkbox" checked={selected.includes(w.sense.id)} onChange={() => toggle(w.sense.id)} />
                  <span lang={learnLang}>{senseTitle(graph, w)}</span>
                  <span className="muted small">{[!noteIn(w, systemLang) && '缺用法', !w.sense.examples.length && '缺例句'].filter(Boolean).join('、')}</span>
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="field-label">其他要求（選填）</span>
            <input value={notes} placeholder="例：例句偏口語、用法說明提一下印尼與馬來西亞的差別" onChange={(e) => setNotes(e.target.value)} />
          </label>

          <div className="ai-actions">
            <button className="primary" disabled={!ready || busy || !ai?.available} onClick={() => void generateWithApi()} title={ai?.model}>
              <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
              {busy ? '處理中…' : '用 LLM API 補充'}
            </button>
            <button disabled={!ready} onClick={() => setPrompt(buildEnrichPrompt(graph, request))}>
              產生 Prompt
            </button>
            {tooMany && <p className="muted small">一次最多 {ENRICH_BATCH_LIMIT} 個，太多時 LLM 容易漏寫。</p>}
            {ai && !ai.available && <p className="muted small">LLM API 未設定，用「產生 Prompt」貼到任何 LLM。</p>}
          </div>

          {prompt && (
            <div className="bridge">
              <div className="field">
                <span className="field-label">
                  1. 複製 Prompt，貼到任何 LLM
                  <button className="link small" onClick={() => void copyPrompt()}>
                    複製
                  </button>
                  <OpenLlmButtons onCopy={copyPrompt} />
                </span>
                <textarea readOnly rows={6} value={prompt} aria-label="補充用的 Prompt" onFocus={(e) => e.currentTarget.select()} />
              </div>
              <div className="field">
                <span className="field-label">2. 把 LLM 的回答整段貼回來</span>
                <textarea rows={6} value={reply} aria-label="LLM 的回答" placeholder={'```json\n{"senses": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
              </div>
              <button className="primary" disabled={!reply.trim()} onClick={parseReply}>
                解析回答
              </button>
            </div>
          )}

          {message && <p className="muted small" role="status">{message}</p>}
          <IssueList issues={issues} />

          {previews.length > 0 && (
            <div className="enrich-preview">
              <ul>
                {previews.map((p) => {
                  const word = graph.word(p.next.id)!
                  return (
                    <li key={p.next.id} className={accepted.has(p.next.id) ? 'enrich-item' : 'enrich-item skipped'}>
                      <label className="enrich-item-head">
                        <input
                          type="checkbox"
                          checked={accepted.has(p.next.id)}
                          onChange={() =>
                            setAccepted((s) => {
                              const n = new Set(s)
                              if (n.has(p.next.id)) n.delete(p.next.id)
                              else n.add(p.next.id)
                              return n
                            })
                          }
                        />
                        <strong lang={learnLang}>{senseTitle(graph, word)}</strong>
                      </label>
                      {p.note && (
                        <p className="sense-note">
                          <span className="sense-note-label">用法</span>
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
                    </li>
                  )
                })}
              </ul>
              <div className="form-actions">
                <button type="button" className="ghost-button" onClick={() => setPreviews([])}>
                  放棄
                </button>
                <button className="primary" disabled={busy || !accepted.size} onClick={() => void save()}>
                  寫入 {accepted.size} 個意思
                </button>
              </div>
            </div>
          )}
          {!mono && <p className="muted small">只補缺的：已有的用法說明不會被覆蓋，新例句接在原本的後面；例句附{languageName(systemLang)}翻譯。</p>}
        </div>
      </Modal>
    </>
  )
}
