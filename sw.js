const CACHE_NAME = 'runwaychef-public-cache-v1111';
const ASSETS = [
  './index.html',
  './i18n-core.js',
  './i18n-ru.js',
  './i18n-en.js',
  './i18n-lt.js',
  './i18n-pl.js',
  './i18n-uk.js',
  './i18n-de.js',
  './privacy.html',
  './terms.html',
  './faq.html',
  './manifest.json',
  './splash.jpg',
  './icon-32.png',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './notification-icon-192.png',
  './notification-icon-96.png',
  './notification-badge-96.png',
  './product-placeholder.png',
  // demo-*.jpg в предзагрузке нет: нужны только демо-организации, закэшируются позже.
  './supabaseClient.js',
  './cache.js',
  './auth.js',
  './dates.js',
  './money.js',
  './countries.js',
  './helpers.js',
  './modals.js',
  './employees.js',
  './company.js',
  './calendar.js',
  './orders.js',
  './dashboard.js',
  './invoice.js',
  './send-document.js',
  './confirmation.js',
  './payments.js',
  './documents.js',
  './documents2.js',
  './docreport.js',
  './expenses.js',
  './expenses-form.js',
  './pdf-preview.js',
  './expenses-report.js',
  './bank.js',
  './customers.js',
  './products.js',
  './semifinished.js',
  './ingredients.js',
  './cups.js',
  './batches.js',
  './inventory.js',
  './billing.js',
  './push.js',
  './stats.js',
  './profit.js',
  './history.js',
  './demoData.js',
  './Roboto-Regular.ttf'
];

self.addEventListener('install', (event) => {
  // Каждый файл кэшируем отдельно: если одного файла нет на сервере (404),
  // установка новой версии НЕ срывается. Раньше cache.addAll падал целиком —
  // с 15.10 (нет notification-badge-96.png) новая версия не устанавливалась,
  // плашка «Обновить» не появлялась, а старый воркер отдавал старые файлы (16.10).
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS.map((url) =>
        cache.add(url).catch((err) => console.warn('[sw] не закэширован', url, err))
      ))
    )
  );
  // Сам воркер на новую версию не переключается: приложение присылает SKIP_WAITING
  // в безопасный момент (см. автообновление в index.html)
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Supabase — никогда не кэшируем, всегда сеть
  if (req.url.includes('supabase.co')) {
    return;
  }

  // Внешние CDN (шрифты, библиотеки) — тоже не трогаем вообще, отдаём браузеру
  // как есть. Раньше кросс-доменные запросы шли через ту же кэширующую логику,
  // что и собственные файлы приложения, и на некоторых из них (в частности —
  // на новой загрузке шрифта для PDF) это стабильно ломало запрос, хотя сам
  // внешний сервер отвечал нормально. Кэшировать чужие домены в свой офлайн-кэш
  // нам и не нужно — только собственные файлы приложения (см. ниже).
  if (self.location.origin && !req.url.startsWith(self.location.origin)) {
    return;
  }

  // v1007: картинка заставки — сначала из сохранённой копии (она кладётся туда при установке
  // версии). Иначе при перезапуске после обновления она заново качалась из сети, и заставка моргала.
  if (new URL(req.url).pathname.endsWith('/splash.jpg')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((hit) =>
          hit || fetch(req).then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
        )
      )
    );
    return;
  }

  // Для JS/HTML/CSS/изображений — сначала сеть (по-настоящему, минуя HTTP-кэш браузера), при ошибке — офлайн-кэш
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        const resClone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// ==================== PUSH-УВЕДОМЛЕНИЯ ====================
// Формат данных, которые присылает Supabase Edge Function (см. send-push):
// { title, body, url, tag, type }
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { /* пустое/битое сообщение — покажем заголовок по умолчанию */ }

  const title = data.title || 'Simple Bake';
  const options = {
    body: data.body || '',
    // xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
    badge: './notification-badge-96.png',
    tag: data.tag || undefined,
    data: { url: data.url || './' }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(url).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
