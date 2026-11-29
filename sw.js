// Service worker of the web version (served by server.js, which fills in the
// build and the list of the app's files). It does three things:
//  1. Keeps every file of the app (precache, one cache per deploy), so the home-screen app
//     opens with no connection and a new deploy replaces the old set in one go.
//  2. Keeps the last good answer of each data request (/p/...) so screens still show
//     something when the phone is offline or the source is down. It says so to the page.
//  3. Waits for the person to accept a new version (js/webapp.js shows "Reload").
// Radar pictures are kept by the app itself (js/offline.js, js/idb.js).
const CACHE = "myweather-web-__BUILD__";
const DATA = "myweather-data"; // survives deploys; trimmed to the newest MAX_DATA answers
const MAX_DATA = 120;
const MAX_BYTES = 4 * 1024 * 1024;
const WAIT_MS = 6000; // a saved answer is used when the network takes longer than this
const FILES = (() => {
  try {
    return JSON.parse('__FILES__');
  } catch {
    return ["./", "index.html", "css/style.css", "js/app.js"];
  }
})();

self.addEventListener("install", (e) => {
  // No skipWaiting: an open app keeps its own consistent set of files until the
  // person taps Reload on the "new version" notice.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || req.headers.has("range")) return;
  if (url.pathname.startsWith("/p/") || url.pathname.startsWith("/data/")) return e.respondWith(data(e, req));
  if (url.pathname.startsWith("/frame") || url.pathname.startsWith("/push/") || url.pathname === "/healthz") return;
  e.respondWith(shell(req));
});

// The app's own files: from the cache (they are replaced as a set), the network if missing.
async function shell(req) {
  const hit = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
    return res;
  } catch (err) {
    if (req.mode === "navigate") {
      const home = await caches.match("index.html", { cacheName: CACHE });
      if (home) return home;
    }
    throw err;
  }
}

// Data: the network first; the last saved answer when it fails, errors or is slow.
async function data(e, req) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(req.url);
  const net = fetch(req).then((res) => {
    if (res.ok) e.waitUntil(save(cache, req.url, res.clone()));
    return res;
  });
  if (!hit) return net;
  const stale = () => {
    tell(Number(hit.headers.get("x-mw-saved")) || 0);
    return hit;
  };
  const slow = new Promise((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  try {
    const res = await Promise.race([net, slow]);
    if (!res) {
      net.catch(() => {});
      return stale();
    }
    return res.ok || res.status < 500 ? res : stale();
  } catch {
    return stale();
  }
}

async function save(cache, key, res) {
  try {
    const body = await res.blob();
    if (body.size > MAX_BYTES) return;
    const headers = { "x-mw-saved": String(Date.now()) };
    const type = res.headers.get("content-type");
    if (type) headers["content-type"] = type;
    await cache.put(key, new Response(body, { headers }));
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DATA))) await cache.delete(k);
  } catch {}
}

async function tell(at) {
  for (const c of await self.clients.matchAll()) c.postMessage({ type: "stale", at });
}

// Rain alerts (server push, see push.js). iOS needs a notification shown for
// every push, so one is always shown, even if the message is odd.
self.addEventListener("push", (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(m.title || "MyWeather", {
      body: m.body || "Rain is forecast at one of your places.",
      tag: m.tag || "rain",
      icon: "icons/icon-192.png",
      data: { url: m.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => "focus" in c);
      if (open) return open.navigate(url).then((c) => (c || open).focus()).catch(() => open.focus());
      return self.clients.openWindow(url);
    })
  );
});
