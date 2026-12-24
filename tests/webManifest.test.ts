import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(path.join(import.meta.dirname, '..', file))
const manifest = JSON.parse(read('public/manifest.webmanifest').toString()) as {
  display: string
  background_color: string
  theme_color: string
  icons: { src: string; sizes: string }[]
}
/** PNG 的寬高寫在 IHDR 區塊（第 16、20 個位元組） */
const pngSize = (file: string) => {
  const png = read(file)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`
}

describe('加入主畫面', () => {
  it('manifest 的圖示都存在，尺寸和宣告的一樣', () => {
    for (const icon of manifest.icons) expect(pngSize(`public${icon.src}`)).toBe(icon.sizes)
    expect(pngSize('public/apple-touch-icon.png')).toBe('180x180')
  })

  it('manifest 的底色和 tokens.css 的淺色 --bg-page 一致', () => {
    const token = /--bg-page: (#[0-9a-f]{6});/.exec(read('src/styles/tokens.css').toString())?.[1]
    expect(manifest.display).toBe('standalone')
    expect([manifest.background_color, manifest.theme_color]).toEqual([token, token])
  })

  it('index.html 連到 manifest 與 apple-touch-icon', () => {
    const html = read('index.html').toString()
    expect(html).toContain('href="/manifest.webmanifest"')
    expect(html).toContain('href="/apple-touch-icon.png"')
    expect(html).toContain('viewport-fit=cover')
  })
})
