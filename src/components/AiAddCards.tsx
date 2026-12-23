import { useEffect, useState } from 'react'
import { showToast } from '../toast.ts'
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
import { OpenLlmButtons } from './OpenLlmButtons.tsx'
import { BRIDGE } from '../bridgeMessages.ts'
import { copyText } from '../clipboard.ts'
import { Select } from './Select.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    preview: (n: number) => `${n} 張卡，確認後寫入；不要的卡或關係可以取消`,
    added: (n: number, startNow: boolean, placeholders: number, unsure: number, skipped: number) =>
      `已新增 ${n} 張卡` +
      (startNow ? '，今天開始複習' : '，先放在鎖定') +
      (placeholders ? `；另外連到 ${placeholders} 個還沒新增的詞（不放卡庫，點連結就能新增）` : '') +
      (unsure ? `；${unsure} 條關係待確認（點連結選意思）` : '') +
      (skipped ? `；${skipped} 條關係沒有連（另一端沒收下）` : ''),
    unsure: (n: number) => `待確認：有 ${n} 個意思，之後再選`,
    thisBatch: (form: string, accepted: boolean) => `這次的「${form}」${accepted ? '' : '（沒收下）'}`,
    existing: (title: string, gloss: string) => `已有：${title}${gloss ? ` — ${gloss}` : ''}`,
    newLocked: '新增一張（鎖定）',
    skip: '不連',
    cardLang: '卡片語言',
    count: (max: number) => `卡片數量上限（最多 ${max} 張）`,
    topic: '主題、素材或詞清單（一行一個詞）',
    topicHint: '例：在市場買菜\n或貼上一段文章、一串詞',
    notesHint: '例：偏口語、每張都附反義詞',
    useApi: '用 LLM API 產生',
    private: '不會把你的卡庫送給 LLM；回來後在這台電腦上比對已有的卡。',
    promptLabel: 'AI 新增單字的 Prompt',
    inLibrary: (form: string, n: number) => `卡庫已經有「${form}」（${n} 個意思），這張會成為第 ${n + 1} 個意思。`,
    similar: (forms: string[]) => `寫法相近的已有詞：${forms.join('、')}`,
    usage: '用法',
    linkLang: (form: string) => `「${form}」的語言`,
    linkTarget: (form: string) => `「${form}」要連到哪裡`,
    startNow: '今天開始複習',
    discard: '放棄',
    save: (n: number) => `寫入 ${n} 張`,
    footer: (system: string) => `翻譯存成所選語言的卡，卡片上只顯示${system}的翻譯。`,
  },
  en: {
    preview: (n: number) => `${n} card${n === 1 ? '' : 's'}. Nothing is saved until you confirm; untick cards or links you don't want.`,
    added: (n: number, startNow: boolean, placeholders: number, unsure: number, skipped: number) =>
      `Added ${n} card${n === 1 ? '' : 's'}` +
      (startNow ? ', in review from today' : ', locked for now') +
      (placeholders ? `. Also linked ${placeholders} word${placeholders === 1 ? '' : 's'} not added yet (kept out of the library)` : '') +
      (unsure ? `. ${unsure} relation${unsure === 1 ? '' : 's'} to confirm (tap the link to pick a meaning)` : '') +
      (skipped ? `. ${skipped} relation${skipped === 1 ? ' was' : 's were'} not linked (other end not accepted)` : ''),
    unsure: (n: number) => `To confirm: ${n} meanings, pick later`,
    thisBatch: (form: string, accepted: boolean) => `“${form}” in this batch${accepted ? '' : ' (not accepted)'}`,
    existing: (title: string, gloss: string) => `Existing: ${title}${gloss ? ` — ${gloss}` : ''}`,
    newLocked: 'New card (locked)',
    skip: "Don't link",
    cardLang: 'Card language',
    count: (max: number) => `Card limit (maximum ${max})`,
    topic: 'Topic, material or word list (one word per line)',
    topicHint: 'e.g. Grocery shopping at the market\nor paste a passage or a list of words',
    notesHint: 'e.g. casual style, an antonym on every card',
    useApi: 'Generate with LLM API',
    private: 'Your library is not sent to the LLM; replies are matched against your cards on this computer.',
    promptLabel: 'AI add-words prompt',
    inLibrary: (form: string, n: number) => `Your library already has “${form}” (${n} meaning${n === 1 ? '' : 's'}); this becomes meaning ${n + 1}.`,
    similar: (forms: string[]) => `Similarly spelled words you have: ${forms.join(', ')}`,
    usage: 'Usage',
    linkLang: (form: string) => `Language of “${form}”`,
    linkTarget: (form: string) => `Where “${form}” links to`,
    startNow: 'Start reviewing today',
    discard: 'Discard',
    save: (n: number) => `Save ${n} card${n === 1 ? '' : 's'}`,
    footer: (system: string) => `Translations are saved as cards in the chosen language; cards show only ${system} translations.`,
  },
})

