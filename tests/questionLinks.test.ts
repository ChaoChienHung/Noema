import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { SQLITE_SCHEMA_VERSION, Vault, VAULT_DB_FILE } from '../server/vault.ts'
import { deleteSenses } from '../shared/deleteSense.ts'
import { filterContent, parseExchangeFile, toExchangeFile } from '../shared/exchange.ts'
import { emptyContent, questionSchema } from '../shared/model.ts'
import { pickFromPack } from '../shared/packSelect.ts'
import { applyQuestionEdit, draftFromQuestion } from '../shared/questionEdit.ts'
import { shownPassageIds } from '../shared/questionLinks.ts'
import { answerQuestion } from '../shared/senseReview.ts'
import { parseReadingReply } from '../shared/readingBridge.ts'

const raw = (id: string, extra: object = {}) => ({ id, type: 'fill_in_blank', lang: 'en', prompt: 'A {{big}} dog.', source: 'manual', ...extra })
const sense = (id: string) => ({ type: 'sense' as const, id })
const poem = { type: 'passage' as const, id: 'pas.poem' }
const file = {
  format: 'noema',
  version: 3,
  lexemes: [{ id: 'l.big', lang: 'en', form: 'big' }, { id: 'l.dog', lang: 'en', form: 'dog' }],
  senses: [{ id: 's.big', lexemeId: 'l.big', definition: 'large' }, { id: 's.dog', lexemeId: 'l.dog', definition: 'an animal' }],
  passages: [{ id: 'pas.poem', lang: 'en', title: 'Poem', body: 'A big dog.' }],
  questions: [raw('q.word', { links: [sense('s.big'), sense('s.dog')] }), raw('q.poem', { links: [poem], tags: ['poem'] }), raw('q.none')],
}
const content = () => {
  const parsed = parseExchangeFile(file)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return parsed.value
}

describe('題目連結的格式', () => {
  it('舊的 senseIds 轉成 links；兩個都有就合併去重；不認得的類型報錯', () => {
    expect(questionSchema.parse(raw('q', { senseIds: ['a', 'b', 'a'] })).links).toEqual([sense('a'), sense('b')])
    expect(questionSchema.parse(raw('q', { senseIds: ['a', 'b'], links: [poem, sense('a')] })).links).toEqual([poem, sense('a'), sense('b')])
    const plain = questionSchema.parse(raw('q'))
    expect(plain.links).toEqual([])
    expect(plain).not.toHaveProperty('senseIds')
    expect(questionSchema.safeParse(raw('q', { links: [{ type: 'concept', id: 'g' }] })).success).toBe(false)
    expect(questionSchema.safeParse(raw('q', { senseIds: 'a' })).success).toBe(false)
    expect(questionSchema.safeParse(raw('q', { senseIds: [1] })).success).toBe(false)
  })

  it('匯入接受 version 2–4，匯出寫 4', () => {
    const old = parseExchangeFile({ format: 'noema', version: 2, questions: [raw('q', { senseIds: ['a'] })] })
    expect(old.ok && [old.value.version, old.value.questions[0].links]).toEqual([4, [sense('a')]])
    expect(toExchangeFile(emptyContent()).version).toBe(4)
  })
})

