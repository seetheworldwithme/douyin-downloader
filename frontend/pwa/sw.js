// 离线壳 Service Worker。由构建脚本放到站点根目录(作用域须是 / 才能接管整站)。
//   - 页面(HTML):网络优先,保证发版即时生效;断网时回退到上次缓存的 index.html
//   - 带 hash 的静态资源:缓存优先,未命中再走网络
//   - /api 永不缓存(实时数据 + 大文件下载)
const CACHE = 'dydl-shell-v1'
const INDEX = '/index.html'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	)
})

self.addEventListener('fetch', (event) => {
	const req = event.request
	const url = new URL(req.url)
	if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return

	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req)
				.then((res) => {
					if (res.ok) caches.open(CACHE).then((c) => c.put(INDEX, res.clone()))
					return res
				})
				.catch(() => caches.match(INDEX))
		)
		return
	}

	event.respondWith(
		caches.match(req).then(
			(hit) =>
				hit ||
				fetch(req).then((res) => {
					if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()))
					return res
				})
		)
	)
})
