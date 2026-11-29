// Rain alerts for the web version (Web Push). No dependencies.
//
//  - GET  /push/key          { enabled, key }  the public VAPID key, or enabled:false
//  - POST /push/subscribe    { subscription, places, quiet }  saves this phone's
//                            subscription and My places (sent again on every open)
//  - POST /push/unsubscribe  { endpoint }       forgets it
//
// Every few minutes the server asks Open-Meteo for the next 90 minutes of
// rain at each saved place and sends a notification when rain is on or coming.
// Settings (Heroku config vars): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (make a
// pair with `node scripts/vapid.mjs`), VAPID_SUBJECT (optional), and optionally
// REDIS_URL (Heroku Key-Value Store) so subscriptions survive dyno restarts.
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const tls = require("node:tls");
const crypto = require("node:crypto");

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const unb64u = (s) => Buffer.from(String(s), "base64url");

// ---- Web Push: VAPID (RFC 8292) and message encryption (RFC 8291) --------

function vapidKeys(env) {
  const pub = unb64u(env.VAPID_PUBLIC_KEY || "");
  const priv = unb64u(env.VAPID_PRIVATE_KEY || "");
  if (pub.length !== 65 || pub[0] !== 4 || priv.length !== 32) return null;
  const key = crypto.createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d: b64u(priv), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) },
  });
  return { pub: b64u(pub), key };
}

