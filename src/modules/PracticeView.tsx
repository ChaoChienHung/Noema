import { useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { LANGUAGES, languageName } from '../../shared/languages.ts'
import type { PracticeSession, ReviewState } from '../../shared/model.ts'
import { buildDialoguePrompt, buildTranslationPrompt, type PracticeTarget } from '../../shared/practiceBridge.ts'
import { parsePracticeFeedback, planFeedback, type FeedbackItem, type PracticeFeedback, type PracticeSkill, type Verdict } from '../../shared/practiceFeedback.ts'
import { masteryOf } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { progressMap, senseKey } from '../cardStatus.ts'
import { copyText } from '../clipboard.ts'
import { AddWord } from '../components/AddWord.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { Icon, type IconName } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { Select } from '../components/Select.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'

type StudioMode = 'dialogue' | 'translation'
type Track = 'bridge' | 'api' | 'local'

const M = defineMessages({
  'zh-Hant': {
    track: '練習方式',
    tracks: { bridge: '複製 Prompt', api: 'LLM API', local: 'Local LLM' } as Record<Track, string>,
    later: '之後開放',
    chooseMode: '選一種練習',
    howTo: '使用說明',
    steps: [
      '選一種練習，視需要填寫設定（皆為選填），按「複製 Prompt」。',
      '貼到 ChatGPT、Claude、Gemini 等任一 LLM，直接與它對話或翻譯；它一次只回一輪。',
      '練完打「結束」，它會回一段 JSON。整段貼回這裡，預覽後套用：閱讀與口說的熟練度會跟著更新，卡庫沒有的詞可以順便新增。',
    ],
    modes: { dialogue: '對話練習', translation: '翻譯練習' } as Record<StudioMode, string>,
    modeHints: {
      dialogue: '多輪對話：主題、情境與想練的詞都可以自己定，LLM 會找機會讓你用到。',
      translation: '選好從哪個語言翻到哪個語言，給原文或讓 LLM 出題，一句一句翻。',
    } as Record<StudioMode, string>,
    back: '換一種練習',
    lang: '練習的語言',
    topic: '主題（選填）',
    topicHint: '留空就是自由對話',
    scenario: '情境設定（選填）',
    scenarioHint: '例：在咖啡店點餐，店員很忙',
    from: '從',
    to: '翻成',
    swap: '對調語言',
    source: '原文（選填）',
    sourceHint: '貼上要翻的原文；留空就由 LLM 出題',
    transTopic: '出題主題（選填）',
    transTopicHint: '例：新聞、旅遊、職場 email',
    targets: '想練的詞（依口說熟練度由低到高）',
    targetLabel: (form: string, speaking: number, reading: number) => `${form}　口說 ${speaking}・閱讀 ${reading}`,
    extra: '其他想練的詞（卡庫沒有也可以；逗號或換行分隔）',
    copy: '複製 Prompt',
    copied: '已複製',
    noClipboard: '無法存取剪貼簿，請稍後再試。',
    paste: '貼回 LLM 最後給的 JSON',
    pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```',
    parse: '解析並預覽',
    parseError: (msg: string) => `看不懂這段回答：${msg}`,
    skipped: (n: number) => `有 ${n} 個詞的格式不對，已略過。`,
    summary: '整體評語',
    level: '程度估計（CEFR，粗估）',
    corrections: '修正',
    words: '熟練度變化',
    skills: { reading: '閱讀', speaking: '口說' } as Record<PracticeSkill, string>,
    verdicts: { mastered: '熟練', shaky: '不穩', misused: '用錯', unknown: '不知道' } as Record<Verdict, string>,
    effect: (skill: PracticeSkill, verdict: Verdict) =>
      skill === 'reading'
        ? { mastered: '讀：記得', shaky: '讀：困難', misused: '讀：忘了', unknown: '讀：忘了' }[verdict]
        : { mastered: '說 +1', shaky: '說不變', misused: '說 −1', unknown: '說歸 0' }[verdict],
    notInLibrary: '卡庫沒有',
    sense: '對到的意思',
    newWords: '卡庫沒有的詞',
    addCards: (n: number) => `用 AI 新增這 ${n} 個詞`,
    apply: '套用並存成紀錄',
    applying: '套用中…',
    applied: (n: number) => `已更新 ${n} 張卡的熟練度，並存成練習紀錄。`,
    nothing: '沒有勾選任何變化。',
    history: (n: number) => `練習紀錄（${n}）`,
    none: '還沒有練習紀錄。',
    delete: '刪除',
    setup: '設定',
    feedback: '回饋',
  },
  en: {
    track: 'How to practise',
    tracks: { bridge: 'Copy prompt', api: 'LLM API', local: 'Local LLM' } as Record<Track, string>,
    later: 'Coming later',
    chooseMode: 'Choose a practice',
    howTo: 'Instructions',
    steps: [
      'Pick a practice, fill in any setup you need — every field is optional — and press "Copy prompt".',
      'Paste it into an LLM such as ChatGPT, Claude or Gemini and talk or translate with it; it replies one turn at a time.',
      'Type "end" when done and it replies with JSON. Paste the whole reply here, preview and apply: reading and speaking mastery update, and words missing from your library can be added.',
    ],
    modes: { dialogue: 'Conversation', translation: 'Translation' } as Record<StudioMode, string>,
    modeHints: {
      dialogue: 'Multi-turn conversation: choose the topic, situation and words to practise, and the LLM gives you chances to use them.',
      translation: 'Choose which language to translate from and into, give a text or let the LLM write sentences, one at a time.',
    } as Record<StudioMode, string>,
    back: 'Choose another practice',
    lang: 'Practice language',
    topic: 'Topic (optional)',
    topicHint: 'Leave empty for free conversation',
    scenario: 'Situation (optional)',
    scenarioHint: 'e.g. Ordering at a busy café',
    from: 'From',
    to: 'Into',
    swap: 'Swap languages',
    source: 'Source text (optional)',
    sourceHint: 'Paste a text to translate; leave empty and the LLM writes sentences',
    transTopic: 'Topic for the sentences (optional)',
    transTopicHint: 'e.g. news, travel, work email',
    targets: 'Words to practise (lowest speaking mastery first)',
    targetLabel: (form: string, speaking: number, reading: number) => `${form}  speak ${speaking} · read ${reading}`,
    extra: 'Other words to practise (need not be in your library; comma or line separated)',
    copy: 'Copy prompt',
    copied: 'Copied',
    noClipboard: "Can't access the clipboard. Try again later.",
    paste: 'Paste the JSON the LLM gave at the end',
    pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```',
    parse: 'Parse and preview',
    parseError: (msg: string) => `Couldn't read this reply: ${msg}`,
    skipped: (n: number) => `${n} words were malformed and skipped.`,
    summary: 'Overall',
    level: 'Estimated level (CEFR, rough)',
    corrections: 'Corrections',
    words: 'Mastery changes',
    skills: { reading: 'Read', speaking: 'Speak' } as Record<PracticeSkill, string>,
    verdicts: { mastered: 'Mastered', shaky: 'Shaky', misused: 'Misused', unknown: "Didn't know" } as Record<Verdict, string>,
    effect: (skill: PracticeSkill, verdict: Verdict) =>
      skill === 'reading'
        ? { mastered: 'Read: good', shaky: 'Read: hard', misused: 'Read: again', unknown: 'Read: again' }[verdict]
        : { mastered: 'Speak +1', shaky: 'Speak same', misused: 'Speak −1', unknown: 'Speak to 0' }[verdict],
    notInLibrary: 'Not in library',
    sense: 'Matched meaning',
    newWords: 'Words not in your library',
    addCards: (n: number) => `Add these ${n} words with AI`,
    apply: 'Apply and save session',
    applying: 'Applying…',
    applied: (n: number) => `Updated mastery on ${n} cards and saved the session.`,
    nothing: 'No changes selected.',
    history: (n: number) => `Practice history (${n})`,
    none: 'No practice sessions yet.',
    delete: 'Delete',
    setup: 'Setup',
    feedback: 'Feedback',
  },
})

const MODE_ICONS: Record<StudioMode, IconName> = { dialogue: 'chat', translation: 'exchange' }

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenWord: (lexemeId: string) => void
}

