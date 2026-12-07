// Service worker: mở được app khi mất sóng; dữ liệu GET lấy mạng trước, lỗi thì dùng bản lưu
const V = 'qlda-v23';
const SHELL = ['/', '/index.html', '/css/app.css', '/js/core.js', '/js/dash.js', '/js/report.js', '/js/gantt.js', '/js/plans.js', '/js/records.js', '/js/misc.js', '/js/perf.js', '/js/import.js', '/js/ai.js', '/js/gsheet.js', '/js/cpm.js', '/manifest.webmanifest', '/brand/mark.png', '/brand/logo-t.png', '/brand/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname === '/cpm' || u.pathname.startsWith('/cpm/')) return;
  // Mở trang: luôn lấy từ máy chủ (không trả phản hồi chuyển hướng — Safari chặn), mất mạng thì dùng bản lưu
  if (r.mode === 'navigate') {
    e.respondWith(fetch('/index.html', { cache: 'no-store' }).then((res) => new Response(res.body, { status: res.status, headers: res.headers }))
      .catch(() => caches.match('/index.html')));
    return;
  }
  if (u.pathname.startsWith('/uploads/')) {
    e.respondWith(caches.open(V).then(async (c) => (await c.match(r)) || fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; })));
    return;
  }
  if (u.pathname.startsWith('/api/') && (/\.(xml|csv|xlsx)$/.test(u.pathname) || /^\/api\/(me|projects|portfolio|users|audit|share\/|cpm\/|p\/\d+\/(share|cpm\/))/.test(u.pathname))) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r).then((m) => m || (u.pathname.startsWith('/api/') ? new Response('{"error":"Mất kết nối"}', { status: 503, headers: { 'content-type': 'application/json' } }) : caches.match('/index.html')))));
});
