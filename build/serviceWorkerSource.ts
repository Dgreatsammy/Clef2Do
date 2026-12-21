// Pure generator for the offline service worker (D-038, offline-share Req 1.2, 1.3).
// The worker resolves every file against its own scope, so it works under any base path.

export interface ServiceWorkerSourceOptions {
  /** Content-derived version; becomes part of the cache name. */
  version: string;
  /** Output files, relative to the worker's location, using forward slashes. */
  files: readonly string[];
}

export const CACHE_PREFIX = 'solfa-studio-';
/** Library scores live in their own cache. Its prefix differs from CACHE_PREFIX so app updates keep it. */
export const LIBRARY_CACHE = 'solfa-library-v1';

export function serviceWorkerSource({ version, files }: ServiceWorkerSourceOptions): string {
  return `'use strict';
// Generated at build time. Do not edit.
const PREFIX = ${JSON.stringify(CACHE_PREFIX)};
const CACHE = PREFIX + ${JSON.stringify(version)};
const SCOPE = self.registration.scope;
const FILES = ${JSON.stringify(files)}.map(function (file) { return new URL(file, SCOPE).href; });
const PRECACHED = new Set(FILES);
const APP_SHELL = new URL('index.html', SCOPE).href;
const ORIGIN = new URL(SCOPE).origin;
const LIBRARY_CACHE = ${JSON.stringify(LIBRARY_CACHE)};
const LIBRARY_PATH = new URL('library/', SCOPE).pathname;

function isLibraryScore(url) {
  return url.pathname.startsWith(LIBRARY_PATH) && (url.pathname.endsWith('.mxl') || url.pathname.endsWith('.musicxml'));
}

// Library scores are not precached. The first time one is used it is stored; after that it works offline.
function libraryScore(request) {
  return caches.open(LIBRARY_CACHE).then(function (cache) {
    return cache.match(request.url).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (response && response.ok) return cache.put(request.url, response.clone()).then(function () { return response; });
        return response;
      });
    });
  });
}

// addAll is atomic: if any file fails, nothing is stored and the install fails. Redirected responses
// cannot answer navigations, so any that were stored are re-wrapped as plain responses afterwards.
function precache(cache) {
  return cache
    .addAll(FILES.map(function (url) { return new Request(url, { cache: 'reload' }); }))
    .then(function () { return cache.keys(); })
    .then(function (requests) {
      return Promise.all(
        requests.map(function (request) {
          return cache.match(request).then(function (response) {
            if (!response || !response.redirected) return undefined;
            return response.blob().then(function (body) {
              return cache.put(request, new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }));
            });
          });
        }),
      );
    });
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(precache));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) { return key.startsWith(PREFIX) && key !== CACHE; })
            .map(function (key) { return caches.delete(key); }),
        );
      })
      .then(function () { return self.clients.claim(); }),
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Library scores are cache-first at runtime. Precached files are cache-first and navigations get the cached app shell. Everything else
// (including anything a user might import) is left to the browser and is never cached.
self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return;
  if (url.pathname.startsWith(new URL('listen-test/', SCOPE).pathname)) return; // temporary preview page, not the app
  if (isLibraryScore(url)) {
    event.respondWith(libraryScore(request));
    return;
  }
  let key;
  if (request.mode === 'navigate') key = APP_SHELL;
  else if (PRECACHED.has(url.href)) key = url.href;
  else return;
  event.respondWith(
    caches
      .open(CACHE)
      .then(function (cache) { return cache.match(key); })
      .then(function (cached) { return cached || fetch(request); }),
  );
});
`;
}