/**
 * 實戰練習：先選練習方式（三軌，目前只開複製 Prompt），再選對話或翻譯。
 * Prompt 一開始就講好設定與結束時的回饋格式；貼回的回饋更新讀、說的熟練度（shared/practiceFeedback.ts）。
 */
export function PracticeView({ graph, progress, practiceSessions, settings, updateSettings, onChange, onOpenWord }: Props) {
  const m = useMessages(M)
  const [mode, setMode] = useState<StudioMode>()

  const sessions = useMemo(
    () => practiceSessions.filter((s) => settings.langs.includes(s.lang) && (s.mode === 'dialogue' || s.mode === 'translation')),
    [practiceSessions, settings.langs],
  )

  const removeSession = async (id: string) => {
    await api.deletePracticeSession(id)
    await onChange()
  }

  if (!mode)
    return (
      <ModeCards
        label={m.chooseMode}
        cards={(['dialogue', 'translation'] as const).map((k) => ({ id: k, title: m.modes[k], hint: m.modeHints[k], icon: MODE_ICONS[k], tone: k === 'translation' ? 'blue' : 'accent' }))}
        onPick={setMode}
      />
    )

  const history = sessions.filter((s) => s.mode === mode)
  return (
    <section className="practice-studio">
      <div className="panel practice-intro">
        <div className="practice-tracks" role="radiogroup" aria-label={m.track}>
          <span className="field-label">{m.track}</span>
          <div className="segmented">
            {(['bridge', 'api', 'local'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={t === 'bridge'} className={t === 'bridge' ? 'active' : ''} disabled={t !== 'bridge'} title={t === 'bridge' ? undefined : m.later}>
                {t !== 'bridge' && <Icon name="lock" size={12} />} {m.tracks[t]}
              </button>
            ))}
          </div>
        </div>
        <details className="practice-howto">
          <summary>{m.howTo}</summary>
          <ol>
            {m.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </details>
      </div>

      <PracticeSessionForm
        key={mode}
        mode={mode}
        graph={graph}
        progress={progress}
        settings={settings}
        updateSettings={updateSettings}
        onChange={onChange}
        onOpenWord={onOpenWord}
        onBack={() => setMode(undefined)}
      />

      <div className="panel">
        <h3>{m.history(history.length)}</h3>
        {history.length === 0 ? (
          <p className="muted small">{m.none}</p>
        ) : (
          <div className="session-cards">
            {history.map((s) => (
              <details key={s.id} className="session-item">
                <summary className="session-summary">
                  <div className="session-title">
                    <span className="pill">{m.modes[s.mode as StudioMode]}</span>
                    <strong>{s.title}</strong>
                  </div>
                  <div className="row">
                    <span className="muted small tabular">{s.createdAt.slice(0, 10)}</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={m.delete}
                      title={m.delete}
                      onClick={(e) => {
                        e.preventDefault()
                        void removeSession(s.id)
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </summary>
                <div className="session-detail">
                  {s.prompt && (
                    <div>
                      <p className="muted small">{m.setup}</p>
                      <p>{s.prompt}</p>
                    </div>
                  )}
                  {s.feedback && (
                    <div>
                      <p className="muted small">{m.feedback}</p>
                      <pre className="session-feedback">{s.feedback}</pre>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

interface FormProps {
  mode: StudioMode
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenWord: (lexemeId: string) => void
  onBack: () => void
}

const splitWords = (text: string) => [...new Set(text.split(/[,，、\n]/).map((w) => w.trim()).filter(Boolean))]

function PracticeSessionForm({ mode, graph, progress, settings, updateSettings, onChange, onOpenWord, onBack }: FormProps) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const learnLang = settings.lastLang
  // 翻譯方向：預設從系統語言翻成學習語言，可以自己選、可以對調
  const [from, setFrom] = useState(() => (learnLang === systemLang ? LANGUAGES.find((l) => l.code !== systemLang)!.code : systemLang))
  const [to, setTo] = useState(learnLang)
  const [topic, setTopic] = useState('')
  const [scenario, setScenario] = useState('')
  const [source, setSource] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  const [preview, setPreview] = useState<{ feedback: PracticeFeedback; items: FeedbackItem[]; newWords: { lang: string; form: string }[] }>()
  const [choices, setChoices] = useState<{ on: boolean; senseId?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [addReq, setAddReq] = useState<{ form: string; nonce: number; lang?: string; ai: true }>()

  // 想練的詞來自哪個語言：對話是練習的語言；翻譯是兩邊裡不是系統語言的那個（都不是就用翻成的語言）
  const targetLang = mode === 'dialogue' ? learnLang : to !== systemLang ? to : from
  const states = useMemo(() => progressMap(progress), [progress])
  const targetOptions = useMemo(() => {
    const rows = graph
      .words(targetLang)
      .filter((w) => !graph.isUnregistered(w.lexeme.id))
      .map((w) => {
        const state = states.get(senseKey(w.sense.id))
        return { w, speaking: state?.speaking ?? 0, reading: masteryOf(state) }
      })
    rows.sort((a, b) => a.speaking - b.speaking || a.w.lexeme.form.localeCompare(b.w.lexeme.form))
    return rows
  }, [graph, targetLang, states])

  const targets = (): PracticeTarget[] => {
    const fromLibrary = picked.flatMap((id) => {
      const row = targetOptions.find((r) => r.w.sense.id === id)
      return row ? [{ form: row.w.lexeme.form, gloss: senseGloss(graph, row.w, settings) || undefined, senseId: id }] : []
    })
    const known = new Set(fromLibrary.map((t) => t.form.toLowerCase()))
    return [...fromLibrary, ...splitWords(extra).filter((w) => !known.has(w.toLowerCase())).map((form) => ({ form }))]
  }

  const promptText = () =>
    mode === 'dialogue'
      ? buildDialoguePrompt({ learnLang, systemLang, topic, scenario, targets: targets() }, uiLang)
      : buildTranslationPrompt({ from, to, systemLang, topic, source, targets: targets() }, uiLang)

  const copyPrompt = async (): Promise<boolean> => {
    if (!(await copyText(promptText()))) {
      setError(m.noClipboard)
      return false
    }
    setError(undefined)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  const parse = () => {
    setNotice(undefined)
    const result = parsePracticeFeedback(reply)
    if (!result.ok) {
      setPreview(undefined)
      setError(m.parseError(result.message))
      return
    }
    setError(undefined)
    const plan = planFeedback(graph, result.feedback, targetLang)
    setPreview({ feedback: result.feedback, ...plan })
    setChoices(plan.items.map((item) => ({ on: item.candidates.length > 0, senseId: item.candidates[0] })))
    if (result.skipped) setNotice(m.skipped(result.skipped))
  }

  const apply = async () => {
    if (!preview || busy) return
    const changes = preview.items.flatMap((item, i) => {
      const c = choices[i]
      return c?.on && c.senseId ? [{ senseId: c.senseId, skill: item.skill, verdict: item.verdict }] : []
    })
    setBusy(true)
    setError(undefined)
    try {
      const { updated } = changes.length ? await api.applyPractice(changes) : { updated: 0 }
      const setup = mode === 'dialogue' ? [scenario.trim()] : [`${languageName(from)} → ${languageName(to)}`, source.trim()]
      await api.savePracticeSession({
        mode,
        lang: mode === 'dialogue' ? learnLang : targetLang,
        systemLang,
        title: topic.trim() || m.modes[mode],
        prompt: setup.filter(Boolean).join('\n') || undefined,
        input: '',
        feedback: reply.trim(),
        reviewSource: 'bridge',
      })
      setNotice(changes.length ? m.applied(updated) : m.nothing)
      setPreview(undefined)
      setReply('')
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const langOptions = LANGUAGES.map((l) => ({ value: l.code, label: l.name }))

  return (
    <div className="panel practice-form">
      <div className="row spread">
        <h2>
          <Icon name={MODE_ICONS[mode]} size={18} /> {m.modes[mode]}
        </h2>
        <button type="button" className="link small" onClick={onBack}>
          <Icon name="back" size={14} /> {m.back}
        </button>
      </div>

      {mode === 'dialogue' ? (
        <>
          <LangPicker label={m.lang} value={learnLang} onChange={(lastLang) => updateSettings({ lastLang })} />
          <label className="field">
            <span className="field-label">{m.topic}</span>
            <input value={topic} placeholder={m.topicHint} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{m.scenario}</span>
            <textarea rows={2} value={scenario} placeholder={m.scenarioHint} onChange={(e) => setScenario(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <div className="translation-langs">
            <div className="field">
              <span className="field-label">{m.from}</span>
              <Select ariaLabel={m.from} value={from} options={langOptions} onChange={(v) => (v === to ? (setTo(from), setFrom(v)) : setFrom(v))} />
            </div>
            <button
              type="button"
              className="icon-button translation-swap"
              aria-label={m.swap}
              title={m.swap}
              onClick={() => {
                setFrom(to)
                setTo(from)
              }}
            >
              <Icon name="exchange" size={16} />
            </button>
            <div className="field">
              <span className="field-label">{m.to}</span>
              <Select ariaLabel={m.to} value={to} options={langOptions} onChange={(v) => (v === from ? (setFrom(to), setTo(v)) : setTo(v))} />
            </div>
          </div>
          <label className="field">
            <span className="field-label">{m.source}</span>
            <textarea rows={3} lang={from} value={source} placeholder={m.sourceHint} onChange={(e) => setSource(e.target.value)} />
          </label>
          {!source.trim() && (
            <label className="field">
              <span className="field-label">{m.transTopic}</span>
              <input value={topic} placeholder={m.transTopicHint} onChange={(e) => setTopic(e.target.value)} />
            </label>
          )}
        </>
      )}

      <div className="field">
        {targetOptions.length > 0 && (
          <FilterPicker
            key={targetLang}
            label={m.targets}
            options={targetOptions.map((r) => ({ value: r.w.sense.id, label: m.targetLabel(r.w.lexeme.form, r.speaking, r.reading) }))}
            selected={picked}
            onChange={setPicked}
          />
        )}
      </div>
      <label className="field">
        <span className="field-label">{m.extra}</span>
        <input lang={targetLang} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </label>

      <div className="row wrap">
        <button type="button" className="primary" onClick={() => void copyPrompt()}>
          <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? m.copied : m.copy}
        </button>
        <OpenLlmButtons onCopy={copyPrompt} />
      </div>

      <label className="field">
        <span className="field-label">{m.paste}</span>
        <textarea rows={4} value={reply} placeholder={m.pasteHint} onChange={(e) => setReply(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" disabled={!reply.trim()} onClick={parse}>
          {m.parse}
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}
      {notice && <p className="muted small">{notice}</p>}

      {preview && (
        <div className="practice-preview">
          {preview.feedback.summary && (
            <section>
              <h3>{m.summary}</h3>
              <p>{preview.feedback.summary}</p>
            </section>
          )}
          {preview.feedback.level && (
            <section className="practice-level">
              <h3>{m.level}</h3>
              <p>
                <span className="pill tabular">{preview.feedback.level.cefr}</span>
                {preview.feedback.level.why && <span className="muted small">　{preview.feedback.level.why}</span>}
              </p>
            </section>
          )}
          {preview.feedback.corrections.length > 0 && (
            <section>
              <h3>{m.corrections}</h3>
              <ul className="practice-corrections">
                {preview.feedback.corrections.map((c, i) => (
                  <li key={i}>
                    <s>{c.original}</s> → <strong>{c.better}</strong>
                    {c.why && <span className="muted small">　{c.why}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {preview.items.length > 0 && (
            <section>
              <h3>{m.words}</h3>
              <ul className="practice-words">
                {preview.items.map((item, i) => {
                  const c = choices[i]
                  const usable = item.candidates.length > 0
                  return (
                    <li key={i} className={usable ? undefined : 'muted'}>
                      <label className="practice-word-head">
                        <input
                          type="checkbox"
                          className="checkbox"
                          disabled={!usable}
                          checked={!!c?.on}
                          onChange={(e) => setChoices(choices.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))}
                        />
                        <strong lang={item.lang}>{item.form}</strong>
                        <span className="badge">{m.skills[item.skill]}</span>
                        <span className={`badge verdict-${item.verdict}`}>{m.verdicts[item.verdict]}</span>
                        <span className="muted small">{usable ? m.effect(item.skill, item.verdict) : m.notInLibrary}</span>
                      </label>
                      {item.candidates.length > 1 && (
                        <Select
                          ariaLabel={m.sense}
                          className="practice-word-sense"
                          value={c?.senseId ?? item.candidates[0]}
                          options={item.candidates.map((id) => {
                            const w = graph.word(id)
                            return { value: id, label: w ? `${graph.senseNumber(id) ?? ''} ${senseGloss(graph, w, settings)}`.trim() : id }
                          })}
                          onChange={(v) => setChoices(choices.map((x, j) => (j === i ? { ...x, senseId: v } : x)))}
                        />
                      )}
                      {(item.note || item.better) && (
                        <p className="muted small">
                          {item.note}
                          {item.better && (
                            <>
                              {item.note ? '　' : ''}→ <span lang={item.lang}>{item.better}</span>
                            </>
                          )}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {preview.newWords.length > 0 && (
            <section>
              <h3>{m.newWords}</h3>
              <p className="practice-new-words">
                {preview.newWords.map((w) => (
                  <span key={`${w.lang}:${w.form}`} className="tag" lang={w.lang}>
                    {w.form}
                  </span>
                ))}
              </p>
              <button
                type="button"
                onClick={() =>
                  setAddReq({ form: preview.newWords.map((w) => w.form).join('\n'), lang: preview.newWords[0].lang, nonce: Date.now(), ai: true })
                }
              >
                <Icon name="sparkle" size={14} /> {m.addCards(preview.newWords.length)}
              </button>
            </section>
          )}
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => void apply()}>
              {busy ? m.applying : m.apply}
            </button>
          </div>
        </div>
      )}

      <AddWord
        graph={graph}
        progress={progress}
        settings={settings}
        hideTrigger
        external={addReq}
        onCardLang={(lastLang) => updateSettings({ lastLang })}
        onChange={onChange}
        onOpenWord={onOpenWord}
      />
    </div>
  )
}
