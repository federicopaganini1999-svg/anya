/* Anya: tiene una copia dei file della pagina, cosi' si apre anche senza rete.
 * Prima prova la rete (per avere sempre l'ultima versione), se non c'e' usa la copia. */
const CACHE = 'anya-v32';
const FILE = ['./', 'index.html', 'anya.css', 'anya.js', 'anya-web.js', 'config.js', 'manifest.webmanifest',
  'icone/icona-180.png', 'icone/icona-192.png', 'icone/icona-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Google e il resto: mai in copia
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })      // chiede sempre al sito se c'e' una versione nuova (GitHub tiene i file 10 minuti)
      .then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