describe('文章連結不會在處理意思時弄丟', () => {
  it('刪意思、編輯題目只動意思的連結', () => {
    const c = content()
    c.questions[0].links.push(poem)
    expect(deleteSenses(c, [], [], ['s.big'])!.content.questions[0].links).toEqual([sense('s.dog'), poem])
    const draft = { ...draftFromQuestion(c.questions[0], 'en'), senseIds: ['s.dog'] }
    const edited = applyQuestionEdit(c.questions[0], draft, 'en')
    expect(edited.ok && edited.question.links).toEqual([sense('s.dog'), poem])
  })

  it('依標籤匯出與從內容包挑題目時，帶上連到的文章', () => {
    expect(filterContent(content(), { tag: 'poem' }).passages.map((p) => p.id)).toEqual(['pas.poem'])
    const none = new Set<string>()
    const picked = pickFromPack(file as never, { senses: none, symbols: none, questions: new Set(['q.poem', 'q.word']) }, { lexemes: none, senses: none, symbols: none, questions: none, passages: none, grammar: none })
    expect((picked.passages as { id: string }[]).map((p) => p.id)).toEqual(['pas.poem'])
    expect((picked.senses as { id: string }[]).map((s) => s.id)).toEqual(['s.big', 's.dog'])
  })

  it('AI 自己寫的 links 不採用', () => {
    const reply = JSON.stringify({ passage: { title: 'T', body: 'B' }, questions: [{ type: 'mcq', prompt: '?', options: ['a', 'b'], answer: 'a', links: [{ type: 'passage', id: 'made.up' }] }] })
    const r = parseReadingReply(reply, { kind: 'reading', lang: 'en', systemLang: 'zh-Hant' })
    expect(r.ok && r.questions[0].links).toEqual([])
  })
})

