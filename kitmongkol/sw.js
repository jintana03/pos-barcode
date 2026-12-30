const CACHE = 'barcode-kitmongkol-auth-cart-release-v2';
const ASSETS = [
  "./pos-offline/pos-time.js",
  "./",
  "./index.html",
  "./sw.js",
  "./barcode-scanner-support.js?v=1",
  "./pos-offline/styles-fixed.css?v=45",
  "./pos-offline/manifest.webmanifest",
  "./pos-offline/shop-scope-kitmongkol.js",
  "./pos-offline/supabase-kitmongkol.js",
  "./pos-offline/auth-guard-kitmongkol.js",
  "./pos-offline/bill-kitmongkol.js",
  "./pos-offline/app-kitmongkol.js",
  "./pos-offline/discount-kitmongkol.js",
  "./pos-offline/receipt-kitmongkol.js",
  "./pos-offline/receipt-history-support.js?v=1",
  "./pos-offline/cloud-kitmongkol.js",
  "./pos-offline/runtime-kitmongkol.css",
  "./pos-offline/layout-kitmongkol.js",
  "./pos-offline/category-sync.js",
  "./pos-offline/sku-support.js?v=44",
  "./pos-offline/product-search-support.js?v=44",
  "./pos-offline/unit-support.js?v=45",
  "./pos-offline/unit-display-support.js?v=44",
  "./pos-offline/hidden-products-support.js?v=2"
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('barcode-kitmongkol-') && key !== CACHE && key.startsWith('barcode-kitmongkol-')).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(self.registration.scope.replace(self.location.origin,''))) return;
  // Never cache API responses or authentication. A failed script must not receive HTML.
  event.respondWith(fetch(event.request,{cache:'no-store'}).then(response => {
    if (response.ok) { const copy=response.clone(); event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy))); }
    return response;
  }).catch(async () => {
    const cached=await caches.match(event.request);
    if (cached) return cached;
    if (event.request.mode==='navigate') return (await caches.match('./index.html')) || Response.error();
    return Response.error();
  }));
});
