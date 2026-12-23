import { useState } from 'react'
import { pickBalancedNeighbors, RELATION_KINDS, type ContentGraph, type Neighbor, type RelationKind } from '../../shared/graph.ts'
import type { Settings } from '../settings.ts'
import { RELATION_LABELS, UNSURE_LABEL, senseGloss, senseTitle } from '../senseLabel.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    graph: (form: string) => `${form} 的局部圖`,
    more: (n: number) => `還有 ${n} 個`,
    toggleKind: (label: string) => `切換顯示${label}`,
  },
  en: {
    graph: (form: string) => `Local graph of ${form}`,
    more: (n: number) => `${n} more`,
    toggleKind: (label: string) => `Toggle ${label}`,
  },
  id: { graph: (form: string) => `Graf lokal ${form}`, more: (n: number) => `${n} lagi`, toggleKind: (label: string) => `Tampilkan atau sembunyikan ${label}` },
  ko: { graph: (form: string) => `${form}의 국소 그래프`, more: (n: number) => `${n}개 더 있음`, toggleKind: (label: string) => `${label} 표시 전환` },
})

const SINGLE_RING_MAX = 12
/** 超過 12 個時改用交錯雙圈，最多畫 18 個；更多的依類別均衡抽樣並在右下角標「還有 N 個」，也可點圖例篩選 */
const MAX_NODES = 18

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
  const { unsure: unsureLabel } = useMessages(UNSURE_LABEL)
  const [filter, setFilter] = useState<{ senseId: string; off: RelationKind[] }>({ senseId, off: [] })
  const center = graph.word(senseId)
  if (!center) return null
  const mono = center.lexeme.lang === settings.systemLang
  const all = graph
    .neighbors(senseId)
    .filter((n) => n.kind !== 'translation' || (!mono && n.lexeme.lang === settings.systemLang))
    .sort((a, b) => RELATION_KINDS.indexOf(a.kind) - RELATION_KINDS.indexOf(b.kind))
  if (!all.length) return null

  const off = filter.senseId === senseId ? filter.off : []
  const offSet = new Set(off)
  const kinds = RELATION_KINDS.filter((k) => all.some((n) => n.kind === k))
  const countByKind = new Map(kinds.map((k) => [k, all.filter((n) => n.kind === k).length]))
  const visible = all.filter((n) => !offSet.has(n.kind))
  const shown = pickBalancedNeighbors(visible, MAX_NODES)
  const hidden = visible.length - shown.length

  const toggleKind = (kind: RelationKind) => {
    setFilter((prev) => {
      const cur = prev.senseId === senseId ? prev.off : []
      const next = cur.includes(kind) ? cur.filter((k) => k !== kind) : [...cur, kind]
      return { senseId, off: next }
    })
  }

  // 一兩個鄰居時左右排開、圖矮一點；3–12 個單圈；超過 12 個改為交錯雙圈（內外圈錯開避免疊字）
  const flat = shown.length <= 2
  const doubleRing = shown.length > SINGLE_RING_MAX
  const W = doubleRing ? 600 : 560
  const H = flat ? 110 : doubleRing ? 340 : 280
  const CY = H / 2
  const RX = 205
  const RY = 100
  // 只有一個鄰居時，中心與鄰居一起置中
  const CX = shown.length === 1 ? W / 2 - RX / 2 : W / 2
  const position = (i: number) => {
    const angle = (flat ? 0 : -Math.PI / 2) + (2 * Math.PI * i) / Math.max(1, shown.length)
    const rx = doubleRing ? (i % 2 === 0 ? 232 : 150) : RX
    const ry = doubleRing ? (i % 2 === 0 ? 132 : 84) : RY
    return { x: CX + rx * Math.cos(angle), y: CY + ry * Math.sin(angle) }
  }

  const node = (n: Neighbor, i: number) => {
    const { x, y } = position(i)
    const unsure = !!graph.unsureWord(n.lexeme.id)
    const gloss = unsure ? unsureLabel : short(senseGloss(graph, n, settings), 14)
    const label = `${rel[n.kind]}: ${senseTitle(graph, n)}${gloss ? ` (${gloss})` : ''}`
    const go = onNavigate ? () => onNavigate(n.sense.id) : undefined
    return (
      <g
        key={`${n.kind}:${n.sense.id}`}
        className={`lg-node ${n.kind}${unsure ? ' unsure' : ''}${go ? ' clickable' : ''}`}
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
      <svg className={doubleRing ? 'double-ring' : undefined} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={m.graph(senseTitle(graph, center))}>
        {shown.map((n, i) => {
          const { x, y } = position(i)
          return <line key={`${n.kind}:${n.sense.id}`} className={`lg-edge ${n.kind}${graph.unsureWord(n.lexeme.id) ? ' unsure' : ''}`} x1={CX} y1={CY} x2={x} y2={y} />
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
        {kinds.map((k) => {
          const active = !offSet.has(k)
          return (
            <button
              key={k}
              type="button"
              className={`lg-key ${k}${active ? '' : ' is-off'}`}
              aria-pressed={active}
              aria-label={m.toggleKind(rel[k])}
              onClick={() => toggleKind(k)}
            >
              <span>{rel[k]}</span>
              <span className="lg-key-count">{countByKind.get(k)}</span>
            </button>
          )
        })}
      </figcaption>
    </figure>
  )
}
