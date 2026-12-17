const prefix = "shuati-next-",
  cacheName = prefix + "002";
const shell = [
  "/",
  "/index.html",
  "/app.js",
  "/data.js",
  "/samples.js",
  "/icons.js",
  "/xlsx.js",
  "/import.js",
  "/app.css",
  "/themes.css",
  "/cover.svg",
  "/template.xlsx",
  "/logo.svg",
  "/192.png",
  "/512.png",
  "/180.png",
  "/manifest.webmanifest",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll(shell.map((path) => new Request(path, { cache: "reload" }))),
      ),
  ),
);
self.addEventListener("message", (e) => {
  if (e.data === "activate") self.skipWaiting();
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k !== cacheName && k.startsWith(prefix)) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    url.origin !== self.location.origin ||
    e.request.method !== "GET" ||
    !shell.includes(url.pathname)
  )
    return;
  e.respondWith(
    caches
      .open(cacheName)
      .then(async (c) => (await c.match(url.pathname)) || fetch(e.request)),
  );
});
