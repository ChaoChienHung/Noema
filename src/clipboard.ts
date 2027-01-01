/** 複製文字到剪貼簿；沒有權限或不支援時回傳 false（Prompt Bridge 的一鍵複製共用） */
export async function copyText(text: string): Promise<boolean> {
  try {
    await (navigator as Navigator & { clipboard: { writeText: (text: string) => Promise<void> } }).clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
