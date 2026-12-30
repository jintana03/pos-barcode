const CACHE = 'barcode-kitpaisan-history14-release-v1';
const ASSETS = [
  "./pos-offline/pos-time.js",
  "./",
  "./index.html",
  "./sw.js",
  "./barcode-scanner-support.js?v=1",
  "./barcode-stock-policy-support.js?v=3",
  "./pos-offline/styles-fixed.css?v=46",
  "./pos-offline/manifest.webmanifest",
  "./pos-offline/shop-scope-kitpaisan.js",
  "./pos-offline/supabase-kitpaisan.js",
  "./pos-offline/auth-guard-kitpaisan.js",
  "./pos-offline/bill-kitpaisan.js",
  "./pos-offline/app-kitpaisan.js",
  "./pos-offline/history-kitpaisan.js",
  "./pos-offline/discount-kitpaisan.js",
  "./pos-offline/receipt-kitpaisan.js",
  "./pos-offline/receipt-history-support.js?v=1",
  "./pos-offline/cloud-kitpaisan.js",
  "./pos-offline/runtime-kitpaisan.css",
  "./pos-offline/layout-kitpaisan.js",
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
    keys.filter(key => key.startsWith('barcode-kitpaisan-') && key !== CACHE && key.startsWith('barcode-kitpaisan-')).map(key => caches.delete(key))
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
