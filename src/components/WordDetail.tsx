import { formKey, pendingPlaceholdersFor } from '../../shared/placeholders.ts'
import { useContext, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PART_OF_SPEECH_LABELS, REGISTER_LABELS } from '../partOfSpeech.ts'
import { definitionIn, noteIn, RELATION_KINDS, type ContentGraph, type Neighbor, type RelationKind, type WordSense } from '../../shared/graph.ts'
import { LANGUAGES, languageName, LANG_DATA_LABELS } from '../../shared/languages.ts'
import { Select } from './Select.tsx'
import { MergeWord } from './MergeWord.tsx'
import type { SenseDeletion } from '../../shared/deleteSense.ts'
import type { SenseMerge } from '../../shared/mergeSenses.ts'
import type { Lexeme, ReviewState } from '../../shared/model.ts'
import { CARD_STATE_LABELS, progressMap, senseKey, wordCardSummary } from '../cardStatus.ts'
import { CardStatusControl } from './CardStatusControl.tsx'
import { RelatedQuestions } from './RelatedQuestions.tsx'
import { senseCardState } from '../../shared/cardState.ts'
import { api, ApiError, type PackChanged } from '../api.ts'
import { circled, RELATION_LABELS, senseGloss, senseMark, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FillMissing, MissingBadge } from './FillMissing.tsx'
import { CopyId } from './CopyId.tsx'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'
import { NotesToggle } from '../notesToggle.ts'
import { canSpeak, speak } from '../speech.ts'
import { useChipLines } from '../useChipLines.ts'
import { usePhone } from '../phone.ts'
import { useSensePager } from '../sensePager.ts'
import { SenseEditor } from './SenseEditor.tsx'
import { IssueList } from './IssueList.tsx'
import { LocalGraph } from './LocalGraph.tsx'
import { SenseOption, SensePicker } from './SensePicker.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { tagCounts } from '../../shared/tags.ts'
import { TagEditor } from './TagEditor.tsx'
import { AiWordFillPanel } from './AiFillPanel.tsx'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    pendingLinks: (form: string, n: number) => `${n} 條關係待確認：連到「${form}」，但不確定是哪個意思。點編號就接上。`,
    pickFor: (form: string) => `「${form}」要連到哪個意思`,
    unsureHint: '待確認：這個詞有好幾個意思，點進去選',
    nth: (n: number, total: number) => `第 ${n} 個意思，共 ${total} 個`,
    senses: (n: number) => `${n} 個意思`,
    meanings: '意思',
    noDefinition: '（還沒有定義）',
    deleteSense: (form: string) => `刪除「${form}」這個意思`,
    mergeSense: (form: string) => `把「${form}」的這個意思合併到另一個意思`,
    mergeTitle: '合併到…',
    mergeInto: (target: ReactNode) => <>把「{target}」合併到…</>,
    mergeCancel: '取消合併',
    mergeConfirm: '確認合併',
    mergeBody: (source: ReactNode, target: ReactNode) => (
      <>
        把「{source}」併進「{target}」：「{target}」保留自己的 ID、進度與已填的欄位，「{source}」會拿掉。
      </>
    ),
    mergeFilled: (n: number) => `補上 ${n} 個空欄位`,
    mergeAdds: (parts: string[]) => `帶過去 ${parts.join('、')}（重複的只留一份）`,
    mergeRefs: (refs: string[]) => `${refs.join('、')}改指向留下的意思`,
    mergeDrops: (drops: string[]) => `刪掉 ${drops.join('、')}`,
    collocationsN: (n: number) => `${n} 個搭配詞`,
    examplesN: (n: number) => `${n} 個例句`,
    tagsN: (n: number) => `${n} 個標籤`,
    findingsN: (n: number) => `${n} 筆檢查建議`,
    merging: '合併中…',
    merge: '合併',
    deleteTitle: '刪除這個意思',
    relations: (n: number) => `${n} 條關係`,
    states: (n: number) => `${n} 筆複習進度`,
    questions: (n: number) => `${n} 題題目`,
    passages: (n: number) => `${n} 篇文章`,
    sessions: (n: number) => `${n} 筆練習紀錄`,
    confirmDelete: '確認刪除',
    deleteBody: (form: ReactNode, wholeWord: boolean, effects: string[]) => (
      <>
        {wholeWord ? <>刪除「{form}」（這是它唯一的意思，詞也會一起刪）</> : <>刪除「{form}」的這個意思</>}
        {effects.length > 0 && `，連同 ${effects.join('、')}`}。
      </>
    ),
    packChanged: '這張卡和擴充包的原版不同（例：你改過的內容、加的標籤）。刪除後不會保留；之後重新加入，會是擴充包的版本。',
    keptRelations: (n: number) => `${n} 條關係會留著：其他卡片上仍看得到這個詞，標「未新增」；重新新增時自動接回。`,
    refs: (refs: string[]) => `${refs.join('、')}會拿掉對它的參照，內容本身保留。`,
    cancel: '取消',
    deleting: '刪除中…',
    delete: '刪除',
    notNow: '先不要',
    fill: '補上',
    edit: '編輯這個意思',
    editTitle: '編輯',
    editWord: '編輯詞條（拼寫、詞根／詞源）',
    addSense: '新增意思',
    aiFill: 'AI 填寫',
    wordForm: '單字',
    etymologyHint: '選填：詞根、詞綴拆解或漢字詞源',
    save: '儲存',
    sameFormHint: (form: string) => `卡庫已有「${form}」，若要合併請用旁邊的合併`,
    definition: '定義',
    etymology: '詞根／詞源',
    usage: '補充說明',
    collocations: '搭配詞',
    examples: '例句',
    noDef: '尚未新增定義',
    noUsage: '尚未新增補充說明',
    noExamples: '尚未新增例句',
    completeCard: '補充資料',
    locked: CARD_STATE_LABELS['zh-Hant'].locked,
    missingDefinition: (lang: string) => `尚缺${lang}定義`,
    none: '尚未新增',
    mergeSenses: '合併意思', mergeSensesHint: '同一個詞裡，兩個意思其實一樣',
    mergeWords: '合併詞彙', mergeWordsHint: '兩個詞其實是同一個詞',
    back: '返回',
    moreChips: (n: number) => `顯示另外 ${n} 個`, lessChips: '收起',
    remove: (kind: string, form: string) => `移除${kind}：${form}`,
    recommended: '推薦單字：點了才會連上',
    suggest: '推薦',
    notAddedHint: '還沒有這張卡：點了新增',
    dottedLegend: '虛線框的詞還沒加入卡庫',
    otherMeanings: '其他意思',
    play: '播放發音',
    editRelations: '編輯關係與推薦',
    doneRelations: '完成編輯關係',
    relationGraph: '關係圖',
    notes: '隨手筆記',
    add: (kind: string) => `新增${kind}`,
    addTranslation: (lang: string) => `加${lang}的翻譯`,
    translationLang: '翻譯的語言',
  },
  en: {
    pendingLinks: (form: string, n: number) => `${n} relation${n === 1 ? '' : 's'} to confirm: linked to “${form}”, meaning unknown. Tap a number to connect it.`,
    pickFor: (form: string) => `Meaning “${form}” links to`,
    unsureHint: 'To confirm: this word has several meanings; tap to pick one',
    nth: (n: number, total: number) => `Meaning ${n} of ${total}`,
    senses: (n: number) => `${n} meaning${n === 1 ? '' : 's'}`,
    meanings: 'Meanings',
    noDefinition: '(no definition yet)',
    deleteSense: (form: string) => `Delete this meaning of “${form}”`,
    mergeSense: (form: string) => `Merge this meaning of “${form}” into another meaning`,
    mergeTitle: 'Merge into…',
    mergeInto: (target: ReactNode) => <>Merge “{target}” into…</>,
    mergeCancel: 'Cancel merge',
    mergeConfirm: 'Confirm merge',
    mergeBody: (source: ReactNode, target: ReactNode) => (
      <>
        Merge “{source}” into “{target}”: “{target}” keeps its ID, progress and filled-in fields; “{source}” is removed.
      </>
    ),
    mergeFilled: (n: number) => `fill ${n} empty field${n === 1 ? '' : 's'}`,
    mergeAdds: (parts: string[]) => `bring over ${parts.join(', ')} (duplicates kept once)`,
    mergeRefs: (refs: string[]) => `${refs.join(', ')} will point to the kept meaning`,
    mergeDrops: (drops: string[]) => `delete ${drops.join(', ')}`,
    collocationsN: (n: number) => `${n} collocation${n === 1 ? '' : 's'}`,
    examplesN: (n: number) => `${n} example${n === 1 ? '' : 's'}`,
    tagsN: (n: number) => `${n} tag${n === 1 ? '' : 's'}`,
    findingsN: (n: number) => `${n} check suggestion${n === 1 ? '' : 's'}`,
    merging: 'Merging…',
    merge: 'Merge',
    deleteTitle: 'Delete this meaning',
    relations: (n: number) => `${n} relation${n === 1 ? '' : 's'}`,
    states: (n: number) => `${n} review record${n === 1 ? '' : 's'}`,
    questions: (n: number) => `${n} question${n === 1 ? '' : 's'}`,
    passages: (n: number) => `${n} passage${n === 1 ? '' : 's'}`,
    sessions: (n: number) => `${n} practice session${n === 1 ? '' : 's'}`,
    confirmDelete: 'Confirm delete',
    deleteBody: (form: ReactNode, wholeWord: boolean, effects: string[]) => (
      <>
        {wholeWord ? <>Delete “{form}” (its only meaning, so the word goes too)</> : <>Delete this meaning of “{form}”</>}
        {effects.length > 0 && `, along with ${effects.join(', ')}`}.
      </>
    ),
    packChanged: 'This card differs from the original in the content pack (for example, your edits or tags). The differences are not kept; adding it again brings back the pack version.',
    keptRelations: (n: number) => `${n} relation${n === 1 ? ' is' : 's are'} kept: other cards still show this word as “not added”, and adding it again reconnects them.`,
    refs: (refs: string[]) => `References to it are removed from ${refs.join(', ')}; their content stays.`,
    cancel: 'Cancel',
    deleting: 'Deleting…',
    delete: 'Delete',
    notNow: 'Not now',
    fill: 'Fill in',
    edit: 'Edit this meaning',
    editTitle: 'Edit',
    editWord: 'Edit word (spelling, etymology)',
    addSense: 'Add a meaning',
    aiFill: 'AI fill',
    wordForm: 'Word',
    etymologyHint: 'Optional: root/affix breakdown or character origin',
    save: 'Save',
    sameFormHint: (form: string) => `“${form}” already exists in your library; use Merge to combine them`,
    definition: 'Definition',
    etymology: 'Root / Etymology',
    usage: 'Usage',
    collocations: 'Collocations',
    examples: 'Examples',
    noDef: 'No definition yet',
    noUsage: 'No usage note yet',
    noExamples: 'No examples yet',
    completeCard: 'Complete card',
    locked: CARD_STATE_LABELS.en.locked,
    missingDefinition: (lang: string) => `Missing ${lang} definition`,
    none: 'None yet',
    mergeSenses: 'Merge meanings', mergeSensesHint: 'Two meanings of this word are really the same',
    mergeWords: 'Merge words', mergeWordsHint: 'Two words are really the same word',
    back: 'Back',
    moreChips: (n: number) => `Show ${n} more`, lessChips: 'Show less',
    remove: (kind: string, form: string) => `Remove ${kind.toLowerCase()}: ${form}`,
    recommended: 'Suggested word: tap to link it',
    suggest: 'Suggested',
    notAddedHint: 'Not in your library yet: tap to add it',
    dottedLegend: 'Dotted words are not in your library yet',
    otherMeanings: 'Other meanings',
    play: 'Play pronunciation',
    editRelations: 'Edit relations and suggestions',
    doneRelations: 'Done editing relations',
    relationGraph: 'Relation graph',
    notes: 'Quick notes',
    add: (kind: string) => `Add ${kind.toLowerCase()}`,
    addTranslation: (lang: string) => `Add a translation in ${lang}`,
    translationLang: 'Translation language',
  },
  id: { mergeSenses: 'Gabungkan makna', mergeSensesHint: 'Dua makna kata ini sebenarnya sama', mergeWords: 'Gabungkan kata', mergeWordsHint: 'Dua kata ini sebenarnya kata yang sama', back: 'Kembali', moreChips: (n: number) => `Tampilkan ${n} lagi`, lessChips: 'Ciutkan', otherMeanings: 'Makna lain', play: 'Putar pelafalan', editRelations: 'Edit hubungan dan saran', doneRelations: 'Selesai mengedit hubungan', relationGraph: 'Grafik hubungan', notes: 'Catatan cepat', addSense: 'Tambah makna', aiFill: 'Isi dengan AI', pendingLinks: (form: string, n: number) => `${n} hubungan perlu dikonfirmasi: mengarah ke “${form}”, tetapi maknanya belum pasti. Ketuk nomor untuk menghubungkan.`, pickFor: (form: string) => `Makna tujuan untuk “${form}”`, unsureHint: 'Perlu dikonfirmasi: kata ini punya beberapa makna; ketuk untuk memilih', nth: (n: number, total: number) => `Makna ${n} dari ${total}`, senses: (n: number) => `${n} makna`, meanings: 'Makna', noDefinition: '(belum ada definisi)', deleteSense: (form: string) => `Hapus makna “${form}” ini`, mergeSense: (form: string) => `Gabungkan makna “${form}” ini ke makna lain`, mergeTitle: 'Gabungkan ke…', mergeInto: (target: ReactNode) => <>Gabungkan “{target}” ke…</>, mergeCancel: 'Batalkan penggabungan', mergeConfirm: 'Konfirmasi penggabungan', mergeBody: (source: ReactNode, target: ReactNode) => <>Gabungkan “{source}” ke “{target}”: ID, progres, dan bidang tujuan dipertahankan; sumber dihapus.</>, mergeFilled: (n: number) => `isi ${n} bidang kosong`, mergeAdds: (parts: string[]) => `bawa ${parts.join(', ')} (tanpa duplikat)`, mergeRefs: (refs: string[]) => `${refs.join(', ')} akan menunjuk ke makna yang dipertahankan`, mergeDrops: (drops: string[]) => `hapus ${drops.join(', ')}`, collocationsN: (n: number) => `${n} kolokasi`, examplesN: (n: number) => `${n} contoh`, tagsN: (n: number) => `${n} tag`, findingsN: (n: number) => `${n} saran`, merging: 'Menggabungkan…', merge: 'Gabungkan', deleteTitle: 'Hapus makna ini', relations: (n: number) => `${n} hubungan`, states: (n: number) => `${n} catatan ulasan`, questions: (n: number) => `${n} soal`, passages: (n: number) => `${n} bacaan`, sessions: (n: number) => `${n} sesi latihan`, confirmDelete: 'Konfirmasi hapus', deleteBody: (form: ReactNode, wholeWord: boolean, effects: string[]) => <>{wholeWord ? <>Hapus “{form}” beserta katanya</> : <>Hapus makna “{form}” ini</>}{effects.length > 0 && `, beserta ${effects.join(', ')}`}.</>, packChanged: 'Kartu ini berbeda dari versi asli di paket (misalnya suntingan atau tag Anda). Perbedaannya tidak disimpan; jika ditambahkan lagi, yang muncul adalah versi paket.', keptRelations: (n: number) => `${n} hubungan tetap disimpan: kartu lain masih menampilkan kata ini sebagai belum ditambahkan, dan akan terhubung lagi bila ditambahkan ulang.`, refs: (refs: string[]) => `Rujukan dalam ${refs.join(', ')} dihapus; kontennya tetap ada.`, cancel: 'Batal', deleting: 'Menghapus…', delete: 'Hapus', notNow: 'Nanti', fill: 'Lengkapi', edit: 'Edit makna ini', editTitle: 'Edit', editWord: 'Edit kata (ejaan, etimologi)', wordForm: 'Kata', etymologyHint: 'Opsional: akar, imbuhan, atau asal karakter', save: 'Simpan', sameFormHint: (form: string) => `“${form}” sudah ada; gunakan Gabungkan untuk menyatukannya`, definition: 'Definisi', etymology: 'Akar / etimologi', usage: 'Penggunaan', collocations: 'Kolokasi', examples: 'Contoh', noDef: 'Belum ada definisi', noUsage: 'Belum ada catatan penggunaan', noExamples: 'Belum ada contoh', completeCard: 'Lengkapi kartu', locked: CARD_STATE_LABELS.id.locked, missingDefinition: (lang: string) => `Definisi ${lang} belum ada`, none: 'Belum ada', remove: (kind: string, form: string) => `Hapus ${kind}: ${form}`, recommended: 'Kata saran: ketuk untuk menghubungkan', suggest: 'Saran', notAddedHint: 'Belum ada di koleksi: ketuk untuk menambahkan', dottedLegend: 'Kata bergaris titik belum ada di koleksi', add: (kind: string) => `Tambah ${kind}`, addTranslation: (lang: string) => `Tambah terjemahan ${lang}`, translationLang: 'Bahasa terjemahan' },
  ko: { mergeSenses: '뜻 합치기', mergeSensesHint: '이 단어의 두 뜻이 사실 같을 때', mergeWords: '단어 합치기', mergeWordsHint: '두 단어가 사실 같은 단어일 때', back: '뒤로', moreChips: (n: number) => `${n}개 더 보기`, lessChips: '접기', otherMeanings: '다른 뜻', play: '발음 듣기', editRelations: '관계와 추천 편집', doneRelations: '관계 편집 완료', relationGraph: '관계 그래프', notes: '빠른 메모', addSense: '뜻 추가', aiFill: 'AI로 채우기', pendingLinks: (form: string, n: number) => `확인할 관계 ${n}개: “${form}”에 연결되어 있지만 어느 뜻인지 확실하지 않습니다. 번호를 누르면 연결됩니다.`, pickFor: (form: string) => `“${form}”을(를) 연결할 뜻`, unsureHint: '확인 필요: 뜻이 여러 개입니다. 눌러서 고르세요', nth: (n: number, total: number) => `${total}개 중 ${n}번째 뜻`, senses: (n: number) => `뜻 ${n}개`, meanings: '뜻', noDefinition: '(정의 없음)', deleteSense: (form: string) => `“${form}”의 이 뜻 삭제`, mergeSense: (form: string) => `“${form}”의 이 뜻을 다른 뜻에 병합`, mergeTitle: '병합 대상…', mergeInto: (target: ReactNode) => <>“{target}”의 병합 대상…</>, mergeCancel: '병합 취소', mergeConfirm: '병합 확인', mergeBody: (source: ReactNode, target: ReactNode) => <>“{source}”을(를) “{target}”에 병합합니다. 대상의 ID, 진도와 채워진 필드는 유지되고 원본은 제거됩니다.</>, mergeFilled: (n: number) => `빈 필드 ${n}개 채우기`, mergeAdds: (parts: string[]) => `${parts.join(', ')} 가져오기 (중복 제외)`, mergeRefs: (refs: string[]) => `${refs.join(', ')}이(가) 남길 뜻을 가리킵니다`, mergeDrops: (drops: string[]) => `${drops.join(', ')} 삭제`, collocationsN: (n: number) => `연어 ${n}개`, examplesN: (n: number) => `예문 ${n}개`, tagsN: (n: number) => `태그 ${n}개`, findingsN: (n: number) => `검토 제안 ${n}개`, merging: '병합 중…', merge: '병합', deleteTitle: '이 뜻 삭제', relations: (n: number) => `관계 ${n}개`, states: (n: number) => `복습 기록 ${n}개`, questions: (n: number) => `문제 ${n}개`, passages: (n: number) => `지문 ${n}개`, sessions: (n: number) => `연습 기록 ${n}개`, confirmDelete: '삭제 확인', deleteBody: (form: ReactNode, wholeWord: boolean, effects: string[]) => <>{wholeWord ? <>“{form}”과 단어를 함께 삭제합니다</> : <>“{form}”의 이 뜻을 삭제합니다</>}{effects.length > 0 && ` (함께 삭제: ${effects.join(', ')})`}.</>, packChanged: '이 카드는 콘텐츠 팩의 원본과 다릅니다(예: 수정한 내용이나 추가한 태그). 달라진 내용은 보관되지 않으며, 다시 추가하면 팩의 버전이 들어옵니다.', keptRelations: (n: number) => `관계 ${n}개는 유지됩니다. 다른 카드에 이 단어가 추가되지 않은 단어로 표시되며, 다시 추가하면 자동으로 연결됩니다.`, refs: (refs: string[]) => `${refs.join(', ')}에서 참조를 제거하며 콘텐츠는 유지됩니다.`, cancel: '취소', deleting: '삭제 중…', delete: '삭제', notNow: '나중에', fill: '입력', edit: '이 뜻 편집', editTitle: '편집', editWord: '단어 편집 (표기, 어원)', wordForm: '단어', etymologyHint: '선택: 어근, 접사 또는 한자 어원', save: '저장', sameFormHint: (form: string) => `“${form}”이(가) 이미 있습니다. 병합을 사용하세요.`, definition: '정의', etymology: '어근 / 어원', usage: '사용 설명', collocations: '연어', examples: '예문', noDef: '정의 없음', noUsage: '사용 설명 없음', noExamples: '예문 없음', completeCard: '카드 정보 채우기', locked: CARD_STATE_LABELS.ko.locked, missingDefinition: (lang: string) => `${lang} 정의 없음`, none: '없음', remove: (kind: string, form: string) => `${kind} 제거: ${form}`, recommended: '추천 단어: 눌러서 연결', suggest: '추천', notAddedHint: '아직 보관함에 없음: 눌러서 추가', dottedLegend: '점선 단어는 아직 보관함에 없습니다', add: (kind: string) => `${kind} 추가`, addTranslation: (lang: string) => `${lang} 번역 추가`, translationLang: '번역 언어' },
})