describe('noema.db 從 version 1 升級', () => {
  let dir: string
  const open = () => new DatabaseSync(path.join(dir, VAULT_DB_FILE))
  const backups = async () => (await readdir(dir)).filter((f) => f.startsWith('noema-v1-backup-'))
  const version = (db: DatabaseSync) => (db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value

  /** 做一個 version 1 的資料庫：用目前的程式寫入，再把題目連結換回舊的樣子 */
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-links-'))
    const vault = new Vault(dir)
    await vault.init()
    const c = content()
    c.questions = c.questions.filter((q) => q.id !== 'q.poem')
    await vault.saveContent(c)
    await vault.saveProgress([{ itemType: 'question', itemId: 'q.word', intervalDays: 0, reps: 0, dueDate: '2026-12-30' }])
    vault.close()
    const db = open()
    db.exec('DROP TABLE question_links; CREATE TABLE question_senses (question_id TEXT NOT NULL, sense_id TEXT NOT NULL, PRIMARY KEY (question_id, sense_id));')
    for (const q of c.questions) {
      const { links, ...rest } = q
      db.prepare('UPDATE questions SET data_json = ? WHERE id = ?').run(JSON.stringify({ ...rest, senseIds: links.map((l) => l.id) }), q.id)
      for (const l of links) db.prepare('INSERT INTO question_senses VALUES (?, ?)').run(q.id, l.id)
    }
    db.exec("UPDATE meta SET value = '1' WHERE key = 'schema_version'")
    db.close()
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('先備份再轉換；連結、題數與進度不變；再開一次不重做；唯讀指令要求先升級', async () => {
    const cli = new Vault(dir)
    await expect(cli.requireCurrentVersion()).rejects.toThrow('升級')
    cli.close()
    expect(await backups()).toEqual([])

    const vault = new Vault(dir)
    await vault.init()
    const saved = await backups()
    expect(vault.schemaUpgrade).toEqual({ from: 1, to: SQLITE_SCHEMA_VERSION, backup: saved[0] })
    const { questions } = await vault.loadContent()
    expect(questions.map((q) => [q.id, q.links])).toEqual([['q.none', []], ['q.word', [sense('s.big'), sense('s.dog')]]])
    expect(questions.every((q) => !('senseIds' in q))).toBe(true)
    // 題目的進度不動；只有題目有進度的意思補上同一天的進度
    expect((await vault.loadProgress()).map((s) => [s.itemType, s.itemId, s.dueDate, s.archived])).toEqual([
      ['question', 'q.word', '2026-12-30', undefined],
      ['sense', 's.big', '2026-12-30', true],
      ['sense', 's.dog', '2026-12-30', true],
    ])
    // 升級後照常寫入
    const app = createApp(vault)
    const res = await app.request('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file }) })
    expect(res.status).toBe(200)
    vault.close()

    const db = open()
    expect(version(db)).toBe(String(SQLITE_SCHEMA_VERSION))
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'question_senses'").get()).toBeUndefined()
    expect(db.prepare('SELECT type, target_id FROM question_links ORDER BY type, target_id').all().map((r) => Object.values(r))).toEqual([['passage', 'pas.poem'], ['sense', 's.big'], ['sense', 's.dog']])
    db.close()
    const old = new DatabaseSync(path.join(dir, saved[0]))
    expect(version(old)).toBe('1')
    expect(old.prepare('SELECT count(*) AS n FROM question_senses').get()).toEqual({ n: 2 })
    old.close()

    const again = new Vault(dir)
    await again.init()
    expect(again.schemaUpgrade).toBeUndefined()
    again.close()
    expect(await backups()).toEqual(saved)
  })

  it('從 version 2 升級：只補意思的進度，不動連結', async () => {
    const first = new Vault(dir)
    await first.init()
    first.close()
    const db = open()
    db.exec("DELETE FROM review_states WHERE item_type = 'sense'; UPDATE meta SET value = '2' WHERE key = 'schema_version'")
    db.close()
    const vault = new Vault(dir)
    await vault.init()
    expect(vault.schemaUpgrade).toMatchObject({ from: 2, to: SQLITE_SCHEMA_VERSION })
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['q.word', 's.big', 's.dog'])
    expect((await vault.loadContent()).questions[1].links).toEqual([sense('s.big'), sense('s.dog')])
    vault.close()
  })

  it('轉換失敗就整批還原，不留下備份', async () => {
    const db = open()
    db.prepare("UPDATE questions SET data_json = '壞掉' WHERE id = 'q.word'").run()
    db.close()
    const vault = new Vault(dir)
    await expect(vault.init()).rejects.toThrow()
    vault.close()
    const after = open()
    expect(version(after)).toBe('1')
    expect(after.prepare('SELECT count(*) AS n FROM question_senses').get()).toEqual({ n: 2 })
    expect(after.prepare("SELECT name FROM sqlite_master WHERE name = 'question_links'").get()).toBeUndefined()
    after.close()
    expect(await backups()).toEqual([])
  })
})

describe('題目在考的文章', () => {
  it('表單可以加、拿掉文章，意思與文法連結不動；作答時顯示的文章不算在考', () => {
    const q = content().questions.find((x) => x.id === 'q.word')!
    const draft = draftFromQuestion(q, 'zh-Hant')
    const added = applyQuestionEdit(q, { ...draft, passageIds: ['pas.poem', 'pas.poem'] }, 'zh-Hant')
    expect(added.ok && added.question.links).toEqual([sense('s.big'), sense('s.dog'), poem])
    if (!added.ok) return
    const removed = applyQuestionEdit(added.question, { ...draftFromQuestion(added.question, 'zh-Hant'), passageIds: [] }, 'zh-Hant')
    expect(removed.ok && removed.question.links).toEqual([sense('s.big'), sense('s.dog')])
    expect(draftFromQuestion({ ...q, passageId: 'pas.poem' }, 'zh-Hant').passageIds).toEqual([])
    expect(shownPassageIds({ ...added.question, passageId: 'pas.poem' })).toEqual(['pas.poem'])
  })

  it('只連到文章的題目有自己的熟練度；連到意思後改更新意思，拿掉後接著用原本的', () => {
    const q = content().questions.find((x) => x.id === 'q.poem')!
    const item = { itemType: 'question' as const, itemId: q.id }
    const first = answerQuestion(q, item, 3, [], new Date('2027-01-01T09:00:00Z'))
    expect([first.next?.itemId, first.linked]).toEqual([q.id, []])
    const own = first.next!
    const linked = answerQuestion({ ...q, links: [poem, sense('s.big')] }, item, 3, [own], new Date('2027-01-02T09:00:00Z'))
    expect(linked.linked.map((s) => s.itemId)).toEqual(['s.big'])
    expect(linked.next).toEqual({ ...own, lastReviewedAt: '2027-01-02T09:00:00.000Z' })
  })
})
