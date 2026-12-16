import { useState } from 'react'
import { canApply } from '../../shared/applyFinding.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { QuarantinedFile, ReviewFinding, ReviewReport } from '../../shared/model.ts'
import { validateVaultFile } from '../../shared/vaultFiles.ts'
import { api, ApiError } from '../api.ts'
import { IssueList } from '../components/IssueList.tsx'
import { RELATION_LABELS, senseGloss, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { vaultErrorHints } from '../vaultHints.ts'

const KIND_LABELS: Record<QuarantinedFile['kind'], string> = {
  lexeme: '詞',
  symbols: '字母與音標',
  story: '故事',
  passage: '文章',
  question: '題目',
  review: '檢查回報',
  folder: '資料夾',
}

const FIELD_LABELS: Record<ReviewFinding['field'], string> = {
  definition: '定義',
  definitionTranslation: '定義的翻譯',
  note: '用法說明',
  example: '例句',
  exampleTranslation: '例句的翻譯',
  relation: '關係',
  other: '其他',
}
const CONFIDENCE_LABELS: Record<ReviewFinding['confidence'], string> = { low: '不太確定', medium: '', high: '很確定' }
const ACTION_LABELS = { add: '加上', remove: '拿掉', retype: '改成' } as const

/**
 * 「待修正」區：讀不進來的檔一個一張卡，下面是 agent 檢查卡片的建議（review/）。其他內容照常使用；這些檔修好之前不顯示、不複習，寫入時也不會被覆蓋或刪除。
 * 直接改檔案原文，邊打邊用 shared/vaultFiles.ts 驗證；全部通過才能儲存（伺服器再做合併與參照檢查）。
 * 設計見 docs/design/vault-quarantine-design.md。
 */
export function QuarantineView({
  files,
  reviews,
  graph,
  settings,
  onChange,
}: {
  files: QuarantinedFile[]
  reviews: ReviewReport[]
  graph: ContentGraph
  settings: Settings
  onChange: () => Promise<void>
}) {
  if (!files.length && !reviews.length) {
    return (
      <div className="empty-state">
        <h2>沒有要修正的東西</h2>
        <p className="muted">Vault 裡的檔案都讀得進來，也沒有檢查建議。</p>
      </div>
    )
  }
  return (
    <div className="quarantine">
      {files.length > 0 && (
        <section className="quarantine-group">
          <h2>讀不進來的檔</h2>
          <p className="muted small">
            這些檔讀不進來，所以它們的內容暫時不顯示、不複習；其他內容照常使用。修好之前，Noema 寫入時不會覆蓋或刪除它們。
            你也可以用自己的編輯器改 Vault 裡的檔，存檔後重新整理。
          </p>
          {files.map((f) => (
            <QuarantinedCard key={f.path} file={f} onChange={onChange} />
          ))}
        </section>
      )}
      {reviews.length > 0 && (
        <section className="quarantine-group">
          <h2>檢查發現</h2>
          <p className="muted small">
            agent 檢查卡片後留下的建議。「套用」會照建議改卡片，「忽略」只把建議拿掉；都不會動到其他欄位。
          </p>
          {reviews.map((r) => (
            <ReviewCard key={r.lexemeId} report={r} graph={graph} settings={settings} onChange={onChange} />
          ))}
        </section>
      )}
    </div>
  )
}

function ReviewCard({
  report,
  graph,
  settings,
  onChange,
}: {
  report: ReviewReport
  graph: ContentGraph
  settings: Settings
  onChange: () => Promise<void>
}) {
  const [busy, setBusy] = useState<number>()
  const [message, setMessage] = useState<string>()
  const lexeme = graph.lexeme(report.lexemeId)

  async function resolve(index: number, apply: boolean) {
    setBusy(index)
    setMessage(undefined)
    try {
      await api.resolveReview(report.lexemeId, index, apply)
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <section className="panel quarantine-card">
      <header className="quarantine-head">
        <strong className="review-word">{lexeme?.form ?? report.lexemeId}</strong>
        {lexeme && <span className="muted small">{languageName(lexeme.lang)}</span>}
        {!lexeme && <span className="chip-note">卡庫裡找不到這個詞</span>}
        <span className="muted small review-by">
          {report.by ? `${report.by} · ` : ''}
          {report.checkedAt.slice(0, 10)}
        </span>
      </header>
      <ol className="review-findings">
        {report.findings.map((f, i) => {
          const w = f.senseId ? graph.word(f.senseId) : undefined
          const other = f.relation ? graph.word(f.relation.to) : undefined
          return (
            <li key={i} className="review-finding">
              <div className="review-finding-head">
                <span className="chip-note">
                  {FIELD_LABELS[f.field]}
                  {f.lang ? `（${languageName(f.lang)}）` : ''}
                  {f.index !== undefined ? ` #${f.index + 1}` : ''}
                </span>
                {w && (
                  <span className="small">
                    {senseTitle(graph, w)} <span className="muted">{senseGloss(graph, w, settings)}</span>
                  </span>
                )}
                {CONFIDENCE_LABELS[f.confidence] && <span className="muted small">{CONFIDENCE_LABELS[f.confidence]}</span>}
              </div>
              {f.relation ? (
                <p className="review-change">
                  {ACTION_LABELS[f.relation.action]} {RELATION_LABELS[f.relation.type]}
                  {f.relation.newType ? ` → ${RELATION_LABELS[f.relation.newType]}` : ''}：
                  <strong>{other ? senseTitle(graph, other) : f.relation.to}</strong>
                </p>
              ) : (
                (f.current !== undefined || f.suggestion !== undefined) && (
                  <div className="review-change">
                    {f.current !== undefined && <del>{f.current || '（空白）'}</del>}
                    {f.suggestion !== undefined && <ins>{f.suggestion || '（刪掉）'}</ins>}
                  </div>
                )
              )}
              <p className="review-reason">{f.reason}</p>
              <div className="form-actions">
                <button type="button" className="link" disabled={busy !== undefined} onClick={() => void resolve(i, false)}>
                  忽略
                </button>
                {canApply(f) && (
                  <button type="button" className="primary" disabled={busy !== undefined} onClick={() => void resolve(i, true)}>
                    套用
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {message && <p className="message">{message}</p>}
    </section>
  )
}

function QuarantinedCard({ file, onChange }: { file: QuarantinedFile; onChange: () => Promise<void> }) {
  const [text, setText] = useState(file.text ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [serverIssues, setServerIssues] = useState<{ path: string; message: string }[]>([])
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const editable = file.kind !== 'folder' && file.text !== undefined
  const live = editable ? validateVaultFile(file.path, text) : undefined
  const issues = live ? (live.ok ? serverIssues : live.issues) : file.issues
  const hints = vaultErrorHints('', issues.length ? issues : file.issues)
  const changed = text !== (file.text ?? '')

  async function save() {
    setBusy(true)
    setMessage(undefined)
    try {
      await api.fixQuarantined(file.path, text)
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setServerIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  async function discard() {
    setBusy(true)
    try {
      await api.discardQuarantined(file.path)
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <section className="panel quarantine-card">
      <header className="quarantine-head">
        <span className="chip-note">{KIND_LABELS[file.kind]}</span>
        <code className="quarantine-path">{file.path}</code>
      </header>

      {hints.map((h) => (
        <div key={h.cause} className="vault-hint">
          <p>
            <strong>可能原因：</strong>
            {h.cause}
          </p>
          <p>
            <strong>怎麼修：</strong>
            {h.fix}
          </p>
        </div>
      ))}

      {editable ? (
        <>
          <label className="field">
            <span className="field-label">檔案內容（JSON）</span>
            <textarea
              className="quarantine-editor"
              spellCheck={false}
              rows={Math.min(24, Math.max(8, text.split('\n').length + 1))}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setServerIssues([])
                setMessage(undefined)
              }}
            />
          </label>
          {live?.ok && !serverIssues.length ? (
            <p className="quarantine-ok small">格式檢查通過，可以儲存（儲存時還會檢查和其他檔的參照）。</p>
          ) : (
            <IssueList issues={issues} />
          )}
          {message && <p className="message">{message}</p>}
          <div className="form-actions">
            {confirmDiscard ? (
              <span className="word-delete-confirm">
                刪除這個檔？Vault 在 git 裡時可以用 git checkout 還原。
                <button type="button" className="link" onClick={() => setConfirmDiscard(false)}>
                  取消
                </button>
                <button type="button" className="danger" disabled={busy} onClick={() => void discard()}>
                  刪除
                </button>
              </span>
            ) : (
              <button type="button" className="link" onClick={() => setConfirmDiscard(true)}>
                放棄這個檔
              </button>
            )}
            {changed && (
              <button type="button" className="link" onClick={() => setText(file.text ?? '')}>
                還原
              </button>
            )}
            <button type="button" className="primary" disabled={busy || !live?.ok} onClick={() => void save()}>
              儲存
            </button>
          </div>
        </>
      ) : (
        <IssueList issues={file.issues} />
      )}
    </section>
  )
}