interface DetailProps {
  /** 新增這個詞的另一個意思；沒給就不顯示按鈕 */
  onAddSense?: () => void
  graph: ContentGraph
  lexeme: Lexeme
  settings: Settings
  /** 從別的詞跳過來時，捲到並標示這個詞義 */
  focusSenseId?: string
  /** 只顯示 focusSenseId 那一個意思（卡庫清單點單一意思時） */
  onlySense?: boolean
  /** 內容包預覽顯示缺資料狀態，但不提供編輯或複習控制。 */
  showPreviewLock?: boolean
  onNavigate?: (senseId: string) => void
  /** 這個詞合併到另一個詞之後（打開目標詞） */
  onMerged?: (targetId: string) => void
  /** 刪掉一個意思之後、重新載入之前（書籤回到前一張卡） */
  onDeleted?: (senseId: string) => void
  /** 提供時可以補資料、新增與刪除關係 */
  onChange?: () => Promise<void>
  /** 提供時，要學的詞的每個意思顯示單字卡的複習狀態與熟練度 */
  progress?: ReviewState[]
  today?: string
  /** 手機：標題列的「⋯」。提供時，學習進度、標籤、編輯與關係圖收進從底部滑出的選單 */
  menu?: DetailMenu
}

export interface DetailMenu {
  open: boolean
  close: () => void
  /** 選單標題下的一行說明 */
  note?: string
}

