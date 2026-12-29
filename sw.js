// Only the public interface is stored in Cache Storage. Never intercept plan requests.
const cacheName = 'koretabeyo-__VERSION__'
const shell = [
  '/',
  '/mint-twins-180.png',
  '/mint-twins-192.png',
  '/mint-twins-512.png',
  '/mint-twins-maskable.png',
]
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll(shell)
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('koretabeyo-') && name !== cacheName) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const { request } = event,
    url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !shell.includes(url.pathname)
  )
    return
  if (url.pathname === '/' && request.mode !== 'navigate') return
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request)
        if (response.status < 500) return response
      } catch {}
      const cache = await caches.open(cacheName)
      return (await cache.match(url.pathname)) || Response.error()
    })(),
  )
})
