import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { defineMessages } from '../../shared/i18n.ts'
import type { Note } from '../../shared/model.ts'
import { markdownPreview, titleFromContent } from '../../shared/notes.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { MarkdownView } from '../components/MarkdownView.tsx'
import { useMessages } from '../i18n.ts'
import { usePhone } from '../phone.ts'

const M = defineMessages({
  'zh-Hant': {
    newNote: '新增筆記',
    searchPlaceholder: '搜尋筆記標題或內容…',
    searchAria: '搜尋個人筆記',
    loading: '載入筆記中…',
    loadError: '無法載入筆記',
    emptyList: '還沒有筆記，點右上角建立第一篇。',
    noMatches: '沒有符合搜尋條件的筆記。',
    pinned: '已置頂',
    allNotes: '筆記',
    noPreview: '尚無內容',
    emptyTitle: '寫下你的第一篇學習筆記',
    emptyDesc: '記錄文法整理、易混詞心得、閱讀感想或每週學習複盤，支援 Markdown。',
    createFirst: '建立第一篇筆記',
    backToList: '返回清單',
    titlePlaceholder: '標題（可以不填）',
    titleAria: '筆記標題',
    contentPlaceholder: '支援 Markdown，例如：\n## 重點整理\n- **重點詞彙**與例句\n- [ ] 待查文法',
    contentAria: '筆記內容（Markdown）',
    emptyContent: '這篇筆記目前是空的，點「編輯」開始寫內容。',
    pin: '置頂筆記',
    unpin: '取消置頂',
    del: '刪除筆記',
    confirmDelete: (title: string) => `確定要永久刪除「${title}」嗎？`,
    confirmDeleteBtn: '確認刪除',
    cancel: '取消',
    edit: '編輯',
    save: '儲存',
    saving: '儲存中…',
    needsText: '先寫一點內容再儲存。',
    created: '已建立筆記。',
    saved: '已儲存。',
    pinnedMsg: '已置頂。',
    unpinnedMsg: '已取消置頂。',
    saveError: '儲存失敗。',
    deleteError: '刪除失敗。',
    updatedAt: (date: string) => `最後更新 ${date}`,
    unsavedDraft: '尚未儲存的草稿',
    shortcutHint: '支援 Markdown · Ctrl/Cmd + S 儲存',
  },
  en: {
    newNote: 'New note',
    searchPlaceholder: 'Search notes…',
    searchAria: 'Search notes',
    loading: 'Loading notes…',
    loadError: 'Could not load notes.',
    emptyList: 'No notes yet. Create your first note.',
    noMatches: 'No matching notes.',
    pinned: 'Pinned',
    allNotes: 'Notes',
    noPreview: 'No additional text',
    emptyTitle: 'Write your first study note',
    emptyDesc: 'Keep grammar summaries, nuance notes, reading reflections, or weekly reviews in Markdown.',
    createFirst: 'Create first note',
    backToList: 'Back to list',
    titlePlaceholder: 'Title (optional)',
    titleAria: 'Note title',
    contentPlaceholder: 'Write in Markdown, e.g.\n## Key points\n- **Core nuance** and examples\n- [ ] Follow-up check',
    contentAria: 'Note content (Markdown)',
    emptyContent: 'This note is empty. Click Edit to add content.',
    pin: 'Pin note',
    unpin: 'Unpin note',
    del: 'Delete note',
    confirmDelete: (title: string) => `Delete “${title}” permanently?`,
    confirmDeleteBtn: 'Delete',
    cancel: 'Cancel',
    edit: 'Edit',
    save: 'Save',
    saving: 'Saving…',
    needsText: 'Write something before saving.',
    created: 'Note created.',
    saved: 'Note saved.',
    pinnedMsg: 'Note pinned.',
    unpinnedMsg: 'Note unpinned.',
    saveError: 'Could not save note.',
    deleteError: 'Could not delete note.',
    updatedAt: (date: string) => `Updated ${date}`,
    unsavedDraft: 'Unsaved draft',
    shortcutHint: 'Markdown supported · Ctrl/Cmd + S to save',
  },
  id: { newNote: 'Catatan baru', searchPlaceholder: 'Cari catatan…', searchAria: 'Cari catatan', loading: 'Memuat catatan…', loadError: 'Tidak dapat memuat catatan.', emptyList: 'Belum ada catatan. Buat catatan pertama Anda.', noMatches: 'Tidak ada catatan yang cocok.', pinned: 'Disematkan', allNotes: 'Catatan', noPreview: 'Belum ada isi', emptyTitle: 'Tulis catatan belajar pertama Anda', emptyDesc: 'Simpan rangkuman tata bahasa, nuansa, bacaan, atau tinjauan mingguan dalam Markdown.', createFirst: 'Buat catatan pertama', backToList: 'Kembali ke daftar', titlePlaceholder: 'Judul (opsional)', titleAria: 'Judul catatan', contentPlaceholder: 'Tulis dalam Markdown', contentAria: 'Isi catatan (Markdown)', emptyContent: 'Catatan ini kosong. Klik Edit untuk menulis.', pin: 'Sematkan catatan', unpin: 'Lepas sematan', del: 'Hapus catatan', confirmDelete: (title: string) => `Hapus “${title}” secara permanen?`, confirmDeleteBtn: 'Hapus', cancel: 'Batal', edit: 'Edit', save: 'Simpan', saving: 'Menyimpan…', needsText: 'Tulis sesuatu sebelum menyimpan.', created: 'Catatan dibuat.', saved: 'Tersimpan.', pinnedMsg: 'Disematkan.', unpinnedMsg: 'Sematan dilepas.', saveError: 'Tidak dapat menyimpan.', deleteError: 'Tidak dapat menghapus.', updatedAt: (date: string) => `Diperbarui ${date}`, unsavedDraft: 'Draf belum disimpan', shortcutHint: 'Mendukung Markdown · Ctrl/Cmd + S untuk menyimpan' },
  ko: { newNote: '새 메모', searchPlaceholder: '메모 검색…', searchAria: '메모 검색', loading: '메모 불러오는 중…', loadError: '메모를 불러올 수 없습니다.', emptyList: '아직 메모가 없습니다. 첫 메모를 만들어 보세요.', noMatches: '일치하는 메모가 없습니다.', pinned: '고정됨', allNotes: '메모', noPreview: '내용 없음', emptyTitle: '첫 학습 메모를 작성하세요', emptyDesc: '문법, 어감, 독서 감상과 학습 회고를 Markdown으로 기록하세요.', createFirst: '첫 메모 만들기', backToList: '목록으로', titlePlaceholder: '제목 (선택)', titleAria: '메모 제목', contentPlaceholder: 'Markdown으로 작성하세요', contentAria: '메모 내용 (Markdown)', emptyContent: '빈 메모입니다. 편집을 눌러 작성하세요.', pin: '메모 고정', unpin: '고정 해제', del: '메모 삭제', confirmDelete: (title: string) => `“${title}”을(를) 영구 삭제하시겠습니까?`, confirmDeleteBtn: '삭제', cancel: '취소', edit: '편집', save: '저장', saving: '저장 중…', needsText: '내용을 먼저 작성하세요.', created: '메모를 만들었습니다.', saved: '저장했습니다.', pinnedMsg: '고정했습니다.', unpinnedMsg: '고정을 해제했습니다.', saveError: '저장하지 못했습니다.', deleteError: '삭제하지 못했습니다.', updatedAt: (date: string) => `업데이트 ${date}`, unsavedDraft: '저장하지 않은 초안', shortcutHint: 'Markdown 지원 · Ctrl/Cmd + S 저장' },
})