interface Props {
  graph: ContentGraph
  settings: Settings
  onCardLang: (lang: string) => void
  onChange: () => Promise<void>
  initialTopic?: string
}

const encode = (c: LinkChoice) =>
  c.kind === 'existing' ? `existing:${c.senseId}` : c.kind === 'batch' ? `batch:${c.index}` : c.kind
const decode = (value: string): LinkChoice => {
  if (value.startsWith('existing:')) return { kind: 'existing', senseId: value.slice('existing:'.length) }
  if (value.startsWith('batch:')) return { kind: 'batch', index: Number(value.slice('batch:'.length)) }
  return { kind: value as 'new' | 'unsure' | 'skip' }
}

/**
 * AI 新增單字（新增單字視窗右上角切過來）：給主題或詞清單，請 LLM（API 或 Prompt Bridge）一次產生幾張卡。
 * 回來後在本機比對卡庫，預覽裡逐張、逐條關係決定，確認後一次送 /api/import。
 */
export function AiAddCards({ graph, settings, onCardLang, onChange, initialTopic }: Props) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const rel = useMessages(RELATION_LABELS)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const cardLang = settings.lastLang
  const [topic, setTopic] = useState(() => initialTopic ?? '')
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
    if (!ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [ai])

  const report = (text?: string, list: ValidationIssue[] = []) => {
    setMessage(text)
    setIssues(list)
  }
  const ready = topic.trim().length > 0 && count >= 1 && count <= CARD_BATCH_LIMIT
  const request = { cardLang, systemLang, topic, count, notes }

  const preview = (cards: AiCard[]) => {
    setItems(planBatch(graph, cards, cardLang))
    report(m.preview(cards.length))
  }

  async function generateWithApi() {
    setBusy(true)
    report(b.working)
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
    if (!result.ok) return report(b.parseFailed, result.issues)
    setReply('')
    preview(result.cards)
  }

  async function parseAndAdd() {
    const result = parseCardReply(reply, { cardLang })
    if (!result.ok) return report(b.parseFailed, result.issues)
    const built = planBatch(graph, result.cards, cardLang)
    setReply('')
    await saveItems(built)
  }

  /** 一鍵：組 Prompt、複製、打開貼回的欄位 */
  async function copyPrompt(text = prompt): Promise<boolean> {
    if (!text) return false
    setPrompt(text)
    const ok = await copyText(text)
    report(ok ? b.copied : b.noClipboard)
    return ok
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

  async function saveItems(list: BatchItem[]) {
    const count = list.filter((item) => item.accepted).length
    if (!count) return
    setBusy(true)
    try {
      const { draft, senseIds, placeholders, unsure, skipped } = buildBatchDraft(graph, list, cardLang, systemLang)
      await api.importContent(toExchangeFile(draft))
      if (startNow) for (const id of senseIds) if (id) await api.setArchived({ itemType: 'sense', itemId: id }, false)
      // 新增完清空主題、補充要求與貼回的回覆，結果用固定在畫面底部的通知告知（不在面板底下一行，容易漏看）
      setItems([])
      setPrompt(undefined)
      setTopic('')
      setNotes('')
      setReply('')
      report(undefined)
      showToast(m.added(count, startNow, placeholders, unsure, skipped))
      await onChange()
    } catch (err) {
      report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const save = () => saveItems(items)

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
      ...(match.exact.length > 1 ? [{ value: 'unsure', label: m.unsure(match.exact.length) }] : []),
      ...(batch >= 0 ? [{ value: `batch:${batch}`, label: m.thisBatch(items[batch].card.form, items[batch].accepted) }] : []),
      ...match.exact.map((w) => {
        const gloss = senseGloss(graph, w, settings)
        return { value: `existing:${w.sense.id}`, label: m.existing(senseTitle(graph, w), gloss) }
      }),
      { value: 'new', label: m.newLocked },
      { value: 'skip', label: m.skip },
    ]
  }

  return (
    <div className="ai-batch-body">
      <div className="ai-batch-row">
        <LangPicker
          label={m.cardLang}
          value={cardLang}
          onChange={(lang) => {
            setItems([])
            setPrompt(undefined)
            onCardLang(lang)
          }}
        />
        <label className="field ai-batch-count">
          <span className="field-label">{m.count(CARD_BATCH_LIMIT)}</span>
          <input type="number" min={1} max={CARD_BATCH_LIMIT} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
      </div>
      <label className="field">
        <span className="field-label">{m.topic}</span>
        <textarea
          className="prose-input"
          rows={4}
          maxLength={CARD_TOPIC_LIMIT}
          value={topic}
          placeholder={m.topicHint}
          onChange={(e) => setTopic(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">{b.notes}</span>
        <input value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>

      <div className="ai-actions">
        <button className="primary" disabled={!ready || busy || !ai?.available} onClick={() => void generateWithApi()} title={ai?.model}>
          <Icon name={ai?.available ? 'sparkle' : 'lock'} size={16} />
          {busy ? b.busy : m.useApi}
        </button>
        <button disabled={!ready} onClick={() => void copyPrompt(buildCardPrompt(request, uiLang))}>
          <Icon name="copy" size={15} /> {b.copyPrompt}
        </button>
        {ai && !ai.available && <p className="muted small">{b.noApi}</p>}
        <p className="muted small">{m.private}</p>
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
            <textarea rows={6} value={reply} aria-label={b.reply} placeholder={'```json\n{"cards": [...]}\n```'} onChange={(e) => setReply(e.target.value)} />
          </div>
          <div className="bridge-actions">
            <button type="button" className="ghost-button" disabled={busy || !reply.trim()} onClick={parseReply}>
              {b.parse}
            </button>
            <button type="button" className="primary" disabled={busy || !reply.trim()} onClick={() => void parseAndAdd()}>
              {b.parseAndAdd}
            </button>
          </div>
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
                    <input type="checkbox" checked={item.accepted} onChange={() => updateItem(i, { accepted: !item.accepted })} />
                    <strong lang={cardLang}>{c.form}</strong>
                    {c.pronunciation && <span className="muted small">{c.pronunciation}</span>}
                    <span>{c.definition}</span>
                  </label>
                  {match.exact.length > 0 && (
                    <p className="muted small batch-card-note">
                      {m.inLibrary(match.exact[0].lexeme.form, match.exact.length)}
                    </p>
                  )}
                  {!match.exact.length && match.similar.length > 0 && (
                    <p className="muted small batch-card-note">{m.similar(match.similar.map((l) => l.form))}</p>
                  )}
                  {c.note && (
                    <p className="sense-note">
                      <span className="sense-note-label">{m.usage}</span>
                      {c.note}
                    </p>
                  )}
                  {c.collocations.length > 0 && (
                    <ul className="collocations">
                      {c.collocations.map((col) => (
                        <li key={col} className="collocation-chip">
                          <span lang={cardLang}>{col}</span>
                        </li>
                      ))}
                    </ul>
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
                        <li key={`${link.kind}:${link.form}:${li}`} className={link.choice.kind === 'unsure' ? 'batch-link needs-pick' : 'batch-link'}>
                          <span className="batch-link-kind">{rel[link.kind]}</span>
                          <span className="batch-link-form" lang={link.lang}>
                            {link.form}
                          </span>
                          {link.kind === 'translation' ? (
                            <Select
                              className="batch-link-lang"
                              ariaLabel={m.linkLang(link.form)}
                              value={link.lang}
                              options={langOptions}
                              onChange={(lang) => changeLang(i, li, lang)}
                            />
                          ) : (
                            <span />
                          )}
                          <Select
                            className="batch-link-choice"
                            ariaLabel={m.linkTarget(link.form)}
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
              {m.startNow}
            </label>
            <button type="button" className="ghost-button" onClick={() => setItems([])}>
              {m.discard}
            </button>
            <button className="primary" disabled={busy || !accepted} onClick={() => void save()}>
              {m.save(accepted)}
            </button>
          </div>
          <p className="muted small">
            {m.footer(languageName(systemLang))}
          </p>
        </div>
      )}
    </div>
  )
}
