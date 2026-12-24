import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { allowedHostsFromEnv } from '../server/localGuard.ts'
import { Vault } from '../server/vault.ts'

describe('本機 API 擋跨站請求與 DNS rebinding', () => {
  let dir: string
  let app: ReturnType<typeof createApp>
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-guard-'))
    const vault = new Vault(dir)
    await vault.init()
    app = createApp(vault, { allowedHosts: ['laptop.tail1234.ts.net'] })
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const body = JSON.stringify({ file: { format: 'noema', version: 2 } })

  it('本機的頁面照常讀寫', async () => {
    expect((await app.request('http://localhost:5174/api/vault')).status).toBe(200)
    const res = await app.request('http://127.0.0.1:5174/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body,
    })
    expect(res.status).toBe(200)
    expect((await app.request('http://laptop.tail1234.ts.net/api/vault')).status).toBe(200)
  })

  it('免預檢的 text/plain POST 不會被當 JSON 執行', async () => {
    const res = await app.request('http://localhost:5174/api/import', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body })
    expect(res.status).toBe(415)
  })

  it('別的網站（Origin、Sec-Fetch-Site）或重綁到本機的網域一律拒絕', async () => {
    const evil = await app.request('http://localhost:5174/api/vault', { headers: { Origin: 'https://evil.example' } })
    expect(evil.status).toBe(403)
    const cross = await app.request('http://localhost:5174/api/vault', { headers: { 'Sec-Fetch-Site': 'cross-site' } })
    expect(cross.status).toBe(403)
    const rebound = await app.request('http://evil.example:5174/api/vault')
    expect(rebound.status).toBe(403)
  })

  it('經 tailscale serve 的 HTTPS 頁面可以讀寫，但只限設定的那一台', async () => {
    const post = (host: string, origin: string) =>
      app.request(`http://${host}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
        body,
      })
    expect((await post('laptop.tail1234.ts.net', 'https://laptop.tail1234.ts.net')).status).toBe(200)
    expect((await post('other.tail1234.ts.net', 'https://other.tail1234.ts.net')).status).toBe(403)
    expect((await post('laptop.tail1234.ts.net', 'https://other.tail1234.ts.net')).status).toBe(403)
    expect((await post('laptop.tail1234.ts.net.evil.example', 'https://laptop.tail1234.ts.net')).status).toBe(403)
  })

  it('沒設定時不放行任何 ts.net 主機', async () => {
    const vault = new Vault(dir)
    await vault.init()
    const strict = createApp(vault, { allowedHosts: allowedHostsFromEnv({}) })
    expect((await strict.request('http://laptop.tail1234.ts.net/api/vault')).status).toBe(403)
  })
})

describe('NOEMA_ALLOWED_HOSTS', () => {
  const parse = (value?: string) => allowedHostsFromEnv({ NOEMA_ALLOWED_HOSTS: value })

  it('取出主機名稱：可以有空白、大寫、結尾的點，或貼整個網址', () => {
    expect(parse(undefined)).toEqual([])
    expect(parse(' Laptop.tail1234.ts.net. , https://mac.tail1234.ts.net:443/review ')).toEqual([
      'laptop.tail1234.ts.net',
      'mac.tail1234.ts.net',
    ])
  })

  it('忽略萬用寫法，不會放行所有主機或整個網域', () => {
    expect(parse('*, .ts.net, *.ts.net, , true!, https://')).toEqual([])
  })
})
