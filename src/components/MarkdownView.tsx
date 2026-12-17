import { Fragment, type ReactNode } from 'react'

/** 輕量安全的 Markdown 顯示元件（不引入外部套件、不用 dangerouslySetInnerHTML），支援標題、段落、清單、表格、分隔線、程式碼區塊與行內粗體／程式碼。 */
export function MarkdownView({ content, className = 'markdown-view' }: { content: string; className?: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      i++
      continue
    }
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push(
        <pre key={blocks.length}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      )
      continue
    }
    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={blocks.length} />)
      i++
      continue
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed)
    if (heading) {
      const level = heading[1].length
      const text = inline(heading[2])
      if (level === 1) blocks.push(<h1 key={blocks.length}>{text}</h1>)
      else if (level === 2) blocks.push(<h2 key={blocks.length}>{text}</h2>)
      else blocks.push(<h3 key={blocks.length}>{text}</h3>)
      i++
      continue
    }
    // 表格：header + separator + rows
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      const header = splitRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i].trim()))
        i++
      }
      blocks.push(
        <div key={blocks.length} className="markdown-table-wrap">
          <table>
            <thead>
              <tr>
                {header.map((cell, ci) => (
                  <th key={ci}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    // 無序清單（支援巢狀 2 空格）
    if (/^\s*[-*]\s+/.test(line)) {
      const items: { indent: number; text: string }[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const m = /^(\s*)[-*]\s+(.*)$/.exec(lines[i])!
        items.push({ indent: m[1].length, text: m[2] })
        i++
      }
      blocks.push(
        <ul key={blocks.length}>
          {items.map((item, idx) => (
            <li key={idx} className={item.indent >= 2 ? 'nested' : undefined}>
              {inline(item.text)}
            </li>
          ))}
        </ul>,
      )
      continue
    }
    // 有序清單
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i++
      }
      blocks.push(
        <ol key={blocks.length}>
          {items.map((item, idx) => (
            <li key={idx}>{inline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }
    // 一般段落
    const para: string[] = [trimmed]
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s|```|---+$|\||\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i])
    ) {
      para.push(lines[i].trim())
      i++
    }
    blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>)
  }

  return <div className={className}>{blocks}</div>
}

function splitRow(row: string): string[] {
  return row
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

function inline(text: string): ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g)
  return tokens.map((tok, i) => {
    if (!tok) return <Fragment key={i} />
    if (tok.startsWith('`') && tok.endsWith('`')) return <code key={i}>{tok.slice(1, -1)}</code>
    if (tok.startsWith('**') && tok.endsWith('**')) return <strong key={i}>{tok.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok)
    if (link && /^https?:\/\//.test(link[2])) {
      return (
        <a key={i} href={link[2]} target="_blank" rel="noreferrer">
          {link[1]}
        </a>
      )
    }
    return <Fragment key={i}>{tok}</Fragment>
  })
}
