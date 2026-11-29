// Checks of the rain alerts server code (push.js): node scripts/test-push.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const push = require("../push.js");
const u = (s) => Buffer.from(s, "base64url");
let n = 0;
const ok = (name) => console.log(`ok ${++n} ${name}`);

// RFC 8291 appendix A: the example message, byte for byte.
{
  const body = push.encrypt("When I grow up, I want to be a watermelon",
    u("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"), u("BTBZMqHH6r4Tts7J_aSIgg"),
    { asPrivate: u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), salt: u("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(body.toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  ok("encryption matches the RFC 8291 example");
}

// A key pair like scripts/vapid.mjs makes, and a "phone" that can decrypt.
function vapid() {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const j = privateKey.export({ format: "jwk" });
  return { VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), u(j.x), u(j.y)]).toString("base64url"), VAPID_PRIVATE_KEY: j.d };
}
function phone(host = "fcm.googleapis.com") {
  const e = crypto.createECDH("prime256v1");
  e.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    e, auth,
    sub: { endpoint: `https://${host}/fcm/send/${crypto.randomBytes(6).toString("hex")}`, keys: { p256dh: e.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } },
    decrypt(body) {
      const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), rest = body.subarray(21 + idlen);
      const ikm = Buffer.from(crypto.hkdfSync("sha256", e.computeSecret(asPub), auth, Buffer.concat([Buffer.from("WebPush: info\0"), e.getPublicKey(), asPub]), 32));
      const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
      const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
      const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
      d.setAuthTag(rest.subarray(rest.length - 16));
      const plain = Buffer.concat([d.update(rest.subarray(0, rest.length - 16)), d.final()]);
      assert.equal(plain[plain.length - 1], 2);
      return JSON.parse(plain.subarray(0, -1).toString());
    },
  };
}

// VAPID header verifies with the public key.
{
  const env = vapid();
  const keys = push.vapidKeys(env);
  const h = push.vapidHeader(keys, "https://fcm.googleapis.com/fcm/send/x", "mailto:a@b.c");
  const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(h);
  assert.equal(k, env.VAPID_PUBLIC_KEY);
  const [a, b, sig] = t.split(".");
  const pub = u(k);
  const pk = crypto.createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
  assert.ok(crypto.verify("sha256", Buffer.from(`${a}.${b}`), { key: pk, dsaEncoding: "ieee-p1363" }, u(sig)));
  assert.equal(JSON.parse(u(b)).aud, "https://fcm.googleapis.com");
  assert.equal(push.vapidKeys({}), null);
  ok("VAPID header signs and verifies");
}

