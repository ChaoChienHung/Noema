import { describe, expect, it } from 'vitest'
import { parseCardReply } from '../shared/cardBridge.ts'
import { parseEnrichReply } from '../shared/enrichBridge.ts'
import { parseQuestionReply } from '../shared/questionBridge.ts'
import { localizeIssues, localizeText } from '../shared/issueText.ts'
import { validateVaultFile } from '../shared/vaultFiles.ts'

const HAN = /[一-鿿]/

describe('錯誤訊息的英文版（shared/issueText.ts）', () => {
  it('印尼文與韓文保留動態識別碼並翻譯驗證錯誤', () => {
    expect(localizeText('找不到詞義 sense.x', 'id')).toBe('Makna tidak ditemukan: sense.x')
    expect(localizeText('找不到詞義 sense.x', 'ko')).toBe('뜻을 찾을 수 없습니다: sense.x')
    expect(localizeText('第 3 題 · answer', 'id')).toBe('Soal 3 · answer')
    expect(localizeText('第 3 題 · answer', 'ko')).toBe('문제 3 · answer')
    expect(localizeText('ID 重複：sense.x', 'id')).toBe('ID duplikat: sense.x')
    expect(localizeText('ID 重複：sense.x', 'ko')).toBe('중복 ID: sense.x')
  })

  it('中文介面原樣回傳', () => {
    expect(localizeText('找不到詞義 sense.x', 'zh-Hant')).toBe('找不到詞義 sense.x')
  })

  it('解析器與驗證的訊息在英文介面裡沒有中文', () => {
    const issuesOf = (r: { ok: boolean; issues?: { path: string; message: string }[] }) => (r.ok ? [] : r.issues!)
    const bad = [
      ...issuesOf(parseQuestionReply('', { learnLang: 'en' })),
      ...issuesOf(parseQuestionReply('{"questions": [{"type": "mcq", "prompt": "a", "options": ["x"], "answer": "y", "senseIds": ["sense.nope"]}]}', {
        learnLang: 'en',
        knownSenseIds: new Set(),
      })),
      ...issuesOf(parseQuestionReply('{"questions": [{"type": "fill_in_blank", "prompt": "no blank"}, 3]}', { learnLang: 'en' })),
      ...issuesOf(parseCardReply('not json', { cardLang: 'en' })),
      ...issuesOf(parseCardReply('{"x": 1}', { cardLang: 'en' })),
      ...issuesOf(parseEnrichReply('{"senses": [{"senseId": "sense.b"}, 4]}', new Set(['sense.a']))),
      ...issuesOf(validateVaultFile('nope/x.json', '{}')),
      ...issuesOf(validateVaultFile('lexemes/en/lex.en.a.json', '{\n  "a": 1,\n}')),
    ]
    expect(bad.length).toBeGreaterThan(5)
    for (const issue of localizeIssues(bad, 'en')) {
      expect(`${issue.path} ${issue.message}`).not.toMatch(HAN)
    }
  })

  it('伺服器的訊息也有英文', () => {
    for (const text of [
      '檔案裡有 Git 衝突標記：lexemes/en/a.json',
      '/v/vault.json 不是支援的 Noema Vault 版本',
      'AI 端點回傳 HTTP 429（額度用完或請求太頻繁，可以改用「產生 Prompt」）：rate limit',
      '找不到意思 sense.a，可能已經刪掉',
      '第 2 個例句不存在，可能已經改過',
    ]) {
      expect(localizeText(text, 'en')).not.toMatch(HAN)
    }
  })
})
