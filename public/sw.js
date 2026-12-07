// Wolfpack service worker: lets the new-spot page open with no signal, and
// shows push notifications (see the end of this file).
//
// What it keeps on the phone, and nothing else:
//   * the new-spot page (it lists only your circles' names),
//   * the site's code and fonts (/_next/static, the same for everyone),
//   * map tiles you've looked at, so those areas show offline.
// Every other page always comes from the network. Opening one with no signal
// (or a connection too slow to wait for) shows a "can't reach Wolfpack"
// page at the same address, with Try again and, when the new-spot page is
// kept, a button to save a spot offline. It never moves anyone to the
// new-spot page on its own. Signing out clears the page and tiles.
//
// Registered by src/components/offline-sync.tsx in production builds only.

const VERSION = "v1";
const PAGES = `wp-pages-${VERSION}`;
const STATIC = `wp-static-${VERSION}`;
const TILES = `wp-tiles-${VERSION}`;
const OFFLINE_PAGE = "/spots/new";

const TILE_HOSTS = ["tile.openstreetmap.org", "basemap.nationalmap.gov"];
const MAX_TILES = 2000; // roughly 40 MB
const MAX_STATIC = 400;
const PAGE_FRESH_MS = 6 * 60 * 60 * 1000;
// How long a page may take before it counts as no signal. Long, so a slow
// connection or a slow first load on the server still gets through.
const NAV_WAIT_MS = 20_000;
const TILE_WAIT_MS = 5_000;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = [PAGES, STATIC, TILES];
      for (const name of await caches.keys()) {
        if (name.startsWith("wp-") && !keep.includes(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "warm") event.waitUntil(warm(String(event.data.build || "")));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method === "POST" && url.origin === self.location.origin && url.pathname === "/auth/signout") {
    event.waitUntil(clearPrivate());
    return;
  }
  if (req.method !== "GET") return;

  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(navigate(event, req, url));
  } else if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticFile(req));
  } else if (TILE_HOSTS.includes(url.hostname)) {
    event.respondWith(tile(req));
  }
});

/** A copy of the new-spot page worth keeping: a real 200 page, not the sign-in redirect. */
function keepable(res) {
  return (
    res.ok &&
    res.type === "basic" &&
    !res.redirected &&
    new URL(res.url).pathname === OFFLINE_PAGE &&
    (res.headers.get("content-type") || "").includes("text/html")
  );
}

async function keepPage(res) {
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.set("x-wp-kept-at", String(Date.now()));
  const build = html.match(/<meta name="wp-build" content="([^"]*)"/);
  headers.set("x-wp-build", build ? build[1] : "");
  await (await caches.open(PAGES)).put(OFFLINE_PAGE, new Response(html, { status: 200, headers }));
  return html;
}

/**
 * Keeps a fresh copy of the new-spot page and every code file it names:
 * when there's none, when the site has been deployed since (`build`
 * differs), or every few hours (your circles may have changed).
 */
async function warm(build) {
  const kept = await caches.match(OFFLINE_PAGE, { cacheName: PAGES });
  const age = kept ? Date.now() - Number(kept.headers.get("x-wp-kept-at") || 0) : Infinity;
  const sameBuild = kept && kept.headers.get("x-wp-build") === build;
  if (sameBuild && age < PAGE_FRESH_MS) return;

  let res;
  try {
    res = await fetch(OFFLINE_PAGE, { credentials: "same-origin" });
  } catch {
    return;
  }
  if (!keepable(res)) return;
  const html = await keepPage(res);

  const files = new Set(html.match(/\/_next\/static\/[^"'\s\\)<>]+/g) || []);
  const cache = await caches.open(STATIC);
  await Promise.all(
    [...files].map(async (path) => {
      if (await cache.match(path)) return;
      try {
        const r = await fetch(path);
        if (r.ok) await cache.put(path, r);
      } catch {
        // Picked up next time.
      }
    }),
  );
  await trim(STATIC, MAX_STATIC);
}

// A page load can't take an abort signal, so a slow one races a timer.
function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms));
}

