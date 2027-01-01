import type { Context } from 'hono'
import { z } from 'zod'
import { defineMessages, messagesFor, uiLangOf } from '../shared/i18n.ts'
import { isKnownLanguage } from '../shared/languages.ts'

/** 伺服器回給使用者的訊息：跟著請求的 X-Noema-Lang（系統語言，見 shared/i18n.ts） */
const SM = defineMessages({
  'zh-Hant': {
    noAi: '還沒有設定 LLM API（.env.local 的 NOEMA_AI_BASE_URL、NOEMA_AI_MODEL）',
    badRequest: '請求格式錯誤',
    noPack: '找不到這個內容包',
    noSenses: (ids: string) => `找不到詞義 ${ids}`,
    badQuestions: 'AI 回答的題目驗證失敗',
    badReply: 'AI 回答的格式驗證失敗',
    badCards: 'AI 回答的卡片驗證失敗',
    notQuarantined: (path: string) => `待修正區沒有這個檔：${path}`,
    stillBroken: '這個檔還有問題',
    duplicateOf: (kind: string, key: string) => `和其他檔重複：${kind} ${key}`,
    duplicates: '這個檔的內容和其他檔重複',
    refCheck: '參照檢查失敗',
    noFinding: '找不到這筆建議',
    invalidFile: '檔案驗證失敗',
    noRelation: '找不到這條關係',
    badPractice: '練習紀錄格式錯誤',
    noPractice: (id: string) => `找不到練習紀錄 ${id}`,
    staleReview: '此項目的進度已變更，請重新同步。',
    syncVersion: '這台裝置的 Noema 版本和電腦不同，請重新整理。',
    noItem: (type: string, id: string) => `找不到 ${type} ${id}`,
    mergeMissing: '找不到要合併的詞',
    mergeSame: '不能和自己合併',
    mergeLang: '只能合併同語言的詞',
    mergeSenseMissing: '找不到要合併的意思',
    mergeSenseSame: '不能和自己合併',
    mergeSenseLexeme: '只能合併同一個詞的意思',
    listSep: '、',
  },
  en: {
    noAi: 'No LLM API is set up (NOEMA_AI_BASE_URL and NOEMA_AI_MODEL in .env.local)',
    badRequest: 'Malformed request',
    noPack: 'Content pack not found',
    noSenses: (ids: string) => `Meaning not found: ${ids}`,
    badQuestions: "The AI's questions failed validation",
    badReply: "The AI's reply failed validation",
    badCards: "The AI's cards failed validation",
    notQuarantined: (path: string) => `This file is not in Needs fixing: ${path}`,
    stillBroken: 'This file still has problems',
    duplicateOf: (kind: string, key: string) => `Duplicates another file: ${kind} ${key}`,
    duplicates: "This file's content duplicates other files",
    refCheck: 'Reference check failed',
    noFinding: 'Suggestion not found',
    invalidFile: 'File failed validation',
    noRelation: 'Relation not found',
    badPractice: 'Malformed practice session',
    noPractice: (id: string) => `Practice session not found: ${id}`,
    staleReview: 'This review has changed. Please resync.',
    syncVersion: 'This device runs a different Noema version from the computer. Please reload.',
    noItem: (type: string, id: string) => `Not found: ${type} ${id}`,
    mergeMissing: 'Word to merge not found',
    mergeSame: "A word can't be merged with itself",
    mergeLang: 'Only words in the same language can be merged',
    mergeSenseMissing: 'Meaning to merge not found',
    mergeSenseSame: "A meaning can't be merged with itself",
    mergeSenseLexeme: 'Only meanings of the same word can be merged',
    listSep: ', ',
  },
  id: { noAi: 'API LLM belum dikonfigurasi (NOEMA_AI_BASE_URL dan NOEMA_AI_MODEL di .env.local)', badRequest: 'Format permintaan salah', noPack: 'Paket konten tidak ditemukan', noSenses: (ids: string) => `Makna tidak ditemukan: ${ids}`, badQuestions: 'Validasi soal AI gagal', badReply: 'Validasi jawaban AI gagal', badCards: 'Validasi kartu AI gagal', notQuarantined: (path: string) => `Berkas tidak ada di Perlu diperbaiki: ${path}`, stillBroken: 'Berkas ini masih bermasalah', duplicateOf: (kind: string, key: string) => `Duplikat berkas lain: ${kind} ${key}`, duplicates: 'Isi berkas ini menduplikasi berkas lain', refCheck: 'Pemeriksaan rujukan gagal', noFinding: 'Saran tidak ditemukan', invalidFile: 'Validasi berkas gagal', noRelation: 'Hubungan tidak ditemukan', badPractice: 'Format sesi latihan salah', noPractice: (id: string) => `Sesi latihan tidak ditemukan: ${id}`, staleReview: 'Progres ulasan telah berubah. Sinkronkan ulang.', syncVersion: 'Versi Noema di perangkat ini berbeda dari komputer. Muat ulang.', noItem: (type: string, id: string) => `Tidak ditemukan: ${type} ${id}`, mergeMissing: 'Kata yang akan digabung tidak ditemukan', mergeSame: 'Kata tidak dapat digabung dengan dirinya sendiri', mergeLang: 'Hanya kata dalam bahasa yang sama dapat digabung', mergeSenseMissing: 'Makna yang akan digabung tidak ditemukan', mergeSenseSame: 'Makna tidak dapat digabung dengan dirinya sendiri', mergeSenseLexeme: 'Hanya makna dari kata yang sama dapat digabung', listSep: ', ' },
  ko: { noAi: 'LLM API가 설정되지 않았습니다 (.env.local의 NOEMA_AI_BASE_URL과 NOEMA_AI_MODEL)', badRequest: '잘못된 요청 형식', noPack: '콘텐츠 팩을 찾을 수 없습니다', noSenses: (ids: string) => `뜻을 찾을 수 없습니다: ${ids}`, badQuestions: 'AI 문제 검증에 실패했습니다', badReply: 'AI 응답 검증에 실패했습니다', badCards: 'AI 카드 검증에 실패했습니다', notQuarantined: (path: string) => `수정 필요 목록에서 파일을 찾을 수 없습니다: ${path}`, stillBroken: '이 파일에 아직 문제가 있습니다', duplicateOf: (kind: string, key: string) => `다른 파일과 중복: ${kind} ${key}`, duplicates: '이 파일의 내용이 다른 파일과 중복됩니다', refCheck: '참조 검사에 실패했습니다', noFinding: '제안을 찾을 수 없습니다', invalidFile: '파일 검증에 실패했습니다', noRelation: '관계를 찾을 수 없습니다', badPractice: '잘못된 연습 기록 형식', noPractice: (id: string) => `연습 기록을 찾을 수 없습니다: ${id}`, staleReview: '복습 진도가 변경되었습니다. 다시 동기화하세요.', syncVersion: '이 기기의 Noema 버전이 컴퓨터와 다릅니다. 새로고침하세요.', noItem: (type: string, id: string) => `찾을 수 없음: ${type} ${id}`, mergeMissing: '병합할 단어를 찾을 수 없습니다', mergeSame: '단어를 자기 자신과 병합할 수 없습니다', mergeLang: '같은 언어의 단어만 병합할 수 있습니다', mergeSenseMissing: '병합할 뜻을 찾을 수 없습니다', mergeSenseSame: '뜻을 자기 자신과 병합할 수 없습니다', mergeSenseLexeme: '같은 단어의 뜻만 병합할 수 있습니다', listSep: ', ' },
})

/** 這個請求的介面語言的訊息 */
export const messagesOf = (c: Context) => messagesFor(SM, c.req.header('x-noema-lang'))
/** 這個請求的介面語言（AI Prompt 用） */
export const langOf = (c: Context) => uiLangOf(c.req.header('x-noema-lang'))

/** 請求裡的語言代碼 */
export const knownLang = z.string().refine(isKnownLanguage)
