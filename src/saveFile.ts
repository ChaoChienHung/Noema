import { IN_APP } from './appMode.ts'

/** 把資料存成 JSON 檔：瀏覽器直接下載；手機 App 沒有下載，改開系統的分享選單 */
export async function saveJson(data: unknown, filename: string): Promise<void> {
  const text = JSON.stringify(data, null, 2) + '\n'
  if (IN_APP) {
    const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
    const { uri } = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
    await Share.share({ files: [uri] })
    return
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
