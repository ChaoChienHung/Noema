/** 產出筆記清單列顯示用的單行純文字摘要（去掉常見 Markdown 符號）。 */
export function markdownPreview(source: string, maxLen = 120): string {
  const plain = source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > maxLen ? `${plain.slice(0, maxLen).trimEnd()}…` : plain
}

/** 沒填標題時，用內容第一行有字的那行當標題 */
export function titleFromContent(content: string): string {
  for (const line of content.split('\n')) {
    const text = line.trim().startsWith('```') ? '' : markdownPreview(line, 60)
    if (/[\p{L}\p{N}]/u.test(text)) return text
  }
  return content.trim().slice(0, 60)
}
