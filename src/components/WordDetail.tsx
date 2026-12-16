import { useMemo, useState } from 'react'
import { definitionIn, noteIn, RELATION_KINDS, type ContentGraph, type RelationKind, type WordSense } from '../../shared/graph.ts'
import { LANGUAGES, languageName, LANG_DATA_LABELS } from '../../shared/languages.ts'
import { Select } from './Select.tsx'
import { MergeWord } from './MergeWord.tsx'
import type { LexemeDeletion } from '../../shared/deleteLexeme.ts'
import type { Lexeme, ReviewState } from '../../shared/model.ts'
import { progressMap, senseKey, wordCardSummary } from '../cardStatus.ts'
import { CardStatusControl } from './MasteredToggle.tsx'
import { senseCardState } from '../../shared/cardState.ts'
import { api, ApiError } from '../api.ts'
import { RELATION_LABELS, senseMark } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FillMissing } from './FillMissing.tsx'
import { Icon } from './Icon.tsx'
import { SenseEditor } from './SenseEditor.tsx'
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
  /** 這個詞合併到另一個詞之後（打開目標詞） */
  onMerged?: (targetId: string) => void
  /** 提供時可以補資料、新增與刪除關係 */
  onChange?: () => Promise<void>
  /** 提供時，要學的詞的每個意思顯示單字卡的複習狀態與「已熟練」 */
  progress?: ReviewState[]
  today?: string
}

/** 詞的詳情：依詞義分組，每一組是一個定義、它的同義詞、反義詞、翻譯，以及以它為中心的局部圖。 */
export function WordDetail({ graph, lexeme, settings, focusSenseId, onNavigate, onMerged, onChange, progress, today }: DetailProps) {
  const senses = graph.sensesOf(lexeme.id)
  const states = useMemo(() => progressMap(progress ?? []), [progress])
  // 卡庫裡每個詞義都是一張卡（翻譯詞、AI 推薦的詞也是，沒有定義就是已鎖定）
  const isCard = !!progress && !!today
  const showLanguage = settings.langs.length !== 1 || lexeme.lang !== settings.langs[0]
  // 一詞多義時，標題下多一行整個詞的卡片摘要；各意思的狀態列仍在各自的組裡
  const summary =
    isCard && senses.length > 1
      ? wordCardSummary(
          senses.map((sense) => ({
            state: states.get(senseKey(sense.id)),
            locked: graph.missing(sense.id, settings.systemLang).length > 0,
          })),
          today!,
        )
      : undefined
  return (
    <div className="word-detail">
      <header className="word-header">
        <div className="word-header-main">
          <h2 lang={lexeme.lang}>{lexeme.form}</h2>
          {lexeme.pronunciation && <span className="pron">{lexeme.pronunciation}</span>}
          {onChange && <MergeWord key={`m:${lexeme.id}`} graph={graph} lexeme={lexeme} settings={settings} onChange={onChange} onMerged={onMerged} />}
          {onChange && <DeleteWord key={lexeme.id} lexeme={lexeme} onChange={onChange} />}
        </div>
        <p className="word-header-meta">
          {showLanguage && <span className="badge">{languageName(lexeme.lang)}</span>}
          {Object.entries(lexeme.langData ?? {}).map(([key, value]) =>
            key in LANG_DATA_LABELS && typeof value === 'string' ? (
              <span key={key} className="badge">
                {LANG_DATA_LABELS[key]} {value}
              </span>
            ) : null,
          )}
          <span className="muted small">{summary ?? (senses.length > 1 ? `${senses.length} 個意思` : '1 個意思')}</span>
          {lexeme.tags.filter((t) => !showLanguage || t !== languageName(lexeme.lang)).map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </p>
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
            card={isCard ? { state: states.get(senseKey(sense.id)), today: today! } : undefined}
          />
        ))}
      </ol>
    </div>
  )
}

