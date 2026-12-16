import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CARD_BATCH_LIMIT, CARD_TOPIC_LIMIT, buildCardPrompt, matchForm, parseCardReply, type AiCard } from '../../shared/cardBridge.ts'
import type { ValidationIssue } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { LANGUAGES, languageName } from '../../shared/languages.ts'
import { api, ApiError } from '../api.ts'
import { batchIndexOf, buildBatchDraft, defaultChoice, planBatch, type BatchItem, type BatchLink, type LinkChoice } from '../cardBatch.ts'
import { RELATION_LABELS, senseGloss, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { toExchangeFile } from '../wordDraft.ts'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { LangPicker } from './LangPicker.tsx'
import { Modal } from './Modal.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { Select } from './Select.tsx'

interface Props {
  graph: ContentGraph
  settings: Settings
  onCardLang: (lang: string) => void
  onChange: () => Promise<void>
  actionsSlot?: HTMLElement | null
}

const encode = (c: LinkChoice) =>
  c.kind === 'existing' ? `existing:${c.senseId}` : c.kind === 'batch' ? `batch:${c.index}` : c.kind
const decode = (value: string): LinkChoice => {
  if (value.startsWith('existing:')) return { kind: 'existing', senseId: value.slice('existing:'.length) }
  if (value.startsWith('batch:')) return { kind: 'batch', index: Number(value.slice('batch:'.length)) }
  return { kind: value as 'new' | 'pick' | 'skip' }
}

/**
 * AI 批次新增卡片（卡庫右上角）：給主題或詞清單，請 LLM（API 或 Prompt Bridge）一次產生一批卡。
 * 回來後在本機比對卡庫，預覽裡逐張、逐條關係決定，確認後一次送 /api/import。
 */
export function AiCardBatch({ graph, settings, onCardLang, onChange, actionsSlot }: Props) {
  const { systemLang } = settings
  const cardLang = settings.lastLang
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState('')
  const [count, setCount] = useState(10)
  const [notes, setNotes] = useState('')
  const [ai, setAi] = useState<{ available: boolean; model?: string }>()
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [items, setItems] = useState<BatchItem[]>([])
  const [startNow, setStartNow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])

  useEffect(() => {
    if (open && !ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [open, ai])

  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const request = { cardLang, systemLang, topic, count, notes }
  const ready = topic.trim().length > 0 && count >= 1 && count <= CARD_BATCH_LIMIT

  const preview = (cards: AiCard[]) => {
    setItems(planBatch(graph, cards, cardLang))
    report(`${cards.length} 張卡，確認後寫入；不要的卡或關係可以取消`)
  }

  async function generateWithApi() {
    setBusy(true)
    report('正在請 LLM 產生…')
    try {
      const { cards } = await api.aiCards(request)
      preview(cards)
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  function parseReply() {
    const result = parseCardReply(reply, { cardLang })
    if (!result.ok) return report('解析失敗，修正後再試一次（可以直接改下面的文字）', result.issues)
    setReply('')
    preview(result.cards)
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

  const updateItem = (i: number, patch: Partial<BatchItem>) => setItems((list) => list.map((item, j) => (j === i ? { ...item, ...patch } : item)))
  const updateLink = (i: number, li: number, patch: Partial<BatchLink>) =>
    setItems((list) =>
      list.map((item, j) => {
        if (j !== i) return item
        return { ...item, links: item.links.map((l, k) => (k === li ? { ...l, ...patch } : l)) }
      }),
    )
  // 換翻譯的語言：重新比對卡庫，連法回到預設
  const changeLang = (i: number, li: number, lang: string) => {
    const link = items[i].links[li]
    const cards = items.map((item) => item.card)
    updateLink(i, li, { lang, choice: defaultChoice(matchForm(graph, lang, link.form), batchIndexOf(cards, lang, cardLang, link.form, i)) })
  }

  const accepted = items.filter((item) => item.accepted).length

  async function save() {
    if (!accepted) return
    setBusy(true)
    try {
      const { draft, senseIds, placeholders, skipped } = buildBatchDraft(graph, items, cardLang, systemLang)
      await api.importContent(toExchangeFile(draft))
      if (startNow) for (const id of senseIds) if (id) await api.setLocked({ itemType: 'sense', itemId: id }, false)
      setItems([])
      setPrompt(undefined)
      report(
        `已新增 ${accepted} 張卡` +
          (startNow ? '，今天開始複習' : '，先放在已鎖定') +
          (placeholders ? `；另外建了 ${placeholders} 張關係另一端的卡（已鎖定，補上定義後才會複習）` : '') +
          (skipped ? `；${skipped} 條關係沒有連（另一端沒收下或還沒選）` : ''),
      )
      await onChange()
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const langOptions = LANGUAGES.filter((l) => l.code !== cardLang).map((l) => ({ value: l.code, label: languageName(l.code) }))

  const choiceOptions = (i: number, link: BatchLink) => {
    const match = matchForm(graph, link.lang, link.form)
    const batch = batchIndexOf(
      items.map((item) => item.card),
      link.lang,
      cardLang,
      link.form,
      i,
    )
    return [
      ...(link.choice.kind === 'pick' ? [{ value: 'pick', label: `卡庫有 ${match.exact.length} 個意思，選一個…` }] : []),
      ...(batch >= 0 ? [{ value: `batch:${batch}`, label: `這批的「${items[batch].card.form}」${items[batch].accepted ? '' : '（沒收下）'}` }] : []),
      ...match.exact.map((w) => {
        const gloss = senseGloss(graph, w, settings)
        return { value: `existing:${w.sense.id}`, label: `已有：${senseTitle(graph, w)}${gloss ? ` — ${gloss}` : ''}` }
      }),
      { value: 'new', label: '新增一張（已鎖定）' },
      { value: 'skip', label: '不連' },
    ]
  }

  const trigger = (
    <button type="button" className="add-word-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="sparkle" size={16} />
      AI 批次新增
    </button>
  )

  return (
    <>
      {actionsSlot ? createPortal(trigger, actionsSlot) : trigger}
      <Modal open={open} onClose={() => setOpen(false)} title="AI 批次新增卡片" subtitle="給主題或詞清單，一次產生一批；先預覽，確認後才寫入" className="ai-batch">
        <div className="ai-batch-body">
          <div className="ai-batch-row">
            <LangPicker
              label="卡片語言"
              value={cardLang}
              onChange={(lang) => {
                setItems([])
                setPrompt(undefined)
                onCardLang(lang)
              }}
            />
            <label className="field ai-batch-count">
              <span className="field-label">幾張（最多 {CARD_BATCH_LIMIT}）</span>
              <input type="number" min={1} max={CARD_BATCH_LIMIT} value={count} onChange={(e) => setCount(Number(e.target.value))} />
            </label>
          </div>
          <label className="field">
            <span className="field-label">主題、素材或詞清單（一行一個詞）</span>
            <textarea
              className="prose-input"
              rows={4}
              maxLength={CARD_TOPIC_LIMIT}
              value={topic}
              placeholder={'例：在市場買菜\n或貼上一段文章、一串詞'}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">其他要求（選填）</span>
            <input value={notes} placeholder="例：偏口語、每張都附反義詞" onChange={(e) => setNotes(e.target.value)} />
          </label>

          <div className="ai-actions">
            <button className="primary" disabled={!ready || busy || !ai?.available} onClick={() => void generateWithApi()} title={ai?.model}>
              <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
              {busy ? '處理中…' : '用 LLM API 產生'}
            </button>
            <button disabled={!ready} onClick={() => setPrompt(buildCardPrompt(request))}>
              產生 Prompt
            </button>
            {ai && !ai.available && <p className="muted small">LLM API 未設定，用「產生 Prompt」貼到任何 LLM。</p>}
            <p className="muted small">不會把你的卡庫送給 LLM；回來後在這台電腦上比對已有的卡。</p>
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
                <textarea readOnly rows={6} value={prompt} aria-label="批次新增卡片的 Prompt" onFocus={(e) => e.currentTarget.select()} />
              </div>
              <div className="field">
                <span className="field-label">2. 把 LLM 的回答整段貼回來</span>
                <textarea rows={6} value={reply} aria-label="LLM 的回答" placeholder={'```json\n{"cards": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
              </div>
              <button className="primary" disabled={!reply.trim()} onClick={parseReply}>
                解析回答
              </button>
            </div>
          )}

          {message && (
            <p className="muted small" role="status">
              {message}
            </p>
          )}
          <IssueList issues={issues} />

          {items.length > 0 && (
            <div className="ai-batch-preview">
              <ul>
                {items.map((item, i) => {
                  const c = item.card
                  const match = matchForm(graph, cardLang, c.form)
                  return (
                    <li key={i} className={item.accepted ? 'batch-card' : 'batch-card skipped'}>
                      <label className="batch-card-head">
                        <input type="checkbox" className="checkbox" checked={item.accepted} onChange={() => updateItem(i, { accepted: !item.accepted })} />
                        <strong lang={cardLang}>{c.form}</strong>
                        {c.pronunciation && <span className="muted small">{c.pronunciation}</span>}
                        <span>{c.definition}</span>
                      </label>
                      {match.exact.length > 0 && (
                        <p className="muted small batch-card-note">
                          卡庫已經有「{match.exact[0].lexeme.form}」（{match.exact.length} 個意思），這張會成為第 {match.exact.length + 1} 個意思。
                        </p>
                      )}
                      {!match.exact.length && match.similar.length > 0 && (
                        <p className="muted small batch-card-note">寫法相近的已有詞：{match.similar.map((l) => l.form).join('、')}</p>
                      )}
                      {c.note && (
                        <p className="sense-note">
                          <span className="sense-note-label">用法</span>
                          {c.note}
                        </p>
                      )}
                      {c.examples.length > 0 && (
                        <ul className="examples">
                          {c.examples.map((e) => (
                            <li key={e.text}>
                              <span lang={cardLang}>{e.text}</span>
                              {e.translation && <span className="muted small">{e.translation}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {item.links.length > 0 && (
                        <ul className="batch-links">
                          {item.links.map((link, li) => (
                            <li key={`${link.kind}:${link.form}:${li}`} className={link.choice.kind === 'pick' ? 'batch-link needs-pick' : 'batch-link'}>
                              <span className="batch-link-kind">{RELATION_LABELS[link.kind]}</span>
                              <span className="batch-link-form" lang={link.lang}>
                                {link.form}
                              </span>
                              {link.kind === 'translation' ? (
                                <Select
                                  className="batch-link-lang"
                                  ariaLabel={`「${link.form}」的語言`}
                                  value={link.lang}
                                  options={langOptions}
                                  onChange={(lang) => changeLang(i, li, lang)}
                                />
                              ) : (
                                <span />
                              )}
                              <Select
                                className="batch-link-choice"
                                ariaLabel={`「${link.form}」要連到哪裡`}
                                value={encode(link.choice)}
                                options={choiceOptions(i, link)}
                                onChange={(value) => updateLink(i, li, { choice: decode(value) })}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
              <div className="form-actions">
                <label className="mastered-toggle">
                  <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} />
                  今天開始複習
                </label>
                <button type="button" className="ghost-button" onClick={() => setItems([])}>
                  放棄
                </button>
                <button className="primary" disabled={busy || !accepted} onClick={() => void save()}>
                  寫入 {accepted} 張
                </button>
              </div>
              <p className="muted small">
                新卡標上 ai-batch；翻譯存成所選語言的卡，卡片上只顯示{languageName(systemLang)}的翻譯。
              </p>
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
