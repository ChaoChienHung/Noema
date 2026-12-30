/**
 * 離線時也打得開的程式本身（docs/tech/offline-sync.md）。建置時由 vite.config.ts 填入檔案清單與版本，輸出成 /sw.js。
 * 只快取程式檔；/api 一律直接連電腦，資料由 src/offline.ts 存在 IndexedDB。
 */
const VERSION = '__VERSION__'
const FILES = __FILES__
const PREFIX = 'noema-'
const CACHE = PREFIX + VERSION

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const entries = await Promise.all(
        FILES.map(async (url) => {
          const res = await fetch(url, { cache: 'reload' })
          // 伺服器對不存在的檔案回傳 index.html：版本剛換時不能把它當成程式存起來
          const html = (res.headers.get('content-type') ?? '').includes('text/html')
          if (!res.ok || html !== (url === '/')) throw new Error(`Cannot cache ${url}`)
          return [url, res]
        }),
      )
      const cache = await caches.open(CACHE)
      await Promise.all(entries.map(([url, res]) => cache.put(url, res)))
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return
  const key = event.request.mode === 'navigate' ? '/' : url.pathname
  if (!FILES.includes(key)) return
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(key)) ?? fetch(event.request)))
})