/** 詞的詳情：依詞義分組，每一組是一個定義、它的同義詞、反義詞、翻譯，以及以它為中心的局部圖。 */
export function WordDetail({ graph, lexeme, settings, focusSenseId, onlySense, showPreviewLock, onNavigate, onMerged, onDeleted, onAddSense, onChange, progress, today, menu }: DetailProps) {
  const m = useMessages(M)
  const lang = useUiLang()
  const pos = useMessages(PART_OF_SPEECH_LABELS)
  const states_ = useMessages(CARD_STATE_LABELS)
  const langData = useMessages(LANG_DATA_LABELS)
  const allSenses = graph.sensesOf(lexeme.id)
  // 一詞多義時，意思上方一排分頁，一次只看一個意思（從連結跳過來時停在那個意思）
  const [editingLexeme, setEditingLexeme] = useState(false)
  const [tab, setTab] = useState(() => (allSenses.some((s) => s.id === focusSenseId) ? focusSenseId! : allSenses[0]?.id))
  // 只看一個意思，但那個意思已經不在（例：剛併進另一個意思）時，改回整個詞
  // 手機可以左右滑到其他意思，所以整個詞都放進來，從指定的意思開始
  const phone = usePhone()
  const only = onlySense && !phone && allSenses.some((s) => s.id === focusSenseId)
  const tabbed = !only && allSenses.length > 1
  const active = allSenses.find((s) => s.id === tab) ?? allSenses[0]
  // 手機一頁只講一個意思，左右滑換意思，最下面也列出其他意思；不常用的收進「⋯」
  const paged = phone && tabbed
  const pager = useSensePager(allSenses.map((s) => s.id), active?.id, paged, setTab)
  const sheet = phone ? menu : undefined
  const root = useRef<HTMLDivElement>(null)
  const others = paged ? allSenses.filter((s) => s.id !== active?.id) : []
  const openOther = (id: string) => {
    pager.go(id, false)
    for (let box = root.current?.parentElement; box; box = box.parentElement) {
      box.scrollTop = 0
      if (box.tagName === 'DIALOG') break
    }
  }
  const senses = only ? allSenses.filter((s) => s.id === focusSenseId) : tabbed && !paged && active ? [active] : allSenses
  const states = useMemo(() => progressMap(progress ?? []), [progress])
  // 卡庫裡每個詞義都是一張卡（翻譯詞、AI 推薦的詞也是，沒有定義就是已鎖定）
  const isCard = !!progress && !!today
  const showLanguage = settings.langs.length !== 1 || lexeme.lang !== settings.langs[0]
  // 一詞多義時，標題下多一行整個詞的卡片摘要；各意思的狀態列仍在各自的組裡
  const summary =
    isCard && allSenses.length > 1
      ? wordCardSummary(
          allSenses.map((sense) => ({
            state: states.get(senseKey(sense.id)),
            locked: graph.missing(sense.id, settings.systemLang).length > 0,
          })),
          today!,
          lang,
        )
      : undefined
  /** 整個詞的動作：桌面在標題右邊，手機收進「⋯」 */
  const wordActions = (
    <>
      {onChange && (
        <button
          type="button"
          className={`icon-button word-form-edit${editingLexeme ? ' is-active' : ''}`}
          aria-label={m.editWord}
          title={m.editWord}
          onClick={() => {
            setEditingLexeme((v) => !v)
            menu?.close()
          }}
        >
          <Icon name="edit" size={16} />
        </button>
      )}
      {onChange && onAddSense && (
        <button type="button" className="icon-button word-add-sense" aria-label={m.addSense} title={m.addSense} onClick={() => {
            menu?.close()
            onAddSense()
          }}>
          <Icon name="plus" size={16} />
        </button>
      )}
      {onChange && !sheet && <MergeWord key={`m:${lexeme.id}`} graph={graph} lexeme={lexeme} settings={settings} onChange={onChange} onMerged={onMerged} />}
    </>
  )
  return (
    <div className={sheet ? 'word-detail with-menu' : 'word-detail'} ref={root}>
      <header className="word-header">
        <div className="word-header-main">
          <h2 lang={lexeme.lang} className={lexeme.form.length > 16 ? 'is-long' : undefined}>{lexeme.form}</h2>
          {phone && canSpeak() && (
            <button type="button" className="icon-button word-speak" aria-label={m.play} title={m.play} onClick={() => speak(lexeme.form, lexeme.lang)}>
              <Icon name="volume" size={18} />
            </button>
          )}
          {!sheet && wordActions}
        </div>
        {editingLexeme && onChange ? (
          <LexemeEditor
            key={`le:${lexeme.id}:${lexeme.updatedAt}`}
            graph={graph}
            lexeme={lexeme}
            systemLang={settings.systemLang}
            onChange={onChange}
            onDone={() => setEditingLexeme(false)}
          />
        ) : (
          <>
            <p className="word-header-meta">
              {showLanguage && <span className="badge">{languageName(lexeme.lang)}</span>}
              {Object.entries(lexeme.langData ?? {}).map(([key, value]) =>
                key in langData && typeof value === 'string' ? (
                  <span key={key} className="badge">
                    {langData[key]} {value}
                  </span>
                ) : null,
              )}
              <span className="muted small">
                {only && allSenses.length > 1
                  ? m.nth(allSenses.findIndex((s) => s.id === focusSenseId) + 1, allSenses.length)
                  : (summary ?? m.senses(allSenses.length))}
              </span>
            </p>
            {lexeme.etymology && (
              <p className="word-etymology">
                <span className="sense-field-label">{m.etymology}</span>
                <span>{lexeme.etymology}</span>
              </p>
            )}
          </>
        )}
      </header>
      {onChange && <PendingLinks graph={graph} lexeme={lexeme} settings={settings} onChange={onChange} />}
      <div className={tabbed ? 'word-senses tabbed' : 'word-senses'}>
        {tabbed && !phone && (
          <nav className="sense-nav" aria-label={m.meanings}>
            {allSenses.map((sense) => {
              const status = isCard ? senseCardState(states.get(senseKey(sense.id)), graph.missing(sense.id, settings.systemLang).length > 0) : undefined
              const current = sense.id === active?.id
              return (
                <button
                  key={sense.id}
                  type="button"
                  aria-current={current ? 'true' : undefined}
                  className={current ? 'sense-nav-item active' : 'sense-nav-item'}
                  onClick={() => setTab(sense.id)}
                >
                  <span className="sense-nav-head">
                    <span className="sense-mark">{senseMark(graph, sense.id)}</span>
                    {sense.partOfSpeech && <span className="sense-nav-pos">{pos[sense.partOfSpeech]}</span>}
                    {sense.pronunciation && <span className="sense-nav-pron">{sense.pronunciation}</span>}
                    {status && <span className={`status-dot ${status}`} title={states_[status]} />}
                  </span>
                  <span className="sense-nav-gloss">{senseGloss(graph, { lexeme, sense }, settings) || m.noDefinition}</span>
                </button>
              )
            })}
          </nav>
        )}
        {paged && (
          <nav className="sense-dots" aria-label={m.meanings}>
            <span className="sense-dots-row">
              {allSenses.map((sense, i) => (
                <button
                  key={sense.id}
                  type="button"
                  className="sense-dot"
                  aria-label={m.nth(i + 1, allSenses.length)}
                  aria-current={sense.id === active?.id ? 'true' : undefined}
                  onClick={() => pager.go(sense.id)}
                />
              ))}
            </span>
            <span className="muted small" aria-hidden="true">
              {allSenses.findIndex((s) => s.id === active?.id) + 1} / {allSenses.length}
            </span>
          </nav>
        )}
        <ol className={paged ? 'sense-groups paged' : 'sense-groups'} ref={pager.ref}>
          {senses.map((sense) => (
            <SenseGroup
              key={sense.id}
              graph={graph}
              word={{ lexeme, sense }}
              settings={settings}
              focused={!only && !tabbed && sense.id === focusSenseId}
              onNavigate={onNavigate}
              onChange={onChange}
              onDeleted={onDeleted}
              menu={sheet && { ...sheet, open: sheet.open && (!paged || sense.id === active?.id), wordActions, onWordMerged: onMerged }}
              inert={paged && sense.id !== active?.id}
              showPreviewLock={showPreviewLock}
              card={isCard ? { state: states.get(senseKey(sense.id)), today: today! } : undefined}
              onSenseMerged={(id) => {
                menu?.close()
                setTab(id)
                if (only) onNavigate?.(id)
              }}
            />
          ))}
        </ol>
      </div>
      {others.length > 0 && (
        <section className="other-senses">
          <h3>{m.otherMeanings}</h3>
          {others.map((sense) => {
            const status = isCard ? senseCardState(states.get(senseKey(sense.id)), graph.missing(sense.id, settings.systemLang).length > 0) : undefined
            return (
              <button key={sense.id} type="button" className="other-sense" onClick={() => openOther(sense.id)}>
                <span className="other-sense-head">
                  {sense.partOfSpeech && pos[sense.partOfSpeech]}
                  {status && <span className={`status-dot ${status}`}>{states_[status]}</span>}
                </span>
                <span className="other-sense-gloss">{senseGloss(graph, { lexeme, sense }, settings) || m.noDefinition}</span>
              </button>
            )
          })}
        </section>
      )}
    </div>
  )
}