function vapidHeader(keys, endpoint, subject) {
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const head = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" })) + "." + b64u(JSON.stringify(claims));
  const sig = crypto.sign("sha256", Buffer.from(head), { key: keys.key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${b64u(sig)}, k=${keys.pub}`;
}

/** The body of a Web Push request: `plain` encrypted for the phone (aes128gcm, one record). `fixed` is for the RFC's test vector. */
function encrypt(plain, uaPublic, authSecret, fixed = {}) {
  const ecdh = crypto.createECDH("prime256v1");
  if (fixed.asPrivate) ecdh.setPrivateKey(fixed.asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = fixed.salt || crypto.randomBytes(16);
  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32)
  );
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

async function sendPush(sub, payload, ctx) {
  const body = encrypt(JSON.stringify(payload), unb64u(sub.keys.p256dh), unb64u(sub.keys.auth));
  return ctx.fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: vapidHeader(ctx.keys, sub.endpoint, ctx.subject),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "3600",
      Urgency: "high",
    },
    body,
    signal: AbortSignal.timeout(15000),
  });
}

// Only the browsers' own push services (a phone-supplied address must not make
// the server call anything else).
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "web.push.apple.com",
  "push.apple.com",
  "push.services.mozilla.com",
  "notify.windows.com",
];
const hostOk = (h) => PUSH_HOSTS.some((d) => h === d || h.endsWith("." + d));

// ---- Storage: Redis when REDIS_URL is set (survives restarts), else a file ----

function redisCall(url, args) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const port = Number(u.port) || 6379;
    const onConnect = () => {
      const cmd = (a) => `*${a.length}\r\n` + a.map((x) => `$${Buffer.byteLength(x)}\r\n${x}\r\n`).join("");
      if (u.password) sock.write(cmd(u.username && u.username !== "" ? ["AUTH", decodeURIComponent(u.username), decodeURIComponent(u.password)] : ["AUTH", decodeURIComponent(u.password)]));
      sock.write(cmd(args));
    };
    // Heroku's Redis uses a self-signed certificate on rediss://.
    const sock = u.protocol === "rediss:"
      ? tls.connect({ host: u.hostname, port, rejectUnauthorized: false }, onConnect)
      : net.connect({ host: u.hostname, port }, onConnect);
    sock.setTimeout(10000, () => sock.destroy(new Error("redis timeout")));
    let buf = Buffer.alloc(0);
    let need = u.password ? 2 : 1; // replies still to read; the last one is ours
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const r = parseReply(buf);
        if (!r) return;
        buf = buf.subarray(r.used);
        if (r.error) {
          sock.destroy();
          return reject(new Error("redis: " + r.error));
        }
        if (--need === 0) {
          sock.destroy();
          return resolve(r.value);
        }
      }
    });
    sock.on("error", reject);
  });
}

function parseReply(buf) {
  const nl = buf.indexOf("\r\n");
  if (nl < 0) return null;
  const line = buf.toString("utf8", 1, nl);
  const t = String.fromCharCode(buf[0]);
  if (t === "-") return { error: line, used: nl + 2 };
  if (t === "+" || t === ":") return { value: line, used: nl + 2 };
  if (t === "$") {
    const n = Number(line);
    if (n < 0) return { value: null, used: nl + 2 };
    if (buf.length < nl + 2 + n + 2) return null;
    return { value: buf.toString("utf8", nl + 2, nl + 2 + n), used: nl + 2 + n + 2 };
  }
  return { error: "unexpected reply", used: nl + 2 };
}

function makeStore(env) {
  const KEY = "myweather:push";
  if (env.REDIS_URL) {
    return {
      kind: "redis",
      async load() {
        const t = await redisCall(env.REDIS_URL, ["GET", KEY]);
        return t ? JSON.parse(t) : {};
      },
      async save(data) {
        await redisCall(env.REDIS_URL, ["SET", KEY, JSON.stringify(data)]);
      },
    };
  }
  const file = env.PUSH_STORE_FILE || path.join(os.tmpdir(), "myweather-push.json");
  return {
    kind: "file",
    async load() {
      try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
      } catch {
        return {};
      }
    },
    async save(data) {
      fs.writeFileSync(file + ".tmp", JSON.stringify(data));
      fs.renameSync(file + ".tmp", file);
    },
  };
}

// ---- Rain check ---------------------------------------------------------

const AHEAD = 6; // 15-minute steps looked at: the next 90 minutes
const WET_MM = 0.2; // mm in a 15-minute step that counts as rain
const COOLDOWN_MS = 3 * 3600 * 1000; // one alert per place in this time
const STALE_MS = 90 * 24 * 3600 * 1000; // a phone that never opened the app for this long is dropped
const MAX_PLACES = 12;

const r4 = (v) => Math.round(v * 10000) / 10000;
const key2 = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** Per location (key "lat,lon" at 0.01°): { raining, eta (minutes), mm } from Open-Meteo's 15-minute rain. */
async function forecastRain(keys, ctx) {
  const out = new Map();
  const list = [...keys];
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    const q = new URLSearchParams({
      latitude: chunk.map((k) => k.split(",")[0]).join(","),
      longitude: chunk.map((k) => k.split(",")[1]).join(","),
      minutely_15: "precipitation",
      forecast_minutely_15: String(AHEAD + 1),
      past_minutely_15: "0",
      timezone: "Asia/Kolkata",
    });
    const res = await ctx.fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const j = await res.json();
    const arr = Array.isArray(j) ? j : [j];
    chunk.forEach((k, n) => {
      const v = arr[n]?.minutely_15?.precipitation;
      const t = arr[n]?.minutely_15?.time;
      if (!Array.isArray(v) || !Array.isArray(t)) return;
      // The first step starts at or before now: slot 0 is "now".
      const now = Date.now();
      let first = 0;
      for (let s = 0; s < t.length; s++) if (Date.parse(t[s] + "+05:30") <= now) first = s;
      const steps = v.slice(first, first + AHEAD).map((x) => (typeof x === "number" ? x : 0));
      const at = steps.findIndex((x) => x >= WET_MM);
      out.set(k, { raining: at === 0, eta: at < 0 ? null : at * 15, mm: at < 0 ? 0 : steps.slice(at).reduce((a, b) => a + b, 0) });
    });
  }
  return out;
}

function message(place, w) {
  if (w.raining) return { title: `Raining at ${place.name}`, body: "Rain is falling there now, and the forecast says it continues." };
  const m = Math.max(15, Math.round(w.eta / 15) * 15);
  return { title: `Rain coming to ${place.name}`, body: `Rain in about ${m} minutes.` };
}

// 10 pm to 6 am IST.
const night = (ms) => {
  const h = Number(new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(11, 13));
  return h >= 22 || h < 6;
};

/** One round: look up the rain, notify whoever is due. Returns a count for the log. */
async function checkOnce(ctx) {
  const data = await ctx.store.load();
  const subs = data.subs || {};
  const now = ctx.now();
  let changed = false;
  for (const [id, s] of Object.entries(subs)) {
    if (now - s.seen > STALE_MS) {
      delete subs[id];
      changed = true;
    }
  }
  const keys = new Set();
  for (const s of Object.values(subs)) for (const p of s.places) keys.add(key2(p.lat, p.lon));
  if (!keys.size) {
    if (changed) await ctx.store.save({ subs });
    return { subs: 0, sent: 0 };
  }
  const rain = await forecastRain(keys, ctx);
  let sent = 0;
  for (const [id, s] of Object.entries(subs)) {
    if (s.quiet && night(now)) continue;
    s.last = s.last || {};
    for (const p of s.places) {
      const w = rain.get(key2(p.lat, p.lon));
      if (!w) continue;
      const wet = w.raining || w.eta !== null;
      if (!wet) {
        // Dry again: the next rain may alert as soon as it is forecast.
        if (s.last[p.id]) {
          delete s.last[p.id];
          changed = true;
        }
        continue;
      }
      if (s.last[p.id] && now - s.last[p.id] < COOLDOWN_MS) continue;
      const msg = message(p, w);
      try {
        const r = await sendPush(s.sub, { ...msg, tag: `rain-${p.id}`, url: "/#myplaces" }, ctx);
        if (r.status === 404 || r.status === 410) {
          delete subs[id];
          changed = true;
          break;
        }
        if (r.ok) {
          s.last[p.id] = now;
          changed = true;
          sent++;
        } else ctx.log(`push ${r.status} from ${new URL(s.sub.endpoint).hostname}`);
      } catch (e) {
        ctx.log("push failed: " + (e.message || e));
      }
    }
  }
  if (changed) await ctx.store.save({ subs });
  return { subs: Object.keys(subs).length, sent };
}

// ---- HTTP ---------------------------------------------------------------

function cleanPlaces(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const p of list.slice(0, MAX_PLACES)) {
    if (!p || typeof p.id !== "string" || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    if (p.lat < -90 || p.lat > 90 || p.lon < -180 || p.lon > 180) continue;
    out.push({ id: p.id.slice(0, 24), name: String(p.name || "My place").slice(0, 40), lat: r4(p.lat), lon: r4(p.lon) });
  }
  return out;
}

function cleanSub(s) {
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== "https:" || !hostOk(u.hostname) || String(s.endpoint).length > 600) return null;
    if (unb64u(s.keys.p256dh).length !== 65 || unb64u(s.keys.auth).length < 16) return null;
    return { endpoint: String(s.endpoint), keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } };
  } catch {
    return null;
  }
}

const subId = (endpoint) => crypto.createHash("sha256").update(endpoint).digest("base64url").slice(0, 22);

function json(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req, max = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const parts = [];
    req.on("data", (d) => {
      n += d.length;
      if (n > max) {
        reject(new Error("too large"));
        req.destroy();
      } else parts.push(d);
    });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

function create(env = process.env, overrides = {}) {
  const keys = vapidKeys(env);
  const ctx = {
    keys,
    subject: env.VAPID_SUBJECT || "https://github.com/gkgsiva/myweather",
    store: overrides.store || makeStore(env),
    fetch: overrides.fetch || fetch,
    now: overrides.now || Date.now,
    log: overrides.log || ((m) => console.log("[push] " + m)),
  };
  let queue = Promise.resolve(); // writes to the store go one at a time

  async function handle(req, res, pathname) {
    if (pathname === "/push/key" && req.method === "GET") {
      return json(res, 200, keys ? { enabled: true, key: keys.pub } : { enabled: false });
    }
    if (!keys) return json(res, 503, { error: "Rain alerts are not set up on this server." });
    if (req.method !== "POST" || !/^\/push\/(un)?subscribe$/.test(pathname)) return json(res, 404, { error: "Not found" });
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { error: "Bad request" });
    }
    const unsub = pathname.endsWith("/unsubscribe");
    const sub = unsub ? { endpoint: String(body?.endpoint || "") } : cleanSub(body?.subscription || {});
    if (!sub) return json(res, 400, { error: "Bad subscription" });
    const id = subId(sub.endpoint);
    const places = unsub ? null : cleanPlaces(body.places);
    if (!unsub && !places) return json(res, 400, { error: "Bad places" });
    try {
      await (queue = queue.then(async () => {
        const data = await ctx.store.load();
        const subs = data.subs || {};
        if (unsub) delete subs[id];
        else {
          const old = subs[id];
          // Keep when a place was last alerted, for places still saved.
          const last = {};
          for (const p of places) if (old?.last?.[p.id]) last[p.id] = old.last[p.id];
          subs[id] = { sub, places, quiet: body.quiet !== false, seen: ctx.now(), last };
        }
        await ctx.store.save({ subs });
      }));
    } catch (e) {
      queue = Promise.resolve();
      ctx.log("store failed: " + (e.message || e));
      return json(res, 500, { error: "Couldn't save" });
    }
    json(res, 200, { ok: true });
  }

  let timer = null;
  function start(everyMs = 10 * 60 * 1000) {
    if (!keys) return console.log("[push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set: rain alerts are off");
    console.log(`[push] rain alerts on (store: ${ctx.store.kind})`);
    const tick = () =>
      (queue = queue
        .then(() => checkOnce(ctx))
        .then((r) => r.sent && ctx.log(`sent ${r.sent}`))
        .catch((e) => ctx.log("check failed: " + (e.message || e))));
    timer = setInterval(tick, everyMs);
    setTimeout(tick, 30000);
  }

  return { handle, start, stop: () => clearInterval(timer), checkOnce: () => checkOnce(ctx), ctx };
}

module.exports = { create, encrypt, vapidKeys, vapidHeader, hostOk, forecastRain, makeStore };