// The whole flow with a fake push service and fake Open-Meteo.
async function flow(store) {
  const env = vapid();
  const ph = phone();
  const sent = [];
  let wet = true;
  let clock = Date.parse("2026-11-29T10:00:00Z"); // 15:30 IST
  const fakeFetch = async (url, init) => {
    url = String(url);
    if (url.startsWith("https://api.open-meteo.com/")) {
      const q = new URL(url).searchParams;
      const lats = q.get("latitude").split(",");
      const mk = () => ({ minutely_15: { time: Array.from({ length: 7 }, (_, i) => new Date(clock + 19800000 + i * 900000).toISOString().slice(0, 16)), precipitation: wet ? [0, 0, 0.6, 0.5, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0] } });
      const arr = lats.map(mk);
      return new Response(JSON.stringify(arr.length === 1 ? arr[0] : arr));
    }
    sent.push({ url, init });
    return new Response(null, { status: 201 });
  };
  const api = push.create(env, { store, fetch: fakeFetch, now: () => clock, log: () => {} });
  const call = async (method, p, body) => {
    const res = { status: 0, text: "" };
    const req = Object.assign(new (require("node:stream").Readable)({ read() {} }), { method, url: p });
    const r = new Promise((resolve) => {
      res.writeHead = (s) => (res.status = s);
      res.end = (t) => resolve({ status: res.status, json: t ? JSON.parse(t) : null });
    });
    api.handle(req, res, p);
    if (body !== undefined) req.push(JSON.stringify(body));
    req.push(null);
    return r;
  };
  assert.deepEqual((await call("GET", "/push/key")).json, { enabled: true, key: env.VAPID_PUBLIC_KEY });
  const places = [{ id: "a1", name: "Farm", lat: 12.9, lon: 80.2 }, { id: "b2", name: "Home", lat: 13.08, lon: 80.27 }];
  assert.equal((await call("POST", "/push/subscribe", { subscription: { endpoint: "https://evil.example/x", keys: ph.sub.keys }, places })).status, 400);
  assert.equal((await call("POST", "/push/subscribe", { subscription: ph.sub, places: "x" })).status, 400);
  assert.equal((await call("POST", "/push/subscribe", { subscription: ph.sub, places, quiet: true })).status, 200);
  ok("subscribe accepts a push service address, refuses others");

  let r = await api.checkOnce();
  assert.equal(r.sent, 2);
  assert.equal(sent.length, 2);
  const msg = ph.decrypt(sent[0].init.body);
  assert.equal(msg.title, "Rain coming to Farm");
  assert.equal(msg.body, "Rain in about 30 minutes.");
  assert.equal(msg.tag, "rain-a1");
  assert.match(sent[0].init.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(sent[0].init.headers["Content-Encoding"], "aes128gcm");
  ok("rain ahead sends one decryptable notification per place");

  r = await api.checkOnce();
  assert.equal(sent.length, 2);
  ok("no repeat inside the cooldown");

  wet = false; clock += 900000;
  await api.checkOnce();
  wet = true; clock += 900000;
  r = await api.checkOnce();
  assert.equal(r.sent, 2);
  ok("alerts again when it dried out and rain returns");

  clock = Date.parse("2026-11-29T18:30:00Z"); // 00:00 IST
  await call("POST", "/push/subscribe", { subscription: ph.sub, places, quiet: true });
  wet = false; await api.checkOnce(); wet = true; clock += 3600000 * 4;
  clock = Date.parse("2026-11-29T19:00:00Z"); // 00:30 IST
  const before = sent.length;
  await api.checkOnce();
  assert.equal(sent.length, before);
  await call("POST", "/push/subscribe", { subscription: ph.sub, places, quiet: false });
  await api.checkOnce();
  assert.ok(sent.length > before);
  ok("quiet hours hold alerts back, and can be turned off");

  assert.equal((await call("POST", "/push/unsubscribe", { endpoint: ph.sub.endpoint })).status, 200);
  assert.deepEqual(await api.checkOnce(), { subs: 0, sent: 0 });
  ok("unsubscribe removes the phone");

  // A gone phone (410) is dropped.
  await call("POST", "/push/subscribe", { subscription: ph.sub, places, quiet: false });
  api.ctx.fetch = async (url) => (String(url).includes("open-meteo") ? fakeFetch(url) : new Response(null, { status: 410 }));
  clock += 6 * 3600000;
  await api.checkOnce();
  assert.deepEqual(await api.checkOnce(), { subs: 0, sent: 0 });
  ok("a phone the push service has forgotten (410) is dropped");
}

const file = path.join(os.tmpdir(), `mw-push-test-${process.pid}.json`);
await flow(push.makeStore({ PUSH_STORE_FILE: file }));
fs.rmSync(file, { force: true });
ok("file store");

// Redis store, when redis-server is installed.
try {
  const port = 36379;
  const rs = spawn("redis-server", ["--port", String(port), "--save", "", "--bind", "127.0.0.1"], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  try {
    await flow(push.makeStore({ REDIS_URL: `redis://127.0.0.1:${port}` }));
    ok("redis store");
    const authed = push.makeStore({ REDIS_URL: `redis://:pw@127.0.0.1:${port}` });
    await assert.rejects(authed.save({ x: 1 })); // server has no password: AUTH is refused
    ok("redis AUTH is sent");
  } finally {
    rs.kill();
  }
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  console.log("skipped redis store (no redis-server)");
}
console.log("all passed");
