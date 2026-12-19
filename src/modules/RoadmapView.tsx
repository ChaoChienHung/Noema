import { useMemo, useState } from 'react'
import { questionExercise, questionSupportsSystemLang, splitHighlights, stripHighlights, symbolExercise, type Exercise } from '../../shared/exercise.ts'
import { ContentGraph } from '../../shared/graph.ts'
import { READING_LABELS, languageName } from '../../shared/languages.ts'
import type { LangSymbol, LessonBlock, Story } from '../../shared/model.ts'
import { buildRoadmap, localize, storiesFor, type RoadmapEpisode } from '../../shared/roadmap.ts'
import type { VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { PracticeSession } from '../components/PracticeSession.tsx'
import { QuestionCoach } from '../components/QuestionCoach.tsx'
import { Select } from '../components/Select.tsx'
import type { Settings } from '../settings.ts'

/** 學習路線（先鎖住）用上次選的語言；和系統語言相同時是單語，不顯示翻譯。 */
const routeLang = (s: Settings) => s.lastLang
const isMonolingual = (s: Settings) => s.systemLang === routeLang(s)
import { canSpeak, speak } from '../speech.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    empty: (lang: string) => `還沒有 ${lang} 的學習路線`,
    emptyHint: (lang: string) => `加入 ${lang} 的學習路線，就能從故事的第一集開始。`,
    pickPack: '挑選內容包',
    contents: '目錄',
    story: '故事',
    progress: (lang: string, done: number, total: number) => `${lang} · 完成 ${done} / ${total} 集`,
    scriptOnly: '只有劇本',
    practicing: (n: number, title: string) => `第 ${n} 集 · ${title} · 練習`,
    next: (title: string) => `下一集：${title}`,
    goReview: '去複習',
    backToEpisode: '回到這一集',
    episode: (n: number) => `第 ${n} 集`,
    readAloud: '朗讀台詞',
    translation: '翻譯',
    missingLines: (n: number, lang: string) => `這一集有 ${n} 句台詞還沒有 ${lang} 版本，先顯示原文。`,
    play: (text: string) => `播放：${text}`,
    playTitle: '播放',
    learn: '這一集學什麼',
    noLesson: (lang: string) => `這一集在 ${lang} 版還沒有課程，可以先讀劇本、往下一集走。`,
    blocker: '前面還有沒練完的一集：',
    blockerAfter: '。這一集仍然可以先讀、先練。',
    again: '再練一次',
    yourTurn: '換你上場',
    sounds: (n: number) => `${n} 個音`,
    and: '、',
    questions: (n: number) => `${n} 題`,
    retry: '，答錯的會再出一次。',
    start: '開始練習',
    episodeSounds: '這一集的音',
  },
  en: {
    empty: (lang: string) => `No ${lang} learning route yet`,
    emptyHint: (lang: string) => `Add the learning route for ${lang} to start from the story's first episode.`,
    pickPack: 'Choose a content pack',
    contents: 'Contents',
    story: 'Story',
    progress: (lang: string, done: number, total: number) => `${lang} · ${done} / ${total} episodes done`,
    scriptOnly: 'Script only',
    practicing: (n: number, title: string) => `Episode ${n} · ${title} · Practice`,
    next: (title: string) => `Next: ${title}`,
    goReview: 'Go to review',
    backToEpisode: 'Back to this episode',
    episode: (n: number) => `Episode ${n}`,
    readAloud: 'Read lines aloud',
    translation: 'Translation',
    missingLines: (n: number, lang: string) => `${n} line${n === 1 ? '' : 's'} in this episode ${n === 1 ? 'has' : 'have'} no ${lang} version yet; showing the original.`,
    play: (text: string) => `Play: ${text}`,
    playTitle: 'Play',
    learn: 'In this episode',
    noLesson: (lang: string) => `This episode has no ${lang} lesson yet. Read the script and move on.`,
    blocker: 'An earlier episode is not finished: ',
    blockerAfter: '. You can still read and practice this one.',
    again: 'Practice again',
    yourTurn: 'Your turn',
    sounds: (n: number) => `${n} sound${n === 1 ? '' : 's'}`,
    and: ', ',
    questions: (n: number) => `${n} question${n === 1 ? '' : 's'}`,
    retry: '; wrong answers come back once more.',
    start: 'Start practice',
    episodeSounds: 'Sounds in this episode',
  },
})

interface Props {
  snapshot: VaultSnapshot
  settings: Settings
  onChange: () => Promise<void>
  onOpenPacks: () => void
  onOpenReview: () => void
}