/**
 * 待確認的連結：這個詞有好幾個意思時，連到同拼法未註冊詞的關係不知道要接哪一個；逐條列出來，選了意思就變成正常的關係。
 * 只有一個意思時存檔就自動接上（shared/placeholders.ts 的 adoptPlaceholders），不會出現這一塊。
 */
function PendingLinks({ graph, lexeme, settings, onChange }: { graph: ContentGraph; lexeme: Lexeme; settings: Settings; onChange: () => Promise<void> }) {
  const m = useMessages(M)
  const rel = useMessages(RELATION_LABELS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = pendingPlaceholdersFor(graph.content, lexeme)
    .filter((l) => graph.unsureWord(l.id))
    .flatMap((l) => graph.sensesOf(l.id))
    .flatMap((s) => graph.neighbors(s.id).map((link) => ({ placeholderId: s.id, link })))
  if (!pending.length) return null
  const choices = graph.registeredForms(lexeme.lang, lexeme.form).flatMap((l) => graph.sensesOf(l.id).map((sense) => ({ lexeme: l, sense })))
  const attach = async (placeholderId: string, link: Neighbor, senseId: string) => {
    setBusy(true)
    setError(undefined)
    try {
      await api.adoptPlaceholder(placeholderId, senseId, link.relation)
      await onChange()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="pending-links" aria-busy={busy}>
      <p>{m.pendingLinks(lexeme.form, pending.length)}</p>
      {/* 意思只列一次，每條關係用編號選 */}
      <ol className="pending-meanings">
        {choices.map((w, i) => (
          <li key={w.sense.id}>
            <span className="sense-mark" aria-hidden="true">{circled(i + 1)}</span>
            <span>{senseGloss(graph, w, settings) || m.noDefinition}</span>
          </li>
        ))}
      </ol>
      <ul>
        {pending.map(({ placeholderId, link }) => {
          const gloss = senseGloss(graph, link, settings)
          const count = choices.filter((w) => w.sense.id !== link.sense.id).length
          // 六個以內排一排，更多就平均分成兩排；手機一排最多三個。避免最後一個自己掉到下一排
          const columns = {
            '--pick-columns': count <= 6 ? count : Math.min(6, Math.ceil(count / 2)),
            '--pick-columns-narrow': count === 4 ? 2 : Math.min(3, count),
          } as CSSProperties
          return (
            <li key={`${placeholderId}:${link.kind}:${link.sense.id}`}>
              <span className="pending-link-word">
                <span className={`pending-kind relation-${link.kind}`}>{rel[link.kind]}</span>
                <strong lang={link.lexeme.lang}>{senseTitle(graph, link)}</strong>
                {gloss && <span className="pending-gloss muted small">{gloss}</span>}
              </span>
              <span className="pending-picks" style={columns} role="group" aria-label={m.pickFor(link.lexeme.form)}>
                {choices.map((w, i) => {
                  if (w.sense.id === link.sense.id) return null
                  const meaning = senseGloss(graph, w, settings) || m.noDefinition
                  return (
                    <button
                      key={w.sense.id}
                      type="button"
                      className="pending-pick"
                      disabled={busy}
                      title={meaning}
                      aria-label={`${i + 1}. ${meaning}`}
                      onClick={() => void attach(placeholderId, link, w.sense.id)}
                    >
                      {i + 1}
                    </button>
                  )
                })}
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}

/** 編輯詞條本身（lexemeSchema：拼寫、詞根／詞源）；ID 不變，底下的意思、關係與進度全部保留，寫入仍走 /api/import。 */
function LexemeEditor({
  graph,
  lexeme,
  systemLang,
  onChange,
  onDone,
}: {
  graph: ContentGraph
  lexeme: Lexeme
  systemLang: string
  onChange: () => Promise<void>
  onDone: () => void
}) {
  const m = useMessages(M)
  const [form, setForm] = useState(lexeme.form)
  const [etymology, setEtymology] = useState(lexeme.etymology ?? '')
  const [aiOpen, setAiOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const trimmed = form.trim()
  const duplicate =
    trimmed && trimmed.toLowerCase() !== lexeme.form.toLowerCase()
      ? graph.lexemesByForm(lexeme.lang, trimmed).some((l) => l.id !== lexeme.id)
      : false

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!trimmed) return
    const nextEtym = etymology.trim() || undefined
    if (trimmed === lexeme.form && nextEtym === lexeme.etymology) {
      onDone()
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const { etymology: _e, ...rest } = lexeme
      const updated: Lexeme = {
        ...rest,
        form: trimmed,
        ...(nextEtym ? { etymology: nextEtym } : {}),
      }
      await api.importContent(toExchangeFile({ lexemes: [updated], senses: [], relations: [] }), {
        resolutions: { [`lexemes:${lexeme.id}`]: 'incoming' },
      })
      onDone()
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="lexeme-editor" onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key === 'Escape') onDone() }}>
      {aiOpen ? (
        <AiWordFillPanel
          graph={graph}
          lexemeId={lexeme.id}
          systemLang={systemLang}
          current={{ form, etymology }}
          onFill={(fill, replace) => {
            if (fill.form && (replace || !form.trim())) setForm(fill.form)
            if (fill.etymology && (replace || !etymology.trim())) setEtymology(fill.etymology)
          }}
          onClose={() => setAiOpen(false)}
        />
      ) : (
        <div className="sense-editor-head">
          <button type="button" className="ghost-button small ai-fill-open" onClick={() => setAiOpen(true)}>
            <Icon name="sparkle" size={14} /> {m.aiFill}
          </button>
        </div>
      )}
      <label className="field">
        <span className="field-label">{m.wordForm}</span>
        <input lang={lexeme.lang} value={form} autoFocus required onChange={(e) => setForm(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">{m.etymology}</span>
        <input placeholder={m.etymologyHint} value={etymology} onChange={(e) => setEtymology(e.target.value)} />
      </label>
      {duplicate && <p className="muted small">{m.sameFormHint(trimmed)}</p>}
      {error && <p className="error-text small">{error}</p>}
      <div className="form-actions">
        <button type="button" className="link small" disabled={busy} onClick={onDone}>
          {m.cancel}
        </button>
        <button type="submit" className="primary small" disabled={busy || !trimmed}>
          {m.save}
        </button>
      </div>
    </form>
  )
}

/**
 * 刪除一個意思（卡庫所有操作的單位都是意思）：先問伺服器會影響什麼，列出來確認後才刪；
 * 是詞的最後一個意思時詞也一起刪（shared/deleteSense.ts）。回傳狀態列上的按鈕與下面的確認框。
 */
function useSenseDelete(word: WordSense, mark: string, onChange?: () => Promise<void>, onDeleted?: (senseId: string) => void): { button?: ReactNode; panel?: ReactNode } {
  const m = useMessages(M)
  const [impact, setImpact] = useState<SenseDeletion & PackChanged>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  if (!onChange) return {}
  const { lexeme, sense } = word

  async function run(dryRun: boolean) {
    setBusy(true)
    setError(undefined)
    try {
      const res = await api.deleteSense(sense.id, dryRun)
      if (dryRun) setImpact(res.impact)
      else {
        onDeleted?.(sense.id)
        await onChange!()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const button = (
    <button
      type="button"
      className="icon-button sense-delete"
      aria-label={m.deleteSense(lexeme.form)}
      title={m.deleteTitle}
      disabled={busy || !!impact}
      onClick={() => void run(true)}
    >
      <Icon name="trash" size={15} />
    </button>
  )
  if (!impact) return { button, panel: error ? <p className="error-text small">{error}</p> : undefined }
  const effects = [
    impact.relations && m.relations(impact.relations),
    impact.reviewStates && m.states(impact.reviewStates),
  ].filter((x): x is string => !!x)
  const refs = [
    impact.questions && m.questions(impact.questions),
    impact.passages && m.passages(impact.passages),
    impact.practiceSessions && m.sessions(impact.practiceSessions),
  ].filter((x): x is string => !!x)
  const panel = (
    <div className="word-delete-confirm" role="alertdialog" aria-label={m.confirmDelete}>
      <p>{m.deleteBody(<strong lang={lexeme.lang}>{lexeme.form}{mark}</strong>, impact.lexemeDeleted, effects)}</p>
      {!!impact.packChanged && <p>{m.packChanged}</p>}
      {impact.relationsKept > 0 && <p className="muted small">{m.keptRelations(impact.relationsKept)}</p>}
      {refs.length > 0 && <p className="muted small">{m.refs(refs)}</p>}
      {error && <p className="error-text small">{error}</p>}
      <div className="form-actions">
        <button type="button" className="ghost-button" disabled={busy} onClick={() => setImpact(undefined)}>
          {m.cancel}
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => void run(false)}>
          {busy ? m.deleting : m.delete}
        </button>
      </div>
    </div>
  )
  return { button, panel }
}

/**
 * 合併同一個詞的兩個意思：在要拿掉的意思上按「合併到…」，選要留下的意思 → 先看影響 → 確認（shared/mergeSenses.ts）。
 * 詞只有一個意思時不顯示。回傳狀態列上的按鈕與下面的選擇／確認框；合併後 onMerged 收到留下的意思。
 */
function useSenseMerge(
  graph: ContentGraph,
  word: WordSense,
  settings: Settings,
  onChange?: () => Promise<void>,
  onMerged?: (senseId: string) => void,
): { button?: ReactNode; panel?: ReactNode; start?: () => void; close?: () => void } {
  const m = useMessages(M)
  const [open, setOpen] = useState(false)
  const [impact, setImpact] = useState<SenseMerge>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { lexeme, sense } = word
  const others = graph.sensesOf(lexeme.id).filter((s) => s.id !== sense.id)
  if (!onChange || !others.length) return {}

  const close = () => {
    setOpen(false)
    setImpact(undefined)
    setError(undefined)
  }
  async function run(targetId: string, dryRun: boolean) {
    setBusy(true)
    setError(undefined)
    try {
      const res = await api.mergeSenses(sense.id, targetId, dryRun)
      if (dryRun) setImpact(res.impact)
      else {
        close()
        await onChange!()
        onMerged?.(targetId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const label = (id: string) => (
    <strong lang={lexeme.lang}>
      {lexeme.form}
      {senseMark(graph, id)}
    </strong>
  )
  const button = (
    <button
      type="button"
      className={`icon-button sense-merge${open ? ' is-active' : ''}`}
      aria-label={m.mergeSense(lexeme.form)}
      title={m.mergeTitle}
      disabled={busy}
      onClick={() => (open ? close() : setOpen(true))}
    >
      <Icon name="merge" size={15} />
    </button>
  )
  const start = () => setOpen(true)
  if (!open) return { button, start }
  if (impact) {
    const adds = [
      impact.relations > 0 && m.relations(impact.relations),
      impact.collocations > 0 && m.collocationsN(impact.collocations),
      impact.examples > 0 && m.examplesN(impact.examples),
      impact.tags > 0 && m.tagsN(impact.tags),
    ].filter((x): x is string => !!x)
    const refs = [
      impact.questions > 0 && m.questions(impact.questions),
      impact.passages > 0 && m.passages(impact.passages),
      impact.practiceSessions > 0 && m.sessions(impact.practiceSessions),
    ].filter((x): x is string => !!x)
    const drops = [
      impact.reviewStates > 0 && m.states(impact.reviewStates),
      impact.findings > 0 && m.findingsN(impact.findings),
    ].filter((x): x is string => !!x)
    const effects = [
      impact.filled.length > 0 && m.mergeFilled(impact.filled.length),
      adds.length > 0 && m.mergeAdds(adds),
      refs.length > 0 && m.mergeRefs(refs),
      drops.length > 0 && m.mergeDrops(drops),
    ].filter((x): x is string => !!x)
    const panel = (
      <div className="word-merge-panel" role="alertdialog" aria-label={m.mergeConfirm}>
        <p>{m.mergeBody(label(impact.sourceId), label(impact.targetId))}</p>
        {effects.length > 0 && (
          <ul className="merge-effects muted small">
            {effects.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {error && <p className="error-text small">{error}</p>}
        <div className="form-actions">
          <button type="button" className="ghost-button" disabled={busy} onClick={close}>
            {m.cancel}
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void run(impact.targetId, false)}>
            {busy ? m.merging : m.merge}
          </button>
        </div>
      </div>
    )
    return { button, panel, close }
  }
  const panel = (
    <div className="word-merge-panel">
      <div className="word-merge-head">
        <span>{m.mergeInto(label(sense.id))}</span>
        <button type="button" className="icon-button" aria-label={m.mergeCancel} onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <ul className="merge-results">
        {others.map((s) => (
          <li key={s.id}>
            <button type="button" disabled={busy} onClick={() => void run(s.id, true)}>
              <span lang={lexeme.lang} className="word-title">
                {lexeme.form}
                {senseMark(graph, s.id)}
              </span>
              <span className="muted small">{senseGloss(graph, { lexeme, sense: s }, settings) || m.noDefinition}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="error-text small">{error}</p>}
    </div>
  )
  return { button, panel, close }
}

interface GroupProps {
  /** 手機左右滑動時，畫面外的意思：不能操作，也不會被讀出來 */
  inert?: boolean
  graph: ContentGraph
  word: WordSense
  settings: Settings
  focused?: boolean
  onNavigate?: (senseId: string) => void
  onChange?: () => Promise<void>
  /** 複習卡背面：只看這一組，不能編輯 */
  compact?: boolean
  showPreviewLock?: boolean
  /** 這個意思是一張單字卡時：它的進度，用來顯示狀態與熟練度 */
  card?: { state?: ReviewState; today: string }
  /** 這個意思併進同一個詞的另一個意思之後（切到留下的意思） */
  onSenseMerged?: (senseId: string) => void
  onDeleted?: (senseId: string) => void
  /** 手機的「⋯」選單（WordDetail） */
  menu?: DetailMenu & { wordActions: ReactNode; onWordMerged?: (targetId: string) => void }
}

/** 一個定義組：定義、例句、關係與局部圖。 */
export function SenseGroup({ graph, word, settings, focused, onNavigate, onChange, compact, showPreviewLock, card, onSenseMerged, onDeleted, menu, inert }: GroupProps) {
  const m = useMessages(M)
  const pos = useMessages(PART_OF_SPEECH_LABELS)
  const reg = useMessages(REGISTER_LABELS)
  const { lexeme, sense } = word
  const [editing, setEditing] = useState(false)
  const [editingRelations, setEditingRelations] = useState(false)
  const [graphOpen, setGraphOpen] = useState(false)
  // 手機的「⋯」：先按「合併」，再選合併意思或合併詞彙；選的時候只顯示這一步
  const [merging, setMerging] = useState<'choose' | 'word'>()
  const notes = useContext(NotesToggle)
  // 單語看每張卡：詞和系統語言同語言時不顯示翻譯
  const mono = lexeme.lang === settings.systemLang
  const note = noteIn(word, settings.systemLang)
  // 定義用系統語言（母語）顯示；詞本身語言的定義有的話放在下面當參考
  const systemDefinition = definitionIn(word, settings.systemLang)
  const ownDefinition = lexeme.lang !== settings.systemLang ? sense.definition : undefined
  const missing = graph.missing(sense.id, settings.systemLang)
  // 已鎖定（缺資料）的卡蓋一層模糊；點了才展開補資料
  const locked = !!card && !compact && senseCardState(card.state, missing.length > 0) === 'locked'
  const [opened, setOpened] = useState(false)
  const [startAfterFill, setStartAfterFill] = useState(false)
  const mark = senseMark(graph, sense.id)
  const editable = !!onChange && !compact
  const del = useSenseDelete(word, mark, editable ? onChange : undefined, onDeleted)
  const merge = useSenseMerge(graph, word, settings, editable ? onChange : undefined, onSenseMerged)
  // 標籤標在這個意思（這張卡）上
  const knownTags = useMemo(() => tagCounts(graph.content.senses.map((s) => s.tags)).map((t) => t.tag), [graph])
  const saveTags = async (tags: string[]) => {
    await api.importContent(toExchangeFile({ lexemes: [], senses: [{ ...sense, tags }], relations: [] }), {
      resolutions: { [`senses:${sense.id}`]: 'incoming' },
    })
    await onChange?.()
  }
  const tagEditor = !compact ? <TagEditor tags={sense.tags} known={knownTags} onSave={editable ? saveTags : undefined} /> : null
  // 編輯和刪除一樣以意思為單位，放在狀態列最右邊（缺資料時用鎖住的補資料表單，不顯示編輯）
  const editButton =
    editable && !missing.length ? (
      <button type="button" className="icon-button sense-edit" aria-label={m.edit} title={m.editTitle} disabled={editing} onClick={() => {
        setEditing(true)
        menu?.close()
      }}>
        <Icon name="edit" size={15} />
      </button>
    ) : undefined
  const closeMenu = () => {
    setMerging(undefined)
    merge.close?.()
    menu?.close()
  }
  const actions = (
    <>
      {editButton}
      {!menu && merge.button}
      {del.button}
    </>
  )

  /** 相關題目、複習狀態與這個意思的動作：桌面在定義上面，手機收進「⋯」 */
  const manage = (
    <>
      {card && onChange && !compact && !locked && <RelatedQuestions graph={graph} senseId={sense.id} form={lexeme.form} settings={settings} onChange={onChange} />}
      {card && onChange && !compact && (
        <CardStatusControl
          item={{ itemType: 'sense', itemId: sense.id }}
          state={card.state}
          today={card.today}
          locked={missing.length > 0}
          onChange={onChange}
          extra={actions}
          below={
            <>
              {!menu && merge.panel}
              {del.panel}
            </>
          }
        />
      )}
      {!card && editable && (
        <div className="card-status">
          <div className="card-status-row">
            <div className="card-status-actions">{actions}</div>
          </div>
          {!menu && merge.panel}
          {del.panel}
        </div>
      )}
    </>
  )

  return (
    <li
      className={['sense-group', focused ? 'focused' : '', locked ? 'is-locked' : ''].filter(Boolean).join(' ')}
      id={`sense-${sense.id}`}
      inert={inert || undefined}
      ref={focused ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
    >
      {(mark || compact || sense.partOfSpeech || sense.pronunciation || sense.register || tagEditor || card) && (
        <div className="word-head">
          {mark && !compact && <span className="sense-mark">{mark}</span>}
          {compact && (
            <span className="form" lang={lexeme.lang}>
              {lexeme.form}
            </span>
          )}
          {sense.partOfSpeech && <span className="badge pos">{pos[sense.partOfSpeech]}</span>}
          {sense.register && <span className="badge">{reg[sense.register]}</span>}
          {sense.pronunciation && <span className="pron">{sense.pronunciation}</span>}
          {!menu && tagEditor && <span className="sense-tags">{tagEditor}</span>}
          {!menu && card && !compact && <CopyId id={sense.id} />}
        </div>
      )}
      {showPreviewLock && missing.length > 0 && (
        <p><span className="state-chip locked">{m.locked}</span>{' '}<MissingBadge missing={missing} settings={settings} /></p>
      )}
      {menu ? (
        <>
          {card && onChange && (
            <CardStatusControl item={{ itemType: 'sense', itemId: sense.id }} state={card.state} today={card.today} locked={missing.length > 0} onChange={onChange} brief />
          )}
          <Modal open={menu.open} onClose={closeMenu} title={lexeme.form} subtitle={menu.note} className="card-sheet">
            {merge.panel ?? (merging === 'word' && onChange ? (
              <MergeWord graph={graph} lexeme={lexeme} settings={settings} onChange={onChange} onMerged={(id) => {
                closeMenu()
                menu.onWordMerged?.(id)
              }} onClose={() => setMerging(merge.start && 'choose')} />
            ) : merging === 'choose' ? (
              <div className="merge-choices">
                <button type="button" className="link" onClick={() => setMerging(undefined)}>
                  <Icon name="back" size={15} /> {m.back}
                </button>
                {([['sense', m.mergeSenses, m.mergeSensesHint], ['word', m.mergeWords, m.mergeWordsHint]] as const).map(([kind, title, hint]) => (
                  <button key={kind} type="button" className="more-item" onClick={() => (kind === 'word' ? setMerging('word') : merge.start?.())}>
                    <span className="more-item-text">
                      <strong>{title}</strong>
                      <span className="muted small">{hint}</span>
                    </span>
                    <Icon name="chevronDown" size={16} className="more-item-go" />
                  </button>
                ))}
              </div>
            ) : (<>
            {manage}
            <div className="sheet-actions">
              {editable && !locked && (
                <button
                  type="button"
                  className="icon-button"
                  title={editingRelations ? m.doneRelations : m.editRelations}
                  onClick={() => {
                    setEditingRelations((v) => !v)
                    menu.close()
                  }}
                >
                  <Icon name="graph" size={16} />
                </button>
              )}
              {menu.wordActions}
              {editable && (
                <button type="button" className="icon-button" title={m.merge} onClick={() => setMerging(merge.start ? 'choose' : 'word')}>
                  <Icon name="merge" size={16} />
                </button>
              )}
              {notes && (
                <button
                  type="button"
                  className="icon-button"
                  title={m.notes}
                  onClick={() => {
                    menu.close()
                    notes.toggle()
                  }}
                >
                  <Icon name="note" size={16} />
                </button>
              )}
            </div>
            <CopyId id={sense.id} />
            </>))}
          </Modal>
        </>
      ) : (
        manage
      )}
      {locked && onChange && opened && (
        <div className="locked-panel">
          <SenseEditor
            key={sense.id}
            graph={graph}
            word={word}
            settings={settings}
            badge={<MissingBadge missing={missing} settings={settings} />}
            activate={!card?.state ? { checked: startAfterFill, set: setStartAfterFill } : undefined}
            cancelLabel={m.notNow}
            submitLabel={m.fill}
            onChange={onChange}
            onDone={() => setOpened(false)}
          />
        </div>
      )}
      <div className="sense-lockable">
      <div className={locked ? 'sense-body locked' : 'sense-body'} inert={locked || undefined}>
      {editing && onChange ? (
        <SenseEditor graph={graph} word={word} settings={settings} onChange={onChange} onDone={() => setEditing(false)} />
      ) : (
        <>
          <div className="sense-field field-definition">
          {!compact && <span className="sense-field-label">{m.definition}</span>}
          {(systemDefinition || ownDefinition) ? (
            <div className="sense-definition">
              {systemDefinition && <p lang={settings.systemLang}>{systemDefinition}</p>}
              {ownDefinition && (
                <p className="definition-source" lang={lexeme.lang}>
                  {ownDefinition}
                </p>
              )}
            </div>
          ) : !compact && <p className="sense-empty">{m.noDef}</p>}
          </div>
          {(note || !compact) && <div className="sense-field field-usage">
          {!compact && <span className="sense-field-label">{m.usage}</span>}
          {note && (
            <div className="sense-note">
              {compact && <span className="sense-note-label">{m.usage}</span>}
              <p lang={settings.systemLang}>{note}</p>
            </div>
          )}
          {!note && !compact && <p className="sense-empty">{m.noUsage}</p>}
          </div>}
          {(sense.collocations?.length ?? 0) > 0 && (
            <div className="sense-field field-collocations">
              <span className="sense-field-label">{m.collocations}</span>
              <ul className="collocations">
                {sense.collocations!.map((col, i) => (
                  <li key={i} className="collocation-chip">
                    <span lang={lexeme.lang}>{col}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(sense.examples.length > 0 || !compact) && <div className="sense-field field-examples">
          {!compact && <span className="sense-field-label">{m.examples}</span>}
          {sense.examples.length > 0 && (
            <ul className="examples">
              {sense.examples.map((ex, i) => {
                const translation = mono ? undefined : ex.translations?.[settings.systemLang]
                return (
                  <li key={i} className="example">
                    <span lang={lexeme.lang}>{ex.text}</span>
                    {translation && <span className="example-translation">{translation}</span>}
                  </li>
                )
              })}
            </ul>
          )}
          {!sense.examples.length && !compact && <p className="sense-empty">{m.noExamples}</p>}
          </div>}
          {onChange && missing.length > 0 && !locked && <FillMissing key={sense.id} graph={graph} word={word} settings={settings} onChange={onChange} />}
        </>
      )}
      <RelationList graph={graph} word={word} settings={settings} onNavigate={onNavigate} onChange={compact || (menu && !editingRelations) ? undefined : onChange} preview={showPreviewLock} fixed={!menu || editingRelations} />
      {menu && editingRelations && (
        <button type="button" className="primary relations-done" onClick={() => setEditingRelations(false)}>
          {m.doneRelations}
        </button>
      )}
      {/* 局部圖只在卡庫看；複習卡（compact）不放，卡片才不會太長 */}
      {!compact && !menu && <LocalGraph graph={graph} senseId={sense.id} settings={settings} onNavigate={onNavigate} />}
      {menu && !editingRelations && graph.neighbors(sense.id).length > 0 && (
        <details className="relation-graph" open={graphOpen} onToggle={(e) => setGraphOpen(e.currentTarget.open)}>
          <summary>
            <Icon name="graph" size={18} /> {m.relationGraph}
            <Icon name="chevronDown" size={16} />
          </summary>
          {graphOpen && <LocalGraph graph={graph} senseId={sense.id} settings={settings} onNavigate={onNavigate} />}
        </details>
      )}
      {menu && tagEditor && <div className="sense-tags">{tagEditor}</div>}
      </div>
      {locked && !opened && (
        <button type="button" className="locked-cover" onClick={() => setOpened(true)}>
          <span className="locked-cover-icon" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <strong>{m.locked}</strong>
          <span className="small">{m.missingDefinition(languageName(settings.systemLang))}</span>
          <span className="small">{m.completeCard}</span>
        </button>
      )}
      </div>
    </li>
  )
}

/** 一類關係的標籤。手機上最多兩行，放不下的收成「+N」，點了展開；桌面與編輯時全部列出。 */
function RelationChips({ count, fold, children }: { count: number; fold: boolean; children: (hidden: (i: number) => string) => ReactNode }) {
  const m = useMessages(M)
  const [open, setOpen] = useState(false)
  const { ref, shown } = useChipLines(count, fold)
  const rest = count - shown
  return (
    <dd ref={ref}>
      {children((i) => (!open && i >= shown ? ' folded' : ''))}
      {rest > 0 && (
        <button type="button" className="chip-more" aria-expanded={open} aria-label={open ? undefined : m.moreChips(rest)} onClick={() => setOpen((v) => !v)}>
          {open ? m.lessChips : `+${rest}`}
        </button>
      )}
    </dd>
  )
}

interface RelationProps {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  onNavigate?: (senseId: string) => void
  /** 提供時可以新增、刪除關係，並顯示推薦單字 */
  onChange?: () => Promise<void>
  fixed?: boolean
  /** 內容包預覽：未註冊的詞沒有卡可看、也不能在這裡新增，只顯示拼法 */
  preview?: boolean
}

/**
 * 一個詞義的關係清單，依同義、翻譯、反義、容易混淆分組。
 * 增刪是樂觀更新：畫面先變、背景寫入，可以連續點；失敗就還原並顯示錯誤。
 * 可編輯時每組下面有「推薦單字」（只走一層的圖譜推薦，點了才連上）與新增按鈕；刪除時兩邊一起消失。
 */
function RelationList({ graph, word, settings, onNavigate, onChange, fixed, preview }: RelationProps) {
  const m = useMessages(M)
  const rel = useMessages(RELATION_LABELS)
  const phone = usePhone()
  const [adding, setAdding] = useState<RelationKind>()
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  // 樂觀更新：點了先改畫面，寫入與重新讀取在背景做；全部做完才清掉，那時圖已經是最新的
  const running = useRef(0)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const [added, setAdded] = useState<{ kind: RelationKind; target: Target }[]>([])
  const senseId = word.sense.id
  // 單語看每張卡：詞和系統語言同語言時不顯示翻譯；其他卡只顯示連到系統語言詞的翻譯
  const mono = word.lexeme.lang === settings.systemLang
  const linked = (n: Pick<Neighbor, 'kind' | 'sense'>) => `${n.kind}:${n.sense.id}`
  const neighbors = graph.neighbors(senseId).filter((n) => !removed.has(linked(n)) && (n.kind !== 'translation' || n.lexeme.lang === settings.systemLang))
  // 新增翻譯時預設連到系統語言，可以選別的語言（卡片上只顯示系統語言的翻譯）
  const [transLang, setTransLang] = useState(settings.systemLang)
  const kinds = RELATION_KINDS.filter((k) => !(mono && k === 'translation'))
  const targetLang = (kind: RelationKind) => (kind === 'translation' ? transLang : word.lexeme.lang)

  /** undo：失敗時把先改的畫面還原 */
  async function run(action: () => Promise<unknown>, undo: () => void) {
    if (!onChange) return
    running.current++
    setMessage(undefined)
    setIssues([])
    try {
      await action()
      await onChange()
    } catch (err) {
      undo()
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      if (!--running.current) {
        setRemoved(new Set())
        setAdded([])
      }
    }
  }

  const remove = (n: Neighbor) => {
    const key = linked(n)
    setRemoved((prev) => new Set(prev).add(key))
    return run(() => api.deleteRelation(n.relation), () => setRemoved((prev) => new Set([...prev].filter((k) => k !== key))))
  }

  const add = (kind: RelationKind, target: Target) => {
    const entry = { kind, target }
    setAdding(undefined)
    setAdded((prev) => [...prev, entry])
    return run(async () => {
      const draft = emptyDraft()
      const other = resolveTarget(graph, draft, target)
      if (!other) return
      relate(graph, draft, senseId, kind, other)
      if (draft.relations.length) await api.importContent(toExchangeFile(draft))
    }, () => setAdded((prev) => prev.filter((a) => a !== entry)))
  }

  const groups = kinds
    .map((kind) => {
      const items = neighbors.filter((n) => n.kind === kind)
      // 剛加、還在寫入的：圖裡已經有了就不重複列
      const saving = added.filter((a) => a.kind === kind).map((a) => a.target)
        .filter((t) => !items.some((n) => (t.kind === 'existing' ? n.sense.id === t.senseId : n.lexeme.lang === t.lang && formKey(n.lexeme.form) === formKey(t.form))))
      const recommended = onChange ? graph.recommend(senseId, kind, kind === 'translation' ? settings.systemLang : undefined) : []
      return { kind, items, saving, recommended: recommended.filter((w) => !saving.some((t) => t.kind === 'existing' && t.senseId === w.sense.id)) }
    })
    .filter((g) => fixed || g.items.length || g.saving.length || g.recommended.length || adding === g.kind)
  if (!groups.length && !onChange) return null

  // 膠囊只寫詞（同字多義時帶 ①②），釋義放在滑過的提示裡：關係多了也不會撐爆版面；點開看整張卡
  const label = (w: WordSense) => <SenseOption graph={graph} word={w} settings={settings} bare />
  const hint = (w: WordSense, kind: RelationKind) => (kind === 'translation' ? undefined : senseGloss(graph, w, settings) || undefined)
  // 滑過膠囊時的小卡：詞（含讀音）與系統語言的定義；推薦與未新增的另外說明點了會怎樣
  const card = (w: WordSense, note?: string) => {
    const gloss = senseGloss(graph, w, settings)
    return (
      <span className="chip-card" role="tooltip">
        <span className="chip-card-word" lang={w.lexeme.lang}>
          {w.lexeme.form}
          {w.sense.pronunciation && <span className="muted small">{w.sense.pronunciation}</span>}
        </span>
        {gloss && <span className="chip-card-gloss">{gloss}</span>}
        {note && <span className="chip-card-note muted small">{note}</span>}
      </span>
    )
  }
  const link = (w: WordSense) =>
    onNavigate && !(preview && graph.isUnregistered(w.lexeme.id)) ? (
      <button type="button" className="link" onClick={() => onNavigate(w.sense.id)}>
        {label(w)}
      </button>
    ) : (
      label(w)
    )

  return (
    <div className={onChange ? 'relations-block editing' : 'relations-block'}>
      {groups.length > 0 && (
        <dl className="neighbors">
          {groups.map(({ kind, items, saving, recommended }) => (
            <div key={kind} className={`neighbor-row relation-${kind}`}>
              <dt>{rel[kind]}</dt>
              <RelationChips count={items.length} fold={phone && !onChange}>
                {(folded) => (<>
                {fixed && !onChange && !items.length && <span className="sense-empty">{m.none}</span>}
                {items.map((n, i) => (
                  <span key={n.sense.id} className={`chip has-card relation-${kind}${folded(i)}${graph.unsureWord(n.lexeme.id) ? ' unsure' : graph.isUnregistered(n.lexeme.id) ? ' unregistered' : ''}`}>
                    {link(n)}
                    {card(n, graph.unsureWord(n.lexeme.id) ? m.unsureHint : graph.isUnregistered(n.lexeme.id) && !preview ? m.notAddedHint : undefined)}
                    {onChange && (
                      <button
                        type="button"
                        className="chip-remove"
                        aria-label={m.remove(rel[kind], n.lexeme.form)}
                        onClick={() => void remove(n)}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </span>
                ))}
                {saving.map((t) => {
                  const known = t.kind === 'existing' ? graph.word(t.senseId) : undefined
                  return (
                    <span key={t.kind === 'existing' ? t.senseId : `${t.lang}:${t.form}`} className={`chip relation-${kind}`} aria-busy="true">
                      {known ? label(known) : t.kind !== 'existing' && t.form}
                    </span>
                  )
                })}
                {recommended.length > 0 && (
                  <span className="recommend-group">
                    <span className="recommend-label">{m.suggest}</span>
                    {recommended.map((w) => (
                      <button
                        key={w.sense.id}
                        type="button"
                        className={`chip has-card recommend relation-${kind}`}
                        aria-label={[m.recommended, w.lexeme.form, hint(w, kind)].filter(Boolean).join(' — ')}
                        onClick={() => void add(kind, { kind: 'existing', senseId: w.sense.id })}
                      >
                        <Icon name="plus" size={12} /> {label(w)}
                        {card(w, m.recommended)}
                      </button>
                    ))}
                  </span>
                )}
                {onChange && adding !== kind && (
                  <button
                    type="button"
                    className="ghost-button small relation-add-button"
                    aria-label={m.add(rel[kind])}
                    title={kind === 'translation' ? m.addTranslation(languageName(settings.systemLang)) : undefined}
                    onClick={() => setAdding(kind)}
                  >
                    <Icon name="plus" size={12} /> {rel[kind]}
                  </button>
                )}
                {adding === kind && kind === 'translation' && (
                  <Select
                    ariaLabel={m.translationLang}
                    className="translation-lang"
                    value={transLang}
                    options={LANGUAGES.filter((l) => l.code !== word.lexeme.lang).map((l) => ({ value: l.code, label: l.name }))}
                    onChange={setTransLang}
                  />
                )}
                {adding === kind && (
                  <SensePicker
                    key={kind === 'translation' ? transLang : kind}
                    graph={graph}
                    settings={settings}
                    lang={targetLang(kind)}
                    exclude={new Set([senseId, ...items.map((n) => n.sense.id), ...saving.flatMap((t) => (t.kind === 'existing' ? [t.senseId] : []))])}
                    onPick={(t) => void add(kind, t)}
                    onCancel={() => setAdding(undefined)}
                  />
                )}
                </>)}
              </RelationChips>
            </div>
          ))}
        </dl>
      )}
      {neighbors.some((n) => graph.isUnregistered(n.lexeme.id) && !graph.unsureWord(n.lexeme.id)) && <p className="relation-legend">{m.dottedLegend}</p>}
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </div>
  )
}
