import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { Vault } from '../server/vault.ts'
import { EXCHANGE_VERSION } from '../shared/model.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'noema-cli-'))
  roots.push(root)
  const cli = (...args: string[]) => {
    const result = spawnSync(process.execPath, ['--no-warnings=ExperimentalWarning', '--import', 'tsx', 'tools/cli.ts', '--vault', root, ...args], { encoding: 'utf8' })
    return { status: result.status, output: JSON.parse(result.stdout || result.stderr) }
  }
  return { root, cli, vault: new Vault(root) }
}

test('預覽不建立 Vault，新增與補譯保留例句，拒絕重複與覆寫', async () => {
  const { root, cli, vault } = fixture()
  expect(cli('stats').status).toBe(1)
  expect(readdirSync(root)).toEqual([])
  await vault.init()
  const args = ['add', 'calm', '--lang', 'en', '--definition', 'peaceful', '--example', 'Stay calm.']
  expect(cli(...args).output.dryRun).toBe(true)
  expect((await vault.loadContent()).senses).toHaveLength(0)
  expect(cli(...args, '--write').status).toBe(0)
  expect(cli(...args, '--write').status).toBe(1)
  const id = cli('search', 'Calm').output.results[0].senses[0].id
  expect(cli('enrich', '--missing', 'translation').output.results[0].senseId).toBe(id)
  const fill = ['enrich', '--sense', id, '--definition', '平靜的', '--write']
  expect(cli(...fill).status).toBe(0)
  expect(cli(...fill).status).toBe(1)
  expect((await vault.loadContent()).senses).toMatchObject([{ id, definition: 'peaceful',
    definitionTranslations: { 'zh-Hant': '平靜的' }, examples: [{ text: 'Stay calm.' }], tags: [] }])
}, 20000)

test('批次匯入拒絕失效參照，預覽無副作用，重跑不新增', async () => {
  const { cli, root, vault } = fixture()
  await vault.init()
  const file = join(root, 'batch.json')
  const pack = { format: 'noema', version: EXCHANGE_VERSION, lexemes: [{ id: 'a', lang: 'en', form: 'apple' }],
    senses: [{ id: 's', lexemeId: 'missing', definition: 'a fruit' }] }
  writeFileSync(file, JSON.stringify(pack))
  expect(cli('import', file, '--write').status).toBe(1)
  pack.senses[0].lexemeId = 'a'
  writeFileSync(file, JSON.stringify(pack))
  expect(cli('import', file, '--dry-run').output.report.added.senses).toBe(1)
  expect((await vault.loadContent()).lexemes).toHaveLength(0)
  expect(cli('import', file, '--write').status).toBe(0)
  expect(cli('import', file).output.report.added.senses).toBe(0)
  expect(cli('validate').output.valid).toBe(true)
}, 20000)
