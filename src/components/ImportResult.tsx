import type { Importer } from '../importer.ts'
import { KIND_LABELS } from '../importer.ts'
import { IssueList } from './IssueList.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { conflicts: (n: number) => `衝突（${n}）`, keep: '保留現有', take: '使用匯入', confirm: '確認匯入', cancel: '取消' },
  en: { conflicts: (n: number) => `Conflicts (${n})`, keep: 'Keep current', take: 'Use imported', confirm: 'Confirm import', cancel: 'Cancel' },
  id: { conflicts: (n: number) => `Konflik (${n})`, keep: 'Pertahankan yang ada', take: 'Gunakan yang diimpor', confirm: 'Konfirmasi impor', cancel: 'Batal' },
  ko: { conflicts: (n: number) => `충돌 (${n})`, keep: '기존 항목 유지', take: '가져온 항목 사용', confirm: '가져오기 확인', cancel: '취소' },
})

/** 匯入結果：狀態訊息、驗證錯誤與衝突選擇。 */
export function ImportResult({ importer }: { importer: Importer }) {
  const m = useMessages(M)
  const kinds = useMessages(KIND_LABELS)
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
          <h3>{m.conflicts(pending.report.conflicts.length)}</h3>
          <ul>
            {pending.report.conflicts.map((c) => {
              const key = `${c.kind}:${c.key}`
              const choice = resolutions[key] ?? 'existing'
              return (
                <li key={key} className="conflict">
                  <p>
                    {kinds[c.kind]} <code>{c.key}</code>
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
                        {side === 'existing' ? m.keep : m.take}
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
              {m.confirm}
            </button>
            <button onClick={cancel}>{m.cancel}</button>
          </div>
        </div>
      )}
    </>
  )
}
