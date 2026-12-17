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
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    kinds: { lexeme: '詞', symbols: '字母與音標', story: '故事', passage: '文章', question: '題目', review: '檢查回報', folder: '資料夾' } as Record<QuarantinedFile['kind'], string>,
    fields: { definition: '定義', definitionTranslation: '定義的翻譯', note: '用法說明', example: '例句', exampleTranslation: '例句的翻譯', relation: '關係', other: '其他' } as Record<ReviewFinding['field'], string>,
    confidence: { low: '不太確定', medium: '', high: '很確定' } as Record<ReviewFinding['confidence'], string>,
    actions: { add: '加上', remove: '拿掉', retype: '改成' },
    colon: '：',
    nothing: '沒有要修正的東西',
    nothingHint: 'Vault 裡的檔案都讀得進來，也沒有檢查建議。',
    broken: '讀不進來的檔',
    brokenHint: '這些檔讀不進來，所以它們的內容暫時不顯示、不複習；其他內容照常使用。修好之前，Noema 寫入時不會覆蓋或刪除它們。你也可以用自己的編輯器改 Vault 裡的檔，存檔後重新整理。',
    findings: '檢查發現',
    findingsHint: 'agent 檢查卡片後留下的建議。「套用」會照建議改卡片，「忽略」只把建議拿掉；都不會動到其他欄位。',
    notFound: '卡庫裡找不到這個詞',
    blank: '（空白）',
    deleted: '（刪掉）',
    ignore: '忽略',
    apply: '套用',
    cause: '可能原因：',
    fix: '怎麼修：',
    content: '檔案內容（JSON）',
    ok: '格式檢查通過，可以儲存（儲存時還會檢查和其他檔的參照）。',
    confirmDiscard: '刪除這個檔？Vault 在 git 裡時可以用 git checkout 還原。',
    cancel: '取消',
    delete: '刪除',
    discard: '放棄這個檔',
    revert: '還原',
    save: '儲存',
  },
  en: {
    kinds: { lexeme: 'Word', symbols: 'Letters and sounds', story: 'Story', passage: 'Passage', question: 'Question', review: 'Check report', folder: 'Folder' } as Record<QuarantinedFile['kind'], string>,
    fields: { definition: 'Definition', definitionTranslation: 'Definition translation', note: 'Usage note', example: 'Example', exampleTranslation: 'Example translation', relation: 'Relation', other: 'Other' } as Record<ReviewFinding['field'], string>,
    confidence: { low: 'Not sure', medium: '', high: 'Confident' } as Record<ReviewFinding['confidence'], string>,
    actions: { add: 'Add', remove: 'Remove', retype: 'Change to' },
    colon: ': ',
    nothing: 'Nothing to fix',
    nothingHint: 'Every file in the Vault loads, and there are no check suggestions.',
    broken: "Files that don't load",
    brokenHint: "These files don't load, so their content is hidden and not reviewed for now; everything else works as usual. Until they're fixed, Noema never overwrites or deletes them. You can also edit them in your own editor and reload after saving.",
    findings: 'Check findings',
    findingsHint: 'Suggestions an agent left after checking cards. “Apply” changes the card as suggested; “Ignore” only removes the suggestion. Other fields are never touched.',
    notFound: 'This word is not in your library',
    blank: '(blank)',
    deleted: '(delete)',
    ignore: 'Ignore',
    apply: 'Apply',
    cause: 'Likely cause: ',
    fix: 'How to fix: ',
    content: 'File content (JSON)',
    ok: 'Format check passed; you can save (references to other files are checked on save).',
    confirmDiscard: "Delete this file? If the Vault is in git, git checkout can restore it.",
    cancel: 'Cancel',
    delete: 'Delete',
    discard: 'Discard this file',
    revert: 'Revert',
    save: 'Save',
  },
})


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
  const m = useMessages(M)
  if (!files.length && !reviews.length) {
    return (
      <div className="empty-state">
        <h2>{m.nothing}</h2>
        <p className="muted">{m.nothingHint}</p>
      </div>
    )
  }
  return (
    <div className="quarantine">
      {files.length > 0 && (
        <section className="quarantine-group">
          <h2>{m.broken}</h2>
          <p className="muted small">
            {m.brokenHint}
          </p>
          {files.map((f) => (
            <QuarantinedCard key={f.path} file={f} onChange={onChange} />
          ))}
        </section>
      )}
      {reviews.length > 0 && (
        <section className="quarantine-group">
          <h2>{m.findings}</h2>
          <p className="muted small">
            {m.findingsHint}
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
  const m = useMessages(M)
  const rel = useMessages(RELATION_LABELS)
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
        {!lexeme && <span className="chip-note">{m.notFound}</span>}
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
                  {m.fields[f.field]}
                  {f.lang ? `（${languageName(f.lang)}）` : ''}
                  {f.index !== undefined ? ` #${f.index + 1}` : ''}
                </span>
                {w && (
                  <span className="small">
                    {senseTitle(graph, w)} <span className="muted">{senseGloss(graph, w, settings)}</span>
                  </span>
                )}
                {m.confidence[f.confidence] && <span className="muted small">{m.confidence[f.confidence]}</span>}
              </div>
              {f.relation ? (
                <p className="review-change">
                  {m.actions[f.relation.action]} {rel[f.relation.type]}
                  {f.relation.newType ? ` → ${rel[f.relation.newType]}` : ''}
                  {m.colon}
                  <strong>{other ? senseTitle(graph, other) : f.relation.to}</strong>
                </p>
              ) : (
                (f.current !== undefined || f.suggestion !== undefined) && (
                  <div className="review-change">
                    {f.current !== undefined && <del>{f.current || m.blank}</del>}
                    {f.suggestion !== undefined && <ins>{f.suggestion || m.deleted}</ins>}
                  </div>
                )
              )}
              <p className="review-reason">{f.reason}</p>
              <div className="form-actions">
                <button type="button" className="link" disabled={busy !== undefined} onClick={() => void resolve(i, false)}>
                  {m.ignore}
                </button>
                {canApply(f) && (
                  <button type="button" className="primary" disabled={busy !== undefined} onClick={() => void resolve(i, true)}>
                    {m.apply}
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
  const m = useMessages(M)
  const lang = useUiLang()
  const [text, setText] = useState(file.text ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [serverIssues, setServerIssues] = useState<{ path: string; message: string }[]>([])
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const editable = file.kind !== 'folder' && file.text !== undefined
  const live = editable ? validateVaultFile(file.path, text) : undefined
  const issues = live ? (live.ok ? serverIssues : live.issues) : file.issues
  const hints = vaultErrorHints('', issues.length ? issues : file.issues, lang)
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
        <span className="chip-note">{m.kinds[file.kind]}</span>
        <code className="quarantine-path">{file.path}</code>
      </header>

      {hints.map((h) => (
        <div key={h.cause} className="vault-hint">
          <p>
            <strong>{m.cause}</strong>
            {h.cause}
          </p>
          <p>
            <strong>{m.fix}</strong>
            {h.fix}
          </p>
        </div>
      ))}

      {editable ? (
        <>
          <label className="field">
            <span className="field-label">{m.content}</span>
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
            <p className="quarantine-ok small">{m.ok}</p>
          ) : (
            <IssueList issues={issues} />
          )}
          {message && <p className="message">{message}</p>}
          <div className="form-actions">
            {confirmDiscard ? (
              <span className="word-delete-confirm">
                {m.confirmDiscard}
                <button type="button" className="link" onClick={() => setConfirmDiscard(false)}>
                  {m.cancel}
                </button>
                <button type="button" className="danger" disabled={busy} onClick={() => void discard()}>
                  {m.delete}
                </button>
              </span>
            ) : (
              <button type="button" className="link" onClick={() => setConfirmDiscard(true)}>
                {m.discard}
              </button>
            )}
            {changed && (
              <button type="button" className="link" onClick={() => setText(file.text ?? '')}>
                {m.revert}
              </button>
            )}
            <button type="button" className="primary" disabled={busy || !live?.ok} onClick={() => void save()}>
              {m.save}
            </button>
          </div>
        </>
      ) : (
        <IssueList issues={file.issues} />
      )}
    </section>
  )
}
