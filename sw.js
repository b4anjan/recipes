// Mohanika's Kitchen service worker.
// 1. Timer notifications: shows them and reopens the recipe when one is tapped.
// 2. Offline: pages and site files always come from the network first, so a visitor
//    never sees an old copy while online. Each page opened is also saved on the phone;
//    with no signal, the saved copy opens instead, and pages never opened show offline.html.
// Photos from other websites, fonts and the music file are left alone (not saved).
const CACHE = "mk-v1";
const OFFLINE = "offline.html";
const PRECACHE = ["./", OFFLINE, "install.js", "music.js", "manifest.webmanifest", "images/icon-192.png"];
const SLOW_MS = 4000; // weak kitchen Wi-Fi: after 4 s, use the saved page if there is one

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mk-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function save(req, res) {
  if (res && res.ok && res.type === "basic") {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // other sites: browser handles it
  if (req.headers.has("range") || url.pathname.includes("/audio/")) return; // music streams

  if (req.mode === "navigate") {
    const key = url.origin + url.pathname;                    // ignore #step links and ?query
    e.respondWith((async () => {
      const cached = await caches.match(key);
      const net = fetch(req).then((res) => save(key, res));
      try {
        if (!cached) return await net;
        return await Promise.race([
          net,
          new Promise((resolve) => setTimeout(() => resolve(cached), SLOW_MS)),
        ]);
      } catch (err) {
        return cached || (await caches.match(OFFLINE)) || Response.error();
      }
    })());
    return;
  }

  // Same-site files (scripts, our own photos, icons): network first, saved copy when offline.
  e.respondWith(
    fetch(req).then((res) => save(req, res)).catch(() => caches.match(req).then((r) => r || Response.error()))
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  const base = url.split("#")[0];
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.split("#")[0] === base && "focus" in c) return c.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
