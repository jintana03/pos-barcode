const CACHE = 'barcode-kitpaisan-durable-v2-bangkok-date-v1';
const ASSETS = [
  "./pos-offline/pos-time.js",
  "./",
  "./index.html",
  "./pos-offline/manifest.webmanifest",
  "./pos-offline/styles-fixed.css?v=46",
  "./pos-offline/shop-scope.js?v=2",
  "./pos-offline/category-sync.js",
  "./pos-offline/supabase-client-durable.js?v=2",
  "./pos-offline/auth-support.js?v=53",
  "./pos-offline/app-durable.js?v=1",
  "./pos-offline/sku-support.js?v=44",
  "./pos-offline/discount-support.js?v=44",
  "./pos-offline/product-search-support.js?v=44",
  "./pos-offline/unit-support.js?v=45",
  "./pos-offline/unit-display-support.js?v=44",
  "./pos-offline/receipt-template.js?v=45",
  "./pos-offline/cloud-sync-durable.js?v=2",
  "./pos-offline/receipt-history-support.js?v=1",
  "./pos-offline/hidden-products-support.js?v=2",
  "./barcode-stock-policy-support.js?v=3",
  "./barcode-scanner-support.js?v=1"
];
self.addEventListener('install', event => { self.skipWaiting(); event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))); });
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE && (key.startsWith('barcode-kitpaisan-'))).map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(new URL('./', self.location.href).pathname)) return;
  event.respondWith(fetch(event.request, {cache:'no-store'}).then(response => {
    if(response.ok) {
      const copy=response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request,copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.open(CACHE).then(cache => cache.match(event.request));
    if(cached) return cached;
    if(event.request.mode === 'navigate') return caches.open(CACHE).then(cache => cache.match('./index.html'));
    return Response.error();
  }));
});
