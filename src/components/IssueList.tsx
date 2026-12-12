import type { ValidationIssue } from '../../shared/exchange.ts'

const MAX_SHOWN = 50

export function IssueList({ issues }: { issues: ValidationIssue[] }) {
  if (!issues.length) return null
  return (
    <ul className="issues">
      {issues.slice(0, MAX_SHOWN).map((issue, i) => (
        <li key={i}>
          <code>{issue.path}</code> {issue.message}
        </li>
      ))}
      {issues.length > MAX_SHOWN && <li className="muted">還有 {issues.length - MAX_SHOWN} 個問題未顯示</li>}
    </ul>
  )
}
