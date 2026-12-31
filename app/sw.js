/* PWA 预览用缓存 */
const CACHE = 'xiaodoya-v4.0-preview-4';
const ASSETS = [
  './', './index.html', './manifest.json',
  './styles/tokens.css',
  './data/curriculum/meta.js', './data/curriculum/topics.js', './data/curriculum/questions.js',
  './data/sync/meta.js', './data/extra/packs.js',
  './boot.js', './version.js', './updater.js', './extra.js', './core.js', './load.js', './app.js',
  './pages/onboarding.js', './pages/today.js', './pages/textbook.js', './pages/topic.js',
  './pages/practice.js', './pages/wrong.js', './pages/report.js', './pages/exam.js', './pages/parent.js',
  './pages/about.js', './pages/lesson.js',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png',
  './assets/fonts/zcool-kuaile-subset.ttf', './assets/fonts/outfit-bold-subset.ttf', './assets/fonts/outfit-semibold-subset.ttf'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  })));
});
