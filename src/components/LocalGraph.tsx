import { RELATION_KINDS, type ContentGraph, type Neighbor } from '../../shared/graph.ts'
import type { Settings } from '../settings.ts'
import { RELATION_LABELS, senseGloss, senseTitle } from '../senseLabel.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { graph: (form: string) => `${form} 的局部圖`, more: (n: number) => `還有 ${n} 個` },
  en: { graph: (form: string) => `Local graph of ${form}`, more: (n: number) => `${n} more` },
})

const W = 560
const RX = 205
const RY = 100
/** 一張圖最多畫幾個鄰居；更多的列在圖下方的關係清單裡，圖上只標「還有 N 個」 */
const MAX_NODES = 12

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

interface Props {
  graph: ContentGraph
  senseId: string
  settings: Settings
  /** 提供時，鄰居可以點擊跳轉到那個詞義 */
  onNavigate?: (senseId: string) => void
}

/**
 * 以一個詞義為中心、往外一層的局部圖。不建全局圖：上萬個詞放在一起既不好看也不好用。
 * 翻譯只畫連到系統語言的詞；詞本身就是系統語言時不畫翻譯（單語看每張卡）。
 */
export function LocalGraph({ graph, senseId, settings, onNavigate }: Props) {
  const m = useMessages(M)
  const rel = useMessages(RELATION_LABELS)
  const center = graph.word(senseId)
  if (!center) return null
  const mono = center.lexeme.lang === settings.systemLang
  const all = graph
    .neighbors(senseId)
    .filter((n) => n.kind !== 'translation' || (!mono && n.lexeme.lang === settings.systemLang))
    .sort((a, b) => RELATION_KINDS.indexOf(a.kind) - RELATION_KINDS.indexOf(b.kind))
  if (!all.length) return null
  const shown = all.slice(0, MAX_NODES)
  const hidden = all.length - shown.length
  const kinds = RELATION_KINDS.filter((k) => all.some((n) => n.kind === k))

  // 一兩個鄰居時左右排開、圖矮一點；更多時繞一圈
  const flat = shown.length <= 2
  const H = flat ? 110 : 280
  const CY = H / 2
  // 只有一個鄰居時，中心與鄰居一起置中
  const CX = shown.length === 1 ? W / 2 - RX / 2 : W / 2
  const position = (i: number) => {
    const angle = (flat ? 0 : -Math.PI / 2) + (2 * Math.PI * i) / shown.length
    return { x: CX + RX * Math.cos(angle), y: CY + RY * Math.sin(angle) }
  }

  const node = (n: Neighbor, i: number) => {
    const { x, y } = position(i)
    const gloss = short(senseGloss(graph, n, settings), 14)
    const label = `${rel[n.kind]}: ${senseTitle(graph, n)}${gloss ? ` (${gloss})` : ''}`
    const go = onNavigate ? () => onNavigate(n.sense.id) : undefined
    return (
      <g
        key={n.sense.id}
        className={`lg-node ${n.kind}${go ? ' clickable' : ''}`}
        transform={`translate(${x} ${y})`}
        role={go ? 'button' : undefined}
        tabIndex={go ? 0 : undefined}
        aria-label={label}
        onClick={go}
        onKeyDown={
          go
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  go()
                }
              }
            : undefined
        }
      >
        <title>{label}</title>
        <circle r={6} />
        <text className="lg-form" y={-12} lang={n.lexeme.lang}>
          {short(senseTitle(graph, n), 12)}
        </text>
        {gloss && (
          <text className="lg-gloss" y={20} lang={settings.systemLang}>
            {gloss}
          </text>
        )}
      </g>
    )
  }

  return (
    <figure className="local-graph">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={m.graph(senseTitle(graph, center))}>
        {shown.map((n, i) => {
          const { x, y } = position(i)
          return <line key={n.sense.id} className={`lg-edge ${n.kind}`} x1={CX} y1={CY} x2={x} y2={y} />
        })}
        <g className="lg-center" transform={`translate(${CX} ${CY})`}>
          <circle r={9} />
          <text className="lg-form" y={-16} lang={center.lexeme.lang}>
            {short(senseTitle(graph, center), 14)}
          </text>
        </g>
        {shown.map(node)}
        {hidden > 0 && (
          <text className="lg-more" x={W - 8} y={H - 8}>
            {m.more(hidden)}
          </text>
        )}
      </svg>
      <figcaption className="lg-legend">
        {kinds.map((k) => (
          <span key={k} className={`lg-key ${k}`}>
            {rel[k]}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}
