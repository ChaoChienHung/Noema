import { useState } from 'react'
import { definitionIn, RELATION_KINDS, type ContentGraph, type RelationKind, type WordSense } from '../../shared/graph.ts'
import { languageName, LANG_DATA_LABELS } from '../../shared/languages.ts'
import type { Lexeme } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { RELATION_LABELS, senseMark } from '../senseLabel.ts'
import { isMonolingual, type Settings } from '../settings.ts'
import { emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FillMissing } from './FillMissing.tsx'
import { IssueList } from './IssueList.tsx'
import { LocalGraph } from './LocalGraph.tsx'
import { SenseOption, SensePicker } from './SensePicker.tsx'

const REGISTER_LABELS = { formal: '正式', neutral: '中性', informal: '口語' } as const

interface DetailProps {
  graph: ContentGraph
  lexeme: Lexeme
  settings: Settings
  /** 從別的詞跳過來時，捲到並標示這個詞義 */
  focusSenseId?: string
  onNavigate?: (senseId: string) => void
  /** 提供時可以補資料、新增與刪除關係 */
  onChange?: () => Promise<void>
}

/** 詞的詳情：依詞義分組，每一組是一個定義、它的同義詞、反義詞、翻譯，以及以它為中心的局部圖。 */
export function WordDetail({ graph, lexeme, settings, focusSenseId, onNavigate, onChange }: DetailProps) {
  const senses = graph.sensesOf(lexeme.id)
  return (
    <div className="word-detail">
      <header className="word-header">
        <h2 lang={lexeme.lang}>
          {lexeme.form}
          {lexeme.pronunciation && <span className="pron"> {lexeme.pronunciation}</span>}
        </h2>
        <p className="row small">
          {lexeme.lang !== settings.learnLang && <span className="badge">{languageName(lexeme.lang)}</span>}
          {Object.entries(lexeme.langData ?? {}).map(([key, value]) =>
            key in LANG_DATA_LABELS && typeof value === 'string' ? (
              <span key={key} className="badge">
                {LANG_DATA_LABELS[key]} {value}
              </span>
            ) : null,
          )}
          <span className="muted">{senses.length > 1 ? `${senses.length} 個意思` : '1 個意思'}</span>
        </p>
        {lexeme.tags.length > 0 && (
          <p className="tags">
            {lexeme.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </p>
        )}
      </header>
      <ol className="sense-groups">
        {senses.map((sense) => (
          <SenseGroup
            key={sense.id}
            graph={graph}
            word={{ lexeme, sense }}
            settings={settings}
            focused={sense.id === focusSenseId}
            onNavigate={onNavigate}
            onChange={onChange}
          />
        ))}
      </ol>
    </div>
  )
}

interface GroupProps {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  focused?: boolean
  onNavigate?: (senseId: string) => void
  onChange?: () => Promise<void>
  /** 複習卡背面：只看這一組，不能編輯 */
  compact?: boolean
}

/** 一個定義組：定義、例句、關係與局部圖。 */
export function SenseGroup({ graph, word, settings, focused, onNavigate, onChange, compact }: GroupProps) {
  const { lexeme, sense } = word
  const mono = isMonolingual(settings)
  // 定義用系統語言（母語）顯示；詞本身語言的定義有的話放在下面當參考
  const systemDefinition = definitionIn(word, settings.systemLang)
  const ownDefinition = lexeme.lang !== settings.systemLang ? sense.definition : undefined
  const missing = graph.missing(sense.id, settings.systemLang)
  const mark = senseMark(graph, sense.id)

  return (
    <li
      className={focused ? 'sense-group focused' : 'sense-group'}
      id={`sense-${sense.id}`}
      ref={focused ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
    >
      <div className="word-head">
        {mark && <span className="sense-mark">{mark}</span>}
        {compact && (
          <span className="form" lang={lexeme.lang}>
            {lexeme.form}
          </span>
        )}
        {sense.register && <span className="badge">{REGISTER_LABELS[sense.register]}</span>}
        {sense.source === 'ai' && <span className="badge">AI</span>}
      </div>
      {(systemDefinition || ownDefinition) && (
        <p className="sense-definition">
          {systemDefinition && <span lang={settings.systemLang}>{systemDefinition}</span>}
          {ownDefinition && (
            <span className="definition-source" lang={lexeme.lang}>
              {ownDefinition}
            </span>
          )}
        </p>
      )}
      {sense.note && <p className="sense-note">{sense.note}</p>}
      {sense.examples.map((ex, i) => {
        const translation = mono ? undefined : ex.translations?.[settings.systemLang]
        return (
          <p key={i} className="example">
            <span lang={lexeme.lang}>{ex.text}</span>
            {translation && <span className="example-translation">{translation}</span>}
          </p>
        )
      })}
      {onChange && missing.length > 0 && (
        <FillMissing key={sense.id} graph={graph} word={word} settings={settings} onChange={onChange} />
      )}
      <RelationList graph={graph} word={word} settings={settings} onNavigate={onNavigate} onChange={compact ? undefined : onChange} />
      <LocalGraph graph={graph} senseId={sense.id} settings={settings} onNavigate={onNavigate} />
    </li>
  )
}

interface RelationProps {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  onNavigate?: (senseId: string) => void
  /** 提供時可以新增、刪除關係，並顯示推薦單字 */
  onChange?: () => Promise<void>
}

/**
 * 一個詞義的關係清單，依同義、翻譯、反義、容易混淆分組。
 * 可編輯時每組下面有「推薦單字」（只走一層的圖譜推薦，點了才連上）與新增按鈕；刪除時兩邊一起消失。
 */
function RelationList({ graph, word, settings, onNavigate, onChange }: RelationProps) {
  const [adding, setAdding] = useState<RelationKind>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const senseId = word.sense.id
  const mono = isMonolingual(settings)
  const neighbors = graph.neighbors(senseId)
  // 翻譯只在雙語模式出現；新增翻譯時連到系統語言
  const kinds = RELATION_KINDS.filter((k) => !(mono && k === 'translation'))
  const targetLang = (kind: RelationKind) => (kind === 'translation' ? settings.systemLang : word.lexeme.lang)

  async function run(action: () => Promise<unknown>) {
    if (!onChange) return
    setBusy(true)
    try {
      await action()
      setMessage(undefined)
      setIssues([])
      setAdding(undefined)
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const add = (kind: RelationKind, target: Target) =>
    run(async () => {
      const draft = emptyDraft()
      const other = resolveTarget(graph, draft, target)
      if (!other) return
      relate(graph, draft, senseId, kind, other)
      if (draft.relations.length) await api.importContent(toExchangeFile(draft))
    })

  const groups = kinds
    .map((kind) => ({
      kind,
      items: neighbors.filter((n) => n.kind === kind),
      recommended: onChange ? graph.recommend(senseId, kind, kind === 'translation' ? settings.systemLang : undefined) : [],
    }))
    .filter((g) => onChange || g.items.length)
  if (!groups.length) return null

  const link = (w: WordSense) =>
    onNavigate ? (
      <button type="button" className="link" onClick={() => onNavigate(w.sense.id)}>
        <SenseOption graph={graph} word={w} settings={settings} />
      </button>
    ) : (
      <SenseOption graph={graph} word={w} settings={settings} />
    )

  return (
    <div className="relations-block">
      <dl className="neighbors">
        {groups.map(({ kind, items, recommended }) => (
          <div key={kind}>
            <dt>{RELATION_LABELS[kind]}</dt>
            <dd>
              {items.map((n) => (
                <span key={n.sense.id} className={`chip relation-${kind}`}>
                  {link(n)}
                  {onChange && (
                    <button
                      type="button"
                      className="chip-remove"
                      aria-label={`移除${RELATION_LABELS[kind]}：${n.lexeme.form}`}
                      disabled={busy}
                      onClick={() => void run(() => api.deleteRelation(n.relation))}
                    >
                      ✕
                    </button>
                  )}
                </span>
              ))}
              {recommended.map((w) => (
                <button
                  key={w.sense.id}
                  type="button"
                  className={`chip recommend relation-${kind}`}
                  title="推薦單字：點了才會連上"
                  disabled={busy}
                  onClick={() => void add(kind, { kind: 'existing', senseId: w.sense.id })}
                >
                  ＋ <SenseOption graph={graph} word={w} settings={settings} />
                </button>
              ))}
              {onChange &&
                (adding === kind ? (
                  <SensePicker
                    graph={graph}
                    settings={settings}
                    lang={targetLang(kind)}
                    exclude={new Set([senseId, ...items.map((n) => n.sense.id)])}
                    onPick={(t) => void add(kind, t)}
                    onCancel={() => setAdding(undefined)}
                  />
                ) : (
                  <button type="button" className="link small" disabled={busy} onClick={() => setAdding(kind)}>
                    ＋ 加{RELATION_LABELS[kind]}
                    {kind === 'translation' ? `（${languageName(settings.systemLang)}）` : ''}
                  </button>
                ))}
            </dd>
          </div>
        ))}
      </dl>
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </div>
  )
}
