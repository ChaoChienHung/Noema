import type { z } from 'zod'

/** 把 zod 錯誤轉成「檔案:欄位路徑 + 訊息」，方便使用者找到要改的地方。 */
export function formatIssues(error: z.ZodError, prefix: string): { path: string; message: string }[] {
  return error.issues.map((issue) => {
    const field = issue.path
      .map((seg) => (typeof seg === 'number' ? `[${seg}]` : `.${String(seg)}`))
      .join('')
      .replace(/^\./, '')
    return { path: field ? `${prefix}:${field}` : prefix, message: issue.message }
  })
}