/**
 * 學習路線：左邊是故事的目錄（章 → 集），右邊像讀小說一樣讀選中的那一集：
 * 旁白用系統語言、台詞用學習語言，讀完看這一集的文法說明，最後做練習。
 * 練過的內容進 SRS，到「複習」用不同題型複習。
 */
export function RoadmapView({ snapshot, settings, onChange, onOpenPacks, onOpenReview }: Props) {
  const m = useMessages(M)
  const { systemLang } = settings
  const learnLang = routeLang(settings)
  const stories = useMemo(() => storiesFor(snapshot.content, learnLang), [snapshot, learnLang])
  const [storyId, setStoryId] = useState<string>()
  const story = stories.find((s) => s.id === storyId) ?? stories[0]
  const graph = useMemo(() => new ContentGraph(snapshot.content), [snapshot.content])
  const roadmap = useMemo(
    () => (story ? buildRoadmap(story, snapshot.content, snapshot.progress, learnLang) : undefined),
    [story, snapshot, learnLang],
  )
  const [chosenId, setChosenId] = useState<string>()
  const [practicing, setPracticing] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const selected =
    roadmap &&
    (roadmap.episodes.find((u) => u.episode.id === chosenId) ?? roadmap.next ?? roadmap.episodes[0])

  if (!roadmap || !selected) {
    return (
      <div className="empty-state">
        <span className="empty-icon">
          <Icon name="route" size={28} />
        </span>
        <h2>{m.empty(languageName(learnLang))}</h2>
        <p className="muted">{m.emptyHint(languageName(learnLang))}</p>
        <button className="primary" onClick={onOpenPacks}>
          {m.pickPack}
        </button>
      </div>
    )
  }

  const following = roadmap.episodes[selected.number]
  const practiceable = roadmap.episodes.filter((u) => u.total > 0)
  const done = practiceable.filter((u) => u.status === 'done').length
  const title = (u: RoadmapEpisode) => localize(u.episode.title, systemLang)

  function open(episode: RoadmapEpisode) {
    setChosenId(episode.episode.id)
    setPracticing(false)
    setMobileOpen(true)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className={mobileOpen ? 'roadmap has-selection' : 'roadmap'}>
      <aside className="route" aria-label={m.contents}>
        <div className="route-head">
          {stories.length > 1 ? (
            <Select
              value={roadmap.story.id}
              options={stories.map((st) => ({ value: st.id, label: localize(st.title, systemLang) }))}
              ariaLabel={m.story}
              onChange={(v) => {
                setStoryId(v)
                setChosenId(undefined)
                setPracticing(false)
              }}
            />
          ) : (
            <p className="route-title">{localize(roadmap.story.title, systemLang)}</p>
          )}
          <p className="muted small">
            {m.progress(languageName(learnLang), done, practiceable.length)}
          </p>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${practiceable.length ? Math.round((done / practiceable.length) * 100) : 0}%` }}
            />
          </div>
        </div>
        {roadmap.chapters.map(({ chapter, episodes }) => (
          <section key={chapter.id} className="route-stage">
            <h3 className="route-stage-title">{localize(chapter.title, systemLang)}</h3>
            <ol className="route-list">
              {episodes.map((u) => (
                <li key={u.episode.id}>
                  <button
                    className={`route-item ${u.status}${u === selected ? ' active' : ''}${u.total === 0 ? ' draft' : ''}`}
                    aria-current={u === selected ? 'step' : undefined}
                    onClick={() => open(u)}
                  >
                    <span className="route-marker" aria-hidden="true">
                      {u.status === 'done' ? (
                        <Icon name="check" size={14} />
                      ) : u.status === 'locked' ? (
                        <Icon name="lock" size={13} />
                      ) : (
                        u.number
                      )}
                    </span>
                    <span className="route-text">
                      <span className="route-scene">{title(u)}</span>
                      <span className="route-topic">{u.lesson?.topic ?? m.scriptOnly}</span>
                    </span>
                    <span className="route-count">{u.total ? `${u.practiced}/${u.total}` : ''}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </aside>

      <section className="scene" aria-live="polite">
        <button className="back-button" onClick={() => setMobileOpen(false)}>
          <Icon name="back" size={16} />
          {m.contents}
        </button>
        {practicing ? (
          <>
            <p className="scene-kicker">
              {m.practicing(selected.number, title(selected))}
            </p>
            <PracticeSession
              key={selected.episode.id}
              exercises={episodeExercises(selected, snapshot.content.symbols, graph, systemLang)}
              anchor={settings.reviewAnchor}
              onFinish={onChange}
              coach={(ex, outcome) => {
                const question = graph.content.questions.find((q) => q.id === ex.itemId)
                return question ? (
                  <QuestionCoach
                    graph={graph}
                    settings={settings}
                    question={question}
                    passage={graph.content.passages.find((p) => p.id === question.passageId)}
                    userAnswer={outcome.userAnswer}
                    correct={outcome.correct}
                    onSaved={onChange}
                  />
                ) : null
              }}
              onQuit={() => {
                // 中途離開也要重新載入：已作答的題目已經寫進進度
                setPracticing(false)
                void onChange()
              }}
              finishActions={
                <>
                  {following && (
                    <button className="primary" onClick={() => open(following)}>
                      {m.next(title(following))}
                      <Icon name="arrowRight" size={16} />
                    </button>
                  )}
                  <button onClick={onOpenReview}>{m.goReview}</button>
                  <button onClick={() => setPracticing(false)}>{m.backToEpisode}</button>
                </>
              }
            />
          </>
        ) : (
          <SceneDetail
            entry={selected}
            story={roadmap.story}
            settings={settings}
            blocker={roadmap.episodes.find((u) => u.number < selected.number && u.total > 0 && u.status !== 'done')}
            onOpen={open}
            onPractice={() => {
              // 固定在這一集：練完重新載入後，「下一個該學的」會換成下一集
              setChosenId(selected.episode.id)
              setPracticing(true)
              window.scrollTo({ top: 0 })
            }}
          />
        )}
      </section>
    </div>
  )
}

function episodeExercises(u: RoadmapEpisode, pool: readonly LangSymbol[], graph: ContentGraph, systemLang: string): Exercise[] {
  return [
    ...u.symbols.map((s) => symbolExercise(s, pool, 0, systemLang)).filter((e): e is Exercise => e !== undefined),
    ...u.questions.filter((q) => questionSupportsSystemLang(q, systemLang)).map((q) => questionExercise(q, { graph, systemLang })),
  ]
}

function SceneDetail({
  entry: u,
  story,
  settings,
  blocker,
  onOpen,
  onPractice,
}: {
  entry: RoadmapEpisode
  story: Story
  settings: Settings
  blocker?: RoadmapEpisode
  onOpen: (u: RoadmapEpisode) => void
  onPractice: () => void
}) {
  const m = useMessages(M)
  const { systemLang } = settings
  const learnLang = routeLang(settings)
  const mono = isMonolingual(settings)
  const [showTranslation, setShowTranslation] = useState(true)
  const firstInChapter = u.chapter.episodes[0].id === u.episode.id
  const lines = u.episode.script.filter((l) => l.type === 'line')
  const missingLines = lines.filter((l) => !l.text[learnLang]).length
  const characters = new Map(story.characters.map((c) => [c.id, c]))
  const spoken = lines.flatMap((l) => (l.text[learnLang] ? [stripHighlights(l.text[learnLang])] : []))

  return (
    <article className="scene-body">
      {firstInChapter && (
        <div className="chapter-opening">
          <p className="chapter-title">{localize(u.chapter.title, systemLang)}</p>
          {u.chapter.summary && <p className="muted">{localize(u.chapter.summary, systemLang)}</p>}
        </div>
      )}
      <header className="scene-header">
        <p className="scene-kicker">{m.episode(u.number)}</p>
        <h2>{localize(u.episode.title, systemLang)}</h2>
        {u.episode.setting && <p className="scene-setting">{localize(u.episode.setting, systemLang)}</p>}
      </header>

      <div className="reader-tools">
        {canSpeak() && spoken.length > 0 && (
          <button className="pill" onClick={() => speak(spoken.join(' '), learnLang)}>
            <Icon name="volume" size={15} />
            {m.readAloud}
          </button>
        )}
        {!mono && (
          <button
            className={showTranslation ? 'pill active' : 'pill'}
            aria-pressed={showTranslation}
            onClick={() => setShowTranslation((v) => !v)}
          >
            {m.translation}
          </button>
        )}
      </div>

      {missingLines > 0 && (
        <p className="notice">{m.missingLines(missingLines, languageName(learnLang))}</p>
      )}

      <div className="story-text">
        {u.episode.script.map((line, i) => {
          if (line.type === 'narration') {
            return (
              <p key={i} className="narration">
                {localize(line.text, systemLang)}
              </p>
            )
          }
          const target = line.text[learnLang]
          const translation = mono ? undefined : line.text[systemLang]
          const name = localize(characters.get(line.speaker)?.name, systemLang) || line.speaker
          return (
            <div key={i} className="story-line">
              <p className="story-speaker">{name}</p>
              {target ? (
                <p className="story-speech" lang={learnLang}>
                  <Highlighted text={target} />
                  {canSpeak() && (
                    <button
                      className="icon-button line-play"
                      aria-label={m.play(stripHighlights(target))}
                      title={m.playTitle}
                      onClick={() => speak(stripHighlights(target), learnLang)}
                    >
                      <Icon name="volume" size={14} />
                    </button>
                  )}
                </p>
              ) : (
                <p className="story-speech missing">{stripHighlights(localize(line.text, systemLang))}</p>
              )}
              {target && translation && showTranslation && (
                <p className="story-translation">{stripHighlights(translation)}</p>
              )}
            </div>
          )
        })}
      </div>

      {u.lesson ? (
        <section className="lesson">
          <header className="lesson-head">
            <p className="scene-kicker">{m.learn}</p>
            <h3>{u.lesson.topic}</h3>
            {u.lesson.summary && <p className="muted">{u.lesson.summary}</p>}
          </header>
          {u.lesson.blocks.map((block, i) => (
            <LessonBlockView key={i} block={block} lang={learnLang} settings={settings} />
          ))}
          {u.symbols.length > 0 && <SymbolGrid symbols={u.symbols} />}
        </section>
      ) : (
        <p className="notice">{m.noLesson(languageName(learnLang))}</p>
      )}

      {blocker && (
        <p className="notice">
          <Icon name="lock" size={14} />
          {m.blocker}
          <button className="link" onClick={() => onOpen(blocker)}>
            {localize(blocker.episode.title, systemLang)}
          </button>
          {m.blockerAfter}
        </p>
      )}

      {u.total > 0 && (
        <footer className="scene-footer">
          <div>
            <p className="scene-footer-title">{u.status === 'done' ? m.again : m.yourTurn}</p>
            <p className="muted small">
              {u.symbols.length > 0 && m.sounds(u.symbols.length)}
              {u.symbols.length > 0 && u.questions.length > 0 && m.and}
              {u.questions.length > 0 && m.questions(u.questions.length)}
              {m.retry}
            </p>
          </div>
          <button className="primary" onClick={onPractice}>
            {m.start}
            <Icon name="arrowRight" size={16} />
          </button>
        </footer>
      )}
    </article>
  )
}

function Highlighted({ text }: { text: string }) {
  return (
    <>
      {splitHighlights(text).map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
    </>
  )
}

function LessonBlockView({ block, lang, settings }: { block: LessonBlock; lang: string; settings: Settings }) {
  const translate = (t?: Record<string, string>) => (isMonolingual(settings) ? undefined : t?.[settings.systemLang])
  switch (block.type) {
    case 'text':
      return <p className="lesson-text">{block.text}</p>
    case 'tip':
      return <p className="sense-note">{block.text}</p>
    case 'table':
      return (
        <div className="table-wrap">
          <table className="split-table">
            <thead>
              <tr>
                {block.headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'examples':
      return (
        <ul className="lesson-examples">
          {block.items.map((ex, i) => {
            const translation = translate(ex.translations)
            return (
              <li key={i} className="example">
                <span lang={lang}>{ex.text}</span>
                {translation && <span className="example-translation">{translation}</span>}
              </li>
            )
          })}
        </ul>
      )
  }
}

function SymbolGrid({ symbols }: { symbols: LangSymbol[] }) {
  const m = useMessages(M)
  const readings: Readonly<Record<string, string>> = useMessages(READING_LABELS)
  return (
    <section className="symbol-grid" aria-label={m.episodeSounds}>
      {symbols.map((s) => {
        const ex = s.examples[0]
        const reading = Object.entries(s.readings)[0]
        return (
          <button
            key={s.id}
            className="symbol-tile"
            title={s.note}
            disabled={!canSpeak() || !ex}
            onClick={() => ex && speak(ex.text, s.lang)}
          >
            <span className="symbol-glyph" lang={s.lang}>
              {s.symbol}
            </span>
            {reading && (
              <span className="symbol-reading">
                {readings[reading[0]] ?? reading[0]} {reading[1]}
              </span>
            )}
            {ex && (
              <span className="symbol-example" lang={s.lang}>
                {ex.text}
                {ex.reading && <span className="pron"> {ex.reading}</span>}
              </span>
            )}
          </button>
        )
      })}
    </section>
  )
}
