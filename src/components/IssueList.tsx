import type { ValidationIssue } from '../../shared/exchange.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import { localizeText } from '../../shared/issueText.ts'

const M = defineMessages({
  'zh-Hant': { more: (n: number) => `還有 ${n} 個問題未顯示` },
  en: { more: (n: number) => `${n} more problem${n === 1 ? '' : 's'} not shown` },
  id: { more: (n: number) => `${n} masalah lainnya tidak ditampilkan` },
  ko: { more: (n: number) => `문제 ${n}개가 더 있습니다` },
})

const MAX_SHOWN = 50

export function IssueList({ issues }: { issues: ValidationIssue[] }) {
  const m = useMessages(M)
  const lang = useUiLang()
  if (!issues.length) return null
  return (
    <ul className="issues">
      {issues.slice(0, MAX_SHOWN).map((issue, i) => (
        <li key={i}>
          <code>{localizeText(issue.path, lang)}</code> {localizeText(issue.message, lang)}
        </li>
      ))}
      {issues.length > MAX_SHOWN && <li className="muted">{m.more(issues.length - MAX_SHOWN)}</li>}
    </ul>
  )
}