async function navigate(event, req, url) {
  try {
    const res = await Promise.race([fetch(req), timeout(NAV_WAIT_MS)]);
    if (url.pathname === OFFLINE_PAGE && keepable(res)) {
      event.waitUntil(keepPage(res.clone()).catch(() => {}));
    }
    return res;
  } catch {
    const kept = await caches.match(OFFLINE_PAGE, { cacheName: PAGES });
    if (kept && url.pathname === OFFLINE_PAGE) return kept;
    return offlinePage(url, Boolean(kept));
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Shown, at the address they tapped, when a page can't be reached. Try
 * again reloads that same page; saving a spot is offered, never forced.
 */
function offlinePage(url, canSaveSpot) {
  const here = escapeHtml(url.pathname + url.search);
  const saveSpot = canSaveSpot
    ? `<a class="btn second" href="${OFFLINE_PAGE}">Save a spot offline</a>
<p class="note">You can drop a pin with no signal. It uploads when you're back online.</p>`
    : `<p class="note">Once you've opened Wolfpack with signal, it can save spots on this phone even with no signal.</p>`;
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Can't reach Wolfpack</title>
<style>
:root{--paper:#eef0e5;--ink:#18221c;--muted:#4f5c53;--line:#cfd3c2;--blaze:#d9541a;--on-blaze:#fff;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--paper:#2e2823;--ink:#fdf7ec;--muted:#dccdb6;--line:#615446;--blaze:#ff8a3d;--on-blaze:#1f0e03}}
body{font-family:system-ui,sans-serif;background:var(--paper);color:var(--ink);padding:24px 16px;max-width:36rem;margin:auto;display:flex;flex-direction:column;gap:12px}
h1{margin:0;font-size:1.6rem}
p{margin:0;line-height:1.45}
.btn{display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:6px;font-weight:600;text-decoration:none;padding:0 16px}
.first{background:var(--blaze);color:var(--on-blaze)}
.second{border:1px solid var(--line);color:var(--ink)}
.note{font-size:.875rem;color:var(--muted)}
</style>
<body>
<h1>Can't reach Wolfpack</h1>
<p>Your phone has no signal right now, or the connection is too slow. Nothing's wrong with the app.</p>
<a class="btn first" href="${here}">Try again</a>
${saveSpot}
</body></html>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

// Code files have the build's fingerprint in their names, so a kept copy is
// never out of date.
async function staticFile(req) {
  const cache = await caches.open(STATIC);
  const kept = await cache.match(req);
  if (kept) return kept;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    void trim(STATIC, MAX_STATIC);
  }
  return res;
}

// Tiles come from the network as usual; the kept copy is for when there's
// no signal (or it's too slow to wait for).
let tilePuts = 0;
async function tile(req) {
  const cache = await caches.open(TILES);
  const network = fetch(req).then(async (res) => {
    if (res.ok && res.type === "cors") {
      await cache.put(req, res.clone());
      if (++tilePuts % 50 === 0) void trim(TILES, MAX_TILES);
    }
    return res;
  });
  network.catch(() => {}); // Handled below; keeps a late failure quiet.
  const slow = new Promise((resolve) => setTimeout(resolve, TILE_WAIT_MS, null));
  try {
    const first = await Promise.race([network, slow]);
    if (first) return first;
    return (await cache.match(req)) || (await network);
  } catch {
    return (await cache.match(req)) || Response.error();
  }
}

/** Drops the oldest entries past `max`. */
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function clearPrivate() {
  await caches.delete(PAGES);
  await caches.delete(TILES);
  // A signed-out phone stops getting the pack's notifications. The server
  // forgets the device the next time a send to it fails.
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {
    // No push support here.
  }
}

// ---------------------------------------------------------------------------
// Push notifications. The server (src/lib/push.ts) sends
// { title, body, url, tag }; tapping one opens url on this site.
// ---------------------------------------------------------------------------

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(String(data.title || "Wolfpack"), {
      body: String(data.body || ""),
      icon: "/icons/icon-192.png",
      tag: data.tag ? String(data.tag) : undefined,
      // A newer message from the same chat room still buzzes.
      renotify: Boolean(data.tag),
      data: { url: safePath(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Reuse an open Wolfpack window if there is one.
      for (const w of windows) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        try {
          await w.focus();
          if (w.url !== url) await w.navigate(url);
          return;
        } catch {
          break; // A window this worker doesn't control: open a new one.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

/** Only paths on this site: a notification can't send anyone elsewhere. */
function safePath(path) {
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? path : "/";
}
