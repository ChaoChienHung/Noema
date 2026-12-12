import type { Importer } from '../importer.ts'
import { KIND_LABELS } from '../importer.ts'
import { IssueList } from './IssueList.tsx'

/** 匯入結果：狀態訊息、驗證錯誤與衝突選擇。 */
export function ImportResult({ importer }: { importer: Importer }) {
  const { pending, resolutions, setResolutions, issues, message, commit, cancel } = importer
  return (
    <>
      {message && (
        <p className="message" role="status">
          {message}
        </p>
      )}
      <IssueList issues={issues} />

      {pending && (
        <div className="conflicts">
          <h3>衝突（{pending.report.conflicts.length}）</h3>
          <ul>
            {pending.report.conflicts.map((c) => {
              const key = `${c.kind}:${c.key}`
              const choice = resolutions[key] ?? 'existing'
              return (
                <li key={key} className="conflict">
                  <p>
                    {KIND_LABELS[c.kind]} <code>{c.key}</code>
                  </p>
                  <div className="conflict-sides">
                    {(['existing', 'incoming'] as const).map((side) => (
                      <label key={side} className={choice === side ? 'side chosen' : 'side'}>
                        <input
                          type="radio"
                          name={key}
                          checked={choice === side}
                          onChange={() => setResolutions({ ...resolutions, [key]: side })}
                        />
                        {side === 'existing' ? '保留現有' : '使用匯入'}
                        <pre>{JSON.stringify(side === 'existing' ? c.existing : c.incoming, null, 2)}</pre>
                      </label>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="row">
            <button className="primary" onClick={() => void commit(pending.file, resolutions)}>
              確認匯入
            </button>
            <button onClick={cancel}>取消</button>
          </div>
        </div>
      )}
    </>
  )
}
