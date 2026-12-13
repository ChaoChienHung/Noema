import { definitionIn, type ContentGraph, type Neighbor, type WordSense } from '../../shared/graph.ts'
import { languageName, LANGUAGES, LANG_DATA_LABELS } from '../../shared/languages.ts'
import type { Concept } from '../../shared/model.ts'
import { conceptLabel, conceptSubtitle, meaningLabel } from '../conceptLabel.ts'
import { isMonolingual, type Settings } from '../settings.ts'

const REGISTER_LABELS = { formal: '正式', neutral: '中性', informal: '口語' } as const

const NEIGHBOR_GROUPS: { relation: Neighbor['relation']; label: string }[] = [
  { relation: 'is_a', label: '屬於' },
  { relation: 'is_a_inverse', label: '細分為' },
  { relation: 'part_of', label: '是…的一部分' },
  { relation: 'part_of_inverse', label: '包含' },
  { relation: 'opposite_of', label: '反義' },
  { relation: 'contrasts_with', label: '容易搞混' },
  { relation: 'relates_to', label: '相關' },
]

interface Props {
  graph: ContentGraph
  concept: Concept
  settings: Settings
  /** 提供時，相關概念可以點擊跳轉 */
  onNavigate?: (conceptId: string) => void
}

/** 以一個概念為中心、往外一層的局部視圖。 */
export function ConceptDetail({ graph, concept, settings, onNavigate }: Props) {
  const mono = isMonolingual(settings)
  const learnWords = graph.wordsFor(concept.id, settings.learnLang)
  const systemWords = mono ? [] : graph.wordsFor(concept.id, settings.systemLang)
  const otherLangs = LANGUAGES.map((l) => l.code).filter((l) => l !== settings.learnLang && l !== settings.systemLang)
  const splitLangs = mono ? [settings.learnLang] : [settings.learnLang, settings.systemLang]
  const split = graph.split(concept.id, splitLangs)
  const neighbors = graph.neighbors(concept.id)

  const conceptLink = (c: Concept, text = conceptLabel(graph, c, settings)) =>
    onNavigate ? (
      <button className="link" onClick={() => onNavigate(c.id)} title={c.gloss}>
        {text}
      </button>
    ) : (
      <span title={c.gloss}>{text}</span>
    )

  return (
    <div className="concept-detail">
      <section className="detail-section" lang={settings.learnLang}>
        <h3 className="section-title">{languageName(settings.learnLang)}</h3>
        {learnWords.length === 0 ? (
          <p className="muted">這個概念在 {languageName(settings.learnLang)} 還沒有詞。</p>
        ) : (
          <ul className="lexemes">
            {learnWords.map((w) => (
              <WordItem key={w.sense.id} word={w} graph={graph} concept={concept} settings={settings} conceptLink={conceptLink} />
            ))}
          </ul>
        )}
      </section>

      {systemWords.length > 0 && (
        <section className="detail-section" lang={settings.systemLang}>
          <h3 className="section-title">{languageName(settings.systemLang)}</h3>
          <p className="translation-words">
            {systemWords.map((w, i) => (
              <span key={w.sense.id}>
                {i > 0 && ' / '}
                <span className="form-small">{w.lexeme.form}</span>
                {w.sense.note && <span className="muted">（{w.sense.note}）</span>}
              </span>
            ))}
          </p>
        </section>
      )}

      {split.length > 0 && (
        <section className="detail-section">
          <h3 className="section-title">細分</h3>
          <table className="split-table">
            <thead>
              <tr>
                <th />
                {splitLangs.map((l) => (
                  <th key={l}>{languageName(l)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {split.map((row) => (
                <tr key={row.concept.id}>
                  <td>{conceptLink(row.concept, meaningLabel(graph, row.concept, settings))}</td>
                  {splitLangs.map((l) => (
                    <td key={l} lang={l}>
                      {row.words[l].map((x) => x.form).join(' / ') || <span className="muted">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {neighbors.length > 0 && (
        <section className="detail-section">
          <h3 className="section-title">相關概念</h3>
          <dl className="neighbors">
            {NEIGHBOR_GROUPS.map((g) => {
              const items = neighbors.filter((n) => n.relation === g.relation)
              if (!items.length) return null
              return (
                <div key={g.relation}>
                  <dt>{g.label}</dt>
                  <dd>
                    {items.map((n) => (
                      <span key={n.concept.id} className={`chip relation-${g.relation}`}>
                        {conceptLink(n.concept)}
                        {conceptSubtitle(graph, n.concept, settings) && (
                          <span className="chip-note">{conceptSubtitle(graph, n.concept, settings)}</span>
                        )}
                      </span>
                    ))}
                  </dd>
                </div>
              )
            })}
          </dl>
        </section>
      )}

      {otherLangs.some((l) => graph.wordsFor(concept.id, l).length) && (
        <details className="detail-section other-langs">
          <summary className="muted">其他語言</summary>
          {otherLangs.map((l) => {
            const words = graph.wordsFor(concept.id, l)
            if (!words.length) return null
            return (
              <p key={l} lang={l}>
                <span className="muted">{languageName(l)}：</span>
                {words.map((w) => w.lexeme.form).join(' / ')}
              </p>
            )
          })}
        </details>
      )}
    </div>
  )
}

function WordItem({
  word,
  graph,
  concept,
  settings,
  conceptLink,
}: {
  word: WordSense
  graph: ContentGraph
  concept: Concept
  settings: Settings
  conceptLink: (c: Concept, text?: string) => React.ReactNode
}) {
  const { lexeme, sense } = word
  // 定義用系統語言（母語）顯示；詞本身語言的定義有的話放在下面當參考
  const systemDefinition = definitionIn(word, settings.systemLang)
  const ownDefinition = lexeme.lang !== settings.systemLang ? sense.definition : undefined
  const mono = isMonolingual(settings)
  const others = graph.otherMeanings(lexeme.id, concept.id)
  const antonyms = graph.antonyms(lexeme.id)
  return (
    <li className="word">
      <div className="word-head">
        <span className="form">{lexeme.form}</span>
        {lexeme.pronunciation && <span className="pron">{lexeme.pronunciation}</span>}
        {Object.entries(lexeme.langData ?? {}).map(([key, value]) =>
          key in LANG_DATA_LABELS && typeof value === 'string' ? (
            <span key={key} className="badge">
              {LANG_DATA_LABELS[key]} {value}
            </span>
          ) : null,
        )}
        {sense.register && <span className="badge">{REGISTER_LABELS[sense.register]}</span>}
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
      {(others.length > 0 || antonyms.length > 0) && (
        <p className="word-links">
          {others.length > 0 && (
            <span>
              也表示：
              {others.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && '、'}
                  {conceptLink(c, meaningLabel(graph, c, settings))}
                </span>
              ))}
            </span>
          )}
          {antonyms.length > 0 && (
            <span className="relation antonym">反義：{antonyms.map((a) => a.form).join('、')}</span>
          )}
        </p>
      )}
    </li>
  )
}