function sortNotes(items: readonly Note[]): Note[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt)
    return a.id.localeCompare(b.id)
  })
}

function formatDay(iso: string): string {
  return iso.slice(0, 10)
}

interface Props {
  actionsSlot?: HTMLDivElement | null
  /** 窄版抽屜模式：強制單欄切換（清單 ↔ 筆記），並在標題旁顯示新增按鈕 */
  compact?: boolean
  /** 抽屜關掉時是 false：內容留著，但不接快捷鍵；再打開且不在編輯時重新載入 */
  active?: boolean
}

/** 個人學習筆記（對標 PiggyNest FinanceNotes，存於 SQLite notes 表）。 */
export function NotesView({ actionsSlot = null, compact = false, active: shown = true }: Props) {
  const m = useMessages(M)
  const [notes, setNotes] = useState<Note[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')

  const [selectedId, setSelectedId] = useState<string | 'new' | null>(null)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftContent, setDraftContent] = useState('')
  const [draftPinned, setDraftPinned] = useState(false)
  const [editing, setEditing] = useState(false)

  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [saveError, setSaveError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const phone = usePhone()
  const textarea = useRef<HTMLTextAreaElement>(null)

  const openNote = useCallback((note: Note, showMobile = true) => {
    setSelectedId(note.id)
    setDraftTitle(note.title)
    setDraftContent(note.content)
    setDraftPinned(note.pinned)
    setEditing(false)
    setConfirmDelete(false)
    setSaveError('')
    setStatusMsg('')
    if (showMobile) setMobileDetail(true)
  }, [])

  // 新筆記寫到一半去看別篇：先收著，下次開新筆記時接著寫
  const [keptDraft, setKeptDraft] = useState<{ title: string; content: string; pinned: boolean } | null>(null)
  const leaveFor = (note: Note) => {
    if (editing && selectedId === 'new' && (draftTitle.trim() || draftContent.trim())) {
      setKeptDraft({ title: draftTitle, content: draftContent, pinned: draftPinned })
    }
    openNote(note)
  }

  const startNew = () => {
    setMobileDetail(true)
    if (editing && selectedId === 'new') return
    setKeptDraft(null)
    setSelectedId('new')
    setDraftTitle(keptDraft?.title ?? '')
    setDraftContent(keptDraft?.content ?? '')
    setDraftPinned(keptDraft?.pinned ?? false)
    setEditing(true)
    setConfirmDelete(false)
    setSaveError('')
    setStatusMsg('')
  }

  // 手機打開就是空白的新筆記，直接能寫；要看舊的再按返回。寫到一半的留著
  const [wasShown, setWasShown] = useState(false)
  if (shown !== wasShown) {
    setWasShown(shown)
    if (shown && phone) {
      if (editing) setMobileDetail(true)
      else startNew()
    }
  }
  // 要在點擊的同一刻聚焦，iPhone 才會跳出鍵盤
  useLayoutEffect(() => {
    if (shown && phone) textarea.current?.focus()
  }, [shown, phone, mobileDetail])

  const editingNow = useRef(false)
  useEffect(() => {
    editingNow.current = editing
  }, [editing])

  useEffect(() => {
    if (!shown) return
    let active = true
    const writing = editingNow.current
    api
      .listNotes()
      .then((loaded) => {
        if (!active) return
        // 正在寫的時候只更新清單，不換掉正在寫的
        const ordered = sortNotes(loaded)
        setLoadError('')
        setNotes(ordered)
        if (writing || editingNow.current) return
        setMobileDetail(false)
        if (ordered.length > 0) openNote(ordered[0], false)
        else setSelectedId(null)
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof ApiError ? err.message : m.loadError)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [shown, openNote, m.loadError])

  const selectedNote = useMemo(
    () => (selectedId && selectedId !== 'new' ? notes.find((n) => n.id === selectedId) ?? null : null),
    [notes, selectedId],
  )

  const isDirty = useMemo(() => {
    if (selectedId === 'new') return draftTitle.trim().length > 0 || draftContent.length > 0 || draftPinned
    if (!selectedNote) return false
    return draftTitle !== selectedNote.title || draftContent !== selectedNote.content || draftPinned !== selectedNote.pinned
  }, [selectedId, selectedNote, draftTitle, draftContent, draftPinned])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return notes
    return notes.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
  }, [notes, search])

  const pinnedNotes = useMemo(() => filtered.filter((n) => n.pinned), [filtered])
  const regularNotes = useMemo(() => filtered.filter((n) => !n.pinned), [filtered])

  const cancelEdit = () => {
    if (selectedNote) {
      openNote(selectedNote, true)
    } else if (notes.length > 0) {
      openNote(notes[0], false)
      setMobileDetail(false)
    } else {
      setSelectedId(null)
      setEditing(false)
      setMobileDetail(false)
    }
  }

  const handleSave = useCallback(async () => {
    const trimmedTitle = draftTitle.trim() || titleFromContent(draftContent)
    if (!trimmedTitle) {
      setSaveError(m.needsText)
      return
    }
    setSaving(true)
    setSaveError('')
    setStatusMsg('')
    try {
      if (selectedId === 'new' || selectedId === null) {
        const created = await api.createNote({ title: trimmedTitle, content: draftContent, pinned: draftPinned })
        setNotes((prev) => sortNotes([created, ...prev]))
        openNote(created, true)
        setStatusMsg(m.created)
      } else {
        const updated = await api.updateNote(selectedId, { title: trimmedTitle, content: draftContent, pinned: draftPinned })
        setNotes((prev) => sortNotes(prev.map((item) => (item.id === updated.id ? updated : item))))
        openNote(updated, true)
        setStatusMsg(m.saved)
      }
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : m.saveError)
    } finally {
      setSaving(false)
    }
  }, [draftTitle, draftContent, draftPinned, selectedId, openNote, m])

  useEffect(() => {
    if (!shown || !editing || selectedId === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!saving) void handleSave()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shown, editing, selectedId, saving, handleSave])

  const togglePin = async () => {
    const nextPinned = !draftPinned
    setDraftPinned(nextPinned)
    if (selectedNote) {
      setSaving(true)
      setSaveError('')
      try {
        const updated = await api.updateNote(selectedNote.id, { pinned: nextPinned })
        setNotes((prev) => sortNotes(prev.map((item) => (item.id === updated.id ? updated : item))))
        setDraftPinned(updated.pinned)
        setStatusMsg(updated.pinned ? m.pinnedMsg : m.unpinnedMsg)
      } catch (err) {
        setDraftPinned(!nextPinned)
        setSaveError(err instanceof ApiError ? err.message : m.saveError)
      } finally {
        setSaving(false)
      }
    }
  }

  const performDelete = async () => {
    if (!selectedNote) return
    const targetId = selectedNote.id
    setSaving(true)
    setSaveError('')
    try {
      await api.deleteNote(targetId)
      const remaining = notes.filter((item) => item.id !== targetId)
      setNotes(remaining)
      setConfirmDelete(false)
      if (remaining.length > 0) {
        openNote(remaining[0], false)
      } else {
        setSelectedId(null)
        setDraftTitle('')
        setDraftContent('')
        setDraftPinned(false)
        setEditing(false)
      }
      setMobileDetail(false)
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : m.deleteError)
    } finally {
      setSaving(false)
    }
  }

  const renderRow = (note: Note) => {
    const active = selectedId === note.id
    const preview = markdownPreview(note.content) || m.noPreview
    return (
      <button
        key={note.id}
        type="button"
        className={active ? 'notes-row active' : 'notes-row'}
        onClick={() => leaveFor(note)}
      >
        <div className="notes-row-head">
          <span className="notes-row-title">{note.title}</span>
          {note.pinned && <Icon name="pin" size={13} className="notes-pin-mark" />}
        </div>
        <p className="notes-row-preview">{preview}</p>
        <span className="notes-row-date">{formatDay(note.updatedAt)}</span>
      </button>
    )
  }

  const viewClass = ['notes-view', compact ? 'is-compact' : '', mobileDetail ? 'mobile-detail' : ''].filter(Boolean).join(' ')

  return (
    <div className={viewClass}>
      {actionsSlot &&
        createPortal(
          <button type="button" className="primary" onClick={startNew}>
            <Icon name="plus" size={16} /> {m.newNote}
          </button>,
          actionsSlot,
        )}

      {loading && !editing ? (
        <p className="muted">{m.loading}</p>
      ) : loadError && !editing ? (
        <p className="error-text" role="alert">
          {loadError}
        </p>
      ) : (
        <div className="notes-layout">
          <aside className="card notes-sidebar" aria-label={m.allNotes}>
            <div className="notes-sidebar-top">
              <div className="notes-search">
                <Icon name="search" size={15} className="notes-search-icon" />
                <input
                  type="search"
                  value={search}
                  placeholder={m.searchPlaceholder}
                  aria-label={m.searchAria}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {!actionsSlot && (
                <button type="button" className="primary notes-inline-new" onClick={startNew} title={m.newNote} aria-label={m.newNote}>
                  <Icon name="plus" size={15} />
                </button>
              )}
            </div>

            {filtered.length === 0 ? (
              <p className="muted small notes-empty-list">{loading ? m.loading : loadError || (notes.length === 0 ? m.emptyList : m.noMatches)}</p>
            ) : (
              <div className="notes-list">
                {pinnedNotes.length > 0 && (
                  <div className="notes-group">
                    <span className="notes-group-label">{m.pinned}</span>
                    {pinnedNotes.map(renderRow)}
                  </div>
                )}
                {regularNotes.length > 0 && (
                  <div className="notes-group">
                    <span className="notes-group-label">{m.allNotes}</span>
                    {regularNotes.map(renderRow)}
                  </div>
                )}
              </div>
            )}
          </aside>

          <section className="card notes-pane" aria-label={m.allNotes}>
            {selectedId === null ? (
              <div className="empty-state">
                <Icon name="note" size={32} className="muted" />
                <h2>{m.emptyTitle}</h2>
                <p className="muted">{m.emptyDesc}</p>
                <button type="button" className="primary" onClick={startNew}>
                  <Icon name="plus" size={16} /> {m.createFirst}
                </button>
              </div>
            ) : (
              <form
                className="notes-editor-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSave()
                }}
              >
                <div className="notes-pane-head">
                  <button type="button" className="icon-button notes-mobile-back" aria-label={m.backToList} onClick={() => setMobileDetail(false)}>
                    <Icon name="back" size={16} />
                  </button>
                  {editing ? (
                    <input
                      type="text"
                      maxLength={200}
                      className="notes-title-input"
                      placeholder={m.titlePlaceholder}
                      aria-label={m.titleAria}
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      autoFocus={selectedId === 'new' && !phone}
                    />
                  ) : (
                    <h2 className="notes-view-title">{draftTitle}</h2>
                  )}
                  <div className="notes-actions">
                    <button
                      type="button"
                      className={draftPinned ? 'icon-button is-pinned' : 'icon-button'}
                      onClick={() => void togglePin()}
                      aria-label={draftPinned ? m.unpin : m.pin}
                      aria-pressed={draftPinned}
                      title={draftPinned ? m.unpin : m.pin}
                      disabled={saving}
                    >
                      <Icon name="pin" size={16} />
                    </button>
                    {selectedNote && (
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => setConfirmDelete((v) => !v)}
                        aria-label={m.del}
                        title={m.del}
                        disabled={saving}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    )}
                    {editing ? (
                      <>
                        {!phone && (
                          <button type="button" onClick={cancelEdit} disabled={saving}>
                            {m.cancel}
                          </button>
                        )}
                        <button type="submit" className="primary" disabled={saving || !isDirty}>
                          {saving ? m.saving : m.save}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          setStatusMsg('')
                          setConfirmDelete(false)
                          setEditing(true)
                        }}
                      >
                        <Icon name="edit" size={15} /> {m.edit}
                      </button>
                    )}
                  </div>
                </div>

                {confirmDelete && selectedNote && (
                  <div className="notes-confirm-delete" role="alert">
                    <span>{m.confirmDelete(selectedNote.title)}</span>
                    <div className="notes-confirm-actions">
                      <button type="button" onClick={() => setConfirmDelete(false)} disabled={saving}>
                        {m.cancel}
                      </button>
                      <button type="button" className="danger-solid" onClick={() => void performDelete()} disabled={saving}>
                        {m.confirmDeleteBtn}
                      </button>
                    </div>
                  </div>
                )}

                {statusMsg && (
                  <p className="small muted notes-status" role="status">
                    {statusMsg}
                  </p>
                )}
                {saveError && (
                  <p className="small error-text notes-status" role="alert">
                    {saveError}
                  </p>
                )}

                {editing ? (
                  <textarea
                    ref={textarea}
                    className="notes-textarea"
                    placeholder={m.contentPlaceholder}
                    aria-label={m.contentAria}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    autoFocus={selectedId !== 'new' || phone}
                  />
                ) : draftContent.trim() ? (
                  <MarkdownView content={draftContent} className="markdown-view notes-markdown" />
                ) : (
                  <p className="muted notes-empty-content">{m.emptyContent}</p>
                )}

                <footer className="notes-footer">
                  <span className="muted small">
                    {selectedNote ? m.updatedAt(formatDay(selectedNote.updatedAt)) : m.unsavedDraft}
                  </span>
                  {editing && !phone && <span className="muted small">{m.shortcutHint}</span>}
                  {/* 手機的標題列只留儲存；空白的新筆記沒有東西可以取消 */}
                  {editing && phone && (selectedNote || isDirty) && (
                    <button type="button" className="link small" onClick={cancelEdit} disabled={saving}>
                      {m.cancel}
                    </button>
                  )}
                </footer>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