/** 刪除整個詞：先問伺服器會影響什麼，列出來確認後才刪。 */
function DeleteWord({ lexeme, onChange }: { lexeme: Lexeme; onChange: () => Promise<void> }) {
  const [impact, setImpact] = useState<LexemeDeletion>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function run(dryRun: boolean) {
    setBusy(true)
    setError(undefined)
    try {
      const res = await api.deleteLexeme(lexeme.id, dryRun)
      if (dryRun) setImpact(res.impact)
      else await onChange()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!impact) {
    return (
      <>
        <button type="button" className="icon-button word-delete" aria-label={`刪除「${lexeme.form}」`} title="刪除這個詞" disabled={busy} onClick={() => void run(true)}>
          <Icon name="trash" size={16} />
        </button>
        {error && <p className="error-text small">{error}</p>}
      </>
    )
  }
  const effects = [
    impact.relations && `${impact.relations} 條關係`,
    impact.reviewStates && `${impact.reviewStates} 筆複習進度`,
  ].filter(Boolean)
  const refs = [
    impact.questions && `${impact.questions} 題題目`,
    impact.passages && `${impact.passages} 篇文章`,
    impact.practiceSessions && `${impact.practiceSessions} 筆練習紀錄`,
  ].filter(Boolean)
  return (
    <div className="word-delete-confirm" role="alertdialog" aria-label="確認刪除">
      <p>
        刪除「<strong lang={lexeme.lang}>{lexeme.form}</strong>」和它的 {impact.senseIds.length} 個意思
        {effects.length > 0 && `，連同 ${effects.join('、')}`}。
      </p>
      {refs.length > 0 && <p className="muted small">{refs.join('、')}會拿掉對它的參照，內容本身保留。</p>}
      {error && <p className="error-text small">{error}</p>}
      <div className="form-actions">
        <button type="button" className="ghost-button" disabled={busy} onClick={() => setImpact(undefined)}>
          取消
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void run(false)}>
          {busy ? '刪除中…' : '刪除'}
        </button>
      </div>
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
  /** 這個意思是一張單字卡時：它的進度，用來顯示狀態與「已熟練」 */
  card?: { state?: ReviewState; today: string }
}

/** 一個定義組：定義、例句、關係與局部圖。 */
export function SenseGroup({ graph, word, settings, focused, onNavigate, onChange, compact, card }: GroupProps) {
  const { lexeme, sense } = word
  const [editing, setEditing] = useState(false)
  // 單語看每張卡：詞和系統語言同語言時不顯示翻譯
  const mono = lexeme.lang === settings.systemLang
  const note = noteIn(word, settings.systemLang)
  // 定義用系統語言（母語）顯示；詞本身語言的定義有的話放在下面當參考
  const systemDefinition = definitionIn(word, settings.systemLang)
  const ownDefinition = lexeme.lang !== settings.systemLang ? sense.definition : undefined
  const missing = graph.missing(sense.id, settings.systemLang)
  // 已鎖定的卡蓋一層模糊；點了才展開補資料（缺資料）或解鎖（鎖回去的）
  const lock = card && !compact ? senseCardState(card.state, missing.length > 0) : undefined
  const locked = lock?.status === 'locked'
  const [opened, setOpened] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState<string>()
  const [startAfterFill, setStartAfterFill] = useState(false)
  const mark = senseMark(graph, sense.id)
  const editable = !!onChange && !compact

  return (
    <li
      className={['sense-group', focused ? 'focused' : '', locked ? 'is-locked' : ''].filter(Boolean).join(' ')}
      id={`sense-${sense.id}`}
      ref={focused ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
    >
      {(mark || compact || sense.register || sense.source === 'ai') && (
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
      )}
      {card && onChange && !compact && (
        <CardStatusControl
          item={{ itemType: 'sense', itemId: sense.id }}
          state={card.state}
          today={card.today}
          locked={missing.length > 0}
          onChange={onChange}
        />
      )}
      {locked && onChange && opened && lock?.reason === 'missing' && (
        <div className="locked-panel">
            <FillMissing
              key={sense.id}
              graph={graph}
              word={word}
              settings={settings}
              onChange={onChange}
              onDone={() => setOpened(false)}
              activate={!card?.state ? { checked: startAfterFill, set: setStartAfterFill } : undefined}
            />
          <button type="button" className="link small" onClick={() => setOpened(false)}>
            先不要
          </button>
        </div>
      )}
      {unlockError && <p className="error-text" role="alert">{unlockError}</p>}
      <div className="sense-lockable">
      <div className={locked ? 'sense-body locked' : 'sense-body'} inert={locked || undefined}>
      {editable && !editing && !missing.length && (
        <button type="button" className="icon-button sense-edit" aria-label="編輯這個意思" title="編輯" onClick={() => setEditing(true)}>
          <Icon name="edit" size={15} />
        </button>
      )}
      {editing && onChange ? (
        <SenseEditor graph={graph} word={word} settings={settings} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <>
          <div className="sense-field">
          {!compact && <span className="sense-field-label">定義</span>}
          {(systemDefinition || ownDefinition) ? (
            <div className="sense-definition">
              {systemDefinition && <p lang={settings.systemLang}>{systemDefinition}</p>}
              {ownDefinition && (
                <p className="definition-source" lang={lexeme.lang}>
                  {ownDefinition}
                </p>
              )}
            </div>
          ) : !compact && <p className="sense-empty">尚未新增定義</p>}
          </div>
          {(note || !compact) && <div className="sense-field">
          {!compact && <span className="sense-field-label">用法</span>}
          {note && (
            <div className="sense-note">
              {compact && <span className="sense-note-label">用法</span>}
              <p lang={settings.systemLang}>{note}</p>
            </div>
          )}
          {!note && !compact && <p className="sense-empty">尚未新增用法</p>}
          </div>}
          {(sense.examples.length > 0 || !compact) && <div className="sense-field">
          {!compact && <span className="sense-field-label">例句</span>}
          {sense.examples.length > 0 && (
            <ul className="examples">
              {sense.examples.map((ex, i) => {
                const translation = mono ? undefined : ex.translations?.[settings.systemLang]
                return (
                  <li key={i} className="example">
                    <span lang={lexeme.lang}>{ex.text}</span>
                    {translation && <span className="example-translation">{translation}</span>}
                  </li>
                )
              })}
            </ul>
          )}
          {!sense.examples.length && !compact && <p className="sense-empty">尚未新增例句</p>}
          </div>}
          {onChange && missing.length > 0 && !lock && <FillMissing key={sense.id} graph={graph} word={word} settings={settings} onChange={onChange} />}
        </>
      )}
      <RelationList graph={graph} word={word} settings={settings} onNavigate={onNavigate} onChange={compact ? undefined : onChange} fixed />
      {/* 局部圖只在卡庫看；複習卡（compact）不放，卡片才不會太長 */}
      {!compact && <LocalGraph graph={graph} senseId={sense.id} settings={settings} onNavigate={onNavigate} />}
      </div>
      {locked && !opened && (
        <button type="button" className="locked-cover" disabled={unlocking} onClick={async () => {
          if (lock?.reason === 'missing') {
            setOpened(true)
            return
          }
          setUnlocking(true)
          setUnlockError(undefined)
          try {
            await api.setLocked({ itemType: 'sense', itemId: sense.id }, false)
            await onChange?.()
          } catch (err) {
            setUnlockError(err instanceof Error ? err.message : String(err))
          } finally {
            setUnlocking(false)
          }
        }}>
          <span className="locked-cover-icon" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <strong>已鎖定</strong>
          <span className="small">
            {lock?.reason === 'missing'
              ? `還缺${languageName(settings.systemLang)}的定義，點一下補上`
              : unlocking ? '解鎖中…' : '點一下解鎖'}
          </span>
        </button>
      )}
      </div>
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
  fixed?: boolean
}

/**
 * 一個詞義的關係清單，依同義、翻譯、反義、容易混淆分組。
 * 可編輯時每組下面有「推薦單字」（只走一層的圖譜推薦，點了才連上）與新增按鈕；刪除時兩邊一起消失。
 */
function RelationList({ graph, word, settings, onNavigate, onChange, fixed }: RelationProps) {
  const [adding, setAdding] = useState<RelationKind>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const senseId = word.sense.id
  // 單語看每張卡：詞和系統語言同語言時不顯示翻譯；其他卡只顯示連到系統語言詞的翻譯
  const mono = word.lexeme.lang === settings.systemLang
  const neighbors = graph.neighbors(senseId).filter((n) => n.kind !== 'translation' || n.lexeme.lang === settings.systemLang)
  // 新增翻譯時預設連到系統語言，可以選別的語言（卡片上只顯示系統語言的翻譯）
  const [transLang, setTransLang] = useState(settings.systemLang)
  const kinds = RELATION_KINDS.filter((k) => !(mono && k === 'translation'))
  const targetLang = (kind: RelationKind) => (kind === 'translation' ? transLang : word.lexeme.lang)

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
    .filter((g) => fixed || g.items.length || g.recommended.length || adding === g.kind)
  if (!groups.length && !onChange) return null

  // 翻譯本身就是系統語言的詞，不用再附釋義
  const label = (w: WordSense, kind: RelationKind) => (
    <SenseOption graph={graph} word={w} settings={settings} bare={kind === 'translation'} />
  )
  const link = (w: WordSense, kind: RelationKind) =>
    onNavigate ? (
      <button type="button" className="link" onClick={() => onNavigate(w.sense.id)}>
        {label(w, kind)}
      </button>
    ) : (
      label(w, kind)
    )

  return (
    <div className="relations-block">
      {groups.length > 0 && (
        <dl className="neighbors">
          {groups.map(({ kind, items, recommended }) => (
            <div key={kind} className={`neighbor-row relation-${kind}`}>
              <dt>{RELATION_LABELS[kind]}</dt>
              <dd>
                {fixed && !onChange && !items.length && <span className="sense-empty">尚未新增</span>}
                {items.map((n) => (
                  <span key={n.sense.id} className={`chip relation-${kind}`}>
                    {link(n, kind)}
                    {onChange && (
                      <button
                        type="button"
                        className="chip-remove"
                        aria-label={`移除${RELATION_LABELS[kind]}：${n.lexeme.form}`}
                        disabled={busy}
                        onClick={() => void run(() => api.deleteRelation(n.relation))}
                      >
                        <Icon name="close" size={12} />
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
                    <Icon name="plus" size={12} /> {label(w, kind)}
                  </button>
                ))}
                {onChange && adding !== kind && (
                  <button
                    type="button"
                    className="ghost-button small relation-add-button"
                    disabled={busy}
                    aria-label={`新增${RELATION_LABELS[kind]}`}
                    title={kind === 'translation' ? `加${languageName(settings.systemLang)}的翻譯` : undefined}
                    onClick={() => setAdding(kind)}
                  >
                    <Icon name="plus" size={12} /> {RELATION_LABELS[kind]}
                  </button>
                )}
                {adding === kind && kind === 'translation' && (
                  <Select
                    ariaLabel="翻譯的語言"
                    className="translation-lang"
                    value={transLang}
                    options={LANGUAGES.filter((l) => l.code !== word.lexeme.lang).map((l) => ({ value: l.code, label: l.name }))}
                    onChange={setTransLang}
                  />
                )}
                {adding === kind && (
                  <SensePicker
                    key={kind === 'translation' ? transLang : kind}
                    graph={graph}
                    settings={settings}
                    lang={targetLang(kind)}
                    exclude={new Set([senseId, ...items.map((n) => n.sense.id)])}
                    onPick={(t) => void add(kind, t)}
                    onCancel={() => setAdding(undefined)}
                  />
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </div>
  )
}
