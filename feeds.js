// Data the web server keeps fresh itself (used by server.js; not served to browsers).
//
// GitHub's scheduled workflows run late (often every 6-8 hours), so on the web
// version the data would go stale. Here the server reads two sources on its own
// every REFRESH_MINUTES (default 120) and serves them from memory:
//
//  - Weather Union (the same job as scripts/weather_union.py): needs the key in
//    WEATHER_UNION_KEY, which stays on the server. Served at
//    /data/weatherunion/{latest,history,localities}.json, the same files the
//    workflow writes to the `data` branch. If the server has no key, hasn't
//    read yet, or its last reading is old, the data branch's copy is served.
//  - TN-SMART rain gauges: today's and yesterday's hourly file, served at
//    /data/tnsmart/hourly_rainfall_<day>.json. (Any other day is fetched when
//    asked for and kept for a while.) The page falls back to TN-SMART itself.
//
// js/webproxy.js sends the app's requests for these to /data/. Settings are
// environment variables (README): WEATHER_UNION_KEY, REFRESH_MINUTES
// (default 120), WEATHER_UNION_DAILY_CALLS (default 800 of Weather Union's 1000 a
// day: the readings are spaced out to stay under it).
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const KEY = process.env.WEATHER_UNION_KEY || "";
// How often the server reads its sources: the Heroku config var REFRESH_MINUTES (default 120 = 2 hours).
const REFRESH_MIN = Math.max(5, Number(process.env.REFRESH_MINUTES) || 120);
const INTERVAL_MS = REFRESH_MIN * 60000;
const DAILY_CALLS = Math.max(50, Number(process.env.WEATHER_UNION_DAILY_CALLS) || 800);
const UA = "MyWeather-web/1 (+https://github.com/gkgsiva/myweather)";
const WU_API = "https://www.weatherunion.com/gw/weather/external/v0/get_locality_weather_data";
const WU_PAGE = "https://www.weatherunion.com/";
const GH = "https://raw.githubusercontent.com/gkgsiva/MyWeather/data/weatherunion/";
const TNS = "https://beta-tnsmart.rimes.int/Rainfall_Python_IDW/Hourly_json/";
const IST_MS = 5.5 * 3600 * 1000;
const KEEP = 48;
const OTHER_EVERY_MS = 3 * 3600 * 1000;
const OTHER_CAP = 25;
const TN_CITIES = new Set([
  "Chennai", "Coimbatore", "Salem", "Madurai", "Tiruchirappalli", "Trichy", "Tirunelveli", "Erode", "Vellore",
  "Thoothukudi", "Tuticorin", "Thanjavur", "Tiruppur", "Hosur", "Kanyakumari", "Nagercoil", "Karur", "Dindigul",
  "Kanchipuram", "Tiruvannamalai", "Cuddalore", "Puducherry", "Pondicherry",
]);
const STATE_FILE = path.join(os.tmpdir(), "myweather-wu-state.json");

const log = (...a) => console.log("[feeds]", ...a);
const num = (v) => {
  const f = Number(v);
  return v === null || v === "" || v === undefined || !Number.isFinite(f) ? null : f;
};
const istIso = (ms = Date.now()) => new Date(ms + IST_MS).toISOString().slice(0, 16) + "+05:30";
const istDay = (ms = Date.now()) => new Date(ms + IST_MS).toISOString().slice(0, 10);

async function getJson(url, headers = {}, timeout = 30000) {
  const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

// ---- Weather Union -------------------------------------------------------

const wu = { latest: null, history: { areas: {} }, locs: [], calls: [], otherAt: 0, lastTry: 0, busy: false, readAt: 0 };

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ latest: wu.latest, history: wu.history, locs: wu.locs, calls: wu.calls, otherAt: wu.otherAt, readAt: wu.readAt }));
  } catch {}
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    Object.assign(wu, { latest: s.latest || null, history: s.history || { areas: {} }, locs: s.locs || [], calls: s.calls || [], otherAt: s.otherAt || 0, readAt: s.readAt || 0 });
  } catch {}
}

// The JSON object that starts at text[start] (string-aware brace matching).
function objectAt(text, start) {
  let depth = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error("unterminated");
}

// Same as discover() in scripts/weather_union.py.
async function discover() {
  const r = await fetch(WU_PAGE, { headers: { "User-Agent": "MyWeather" }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const t = (await r.text()).replace(/\\"/g, '"');
  const found = [];
  for (const m of t.matchAll(/\{"city_id":"ZWC\d+"/g)) {
    let c;
    try {
      c = objectAt(t, m.index);
    } catch {
      continue;
    }
    if (!TN_CITIES.has(c.city_name)) continue;
    for (const v of Object.values(c.localities || {})) {
      const lat = num(v.latitude), lon = num(v.longitude);
      if (v.locality_id && lat !== null && lon !== null) {
        found.push({ id: v.locality_id, name: v.locality_name || v.locality_id, city: c.city_name, lat, lon, dev: v.device_type });
      }
    }
  }
  const seen = new Set();
  const uniq = found.filter((l) => !seen.has(l.id) && seen.add(l.id));
  return [...uniq.filter((l) => l.city === "Chennai"), ...uniq.filter((l) => l.city !== "Chennai").slice(0, OTHER_CAP)];
}

const label = (l) => (l.city === "Chennai" || l.name.toLowerCase().includes(l.city.toLowerCase()) ? l.name : `${l.name}, ${l.city}`);
const callsLastDay = () => (wu.calls = wu.calls.filter((t) => t > Date.now() - 86400000)).length;

async function fetchLocality(id) {
  let err = "error";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      wu.calls.push(Date.now());
      return await getJson(WU_API + "?locality_id=" + encodeURIComponent(id), { "X-Zomato-API-Key": KEY });
    } catch (e) {
      err = e.message || e.name;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw new Error(err);
}

// One reading of every Chennai locality (and the other cities every third
// hour), written like scripts/weather_union.py writes latest.json/history.json.
async function readWeatherUnion() {
  if (wu.busy) return;
  wu.busy = true;
  wu.lastTry = Date.now();
  try {
    if (!wu.locs.length) wu.locs = await getJson(GH + "localities.json").catch(() => []);
    if (!wu.locs.length || Date.now() - (wu.discoveredAt || 0) > 86400000) {
      wu.discoveredAt = Date.now();
      try {
        const found = await discover();
        if (found.length) wu.locs = found;
      } catch (e) {
        log("locality list not read:", e.message);
      }
    }
    if (!wu.locs.length) throw new Error("no localities known");
    const withOther = Date.now() - wu.otherAt >= OTHER_EVERY_MS || !(wu.latest?.readings || []).some((r) => r.region === "tn");
    const at = istIso();
    const readings = [], errors = [];
    for (const l of wu.locs) {
      const region = l.city === "Chennai" ? "chennai" : "tn";
      if (region === "tn" && !withOther) continue;
      try {
        const j = await fetchLocality(l.id);
        const d = j.locality_weather_data || {};
        const r = {
          name: label(l), region, id: l.id, dev: j.device_type || l.dev, lat: l.lat, lon: l.lon,
          temp: num(d.temperature), humidity: num(d.humidity), wind: num(d.wind_speed), dir: num(d.wind_direction),
          rain: num(d.rain_intensity), rainTotal: num(d.rain_accumulation), at,
        };
        if (["temp", "humidity", "wind", "rain", "rainTotal"].every((k) => r[k] === null)) errors.push(`${label(l)}: no readings in the answer`);
        else readings.push(r);
      } catch (e) {
        errors.push(`${label(l)}: ${e.message}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!readings.some((r) => r.region === "chennai")) throw new Error("no Chennai readings: " + errors.slice(0, 3).join("; "));
    const fresh = [...readings];
    if (!withOther) {
      for (const r of wu.latest.readings) if (r.region === "tn") readings.push({ ...r, at: r.at || wu.latest.at });
    } else wu.otherAt = Date.now();
    wu.latest = { at, readings, errors };
    for (const r of fresh) {
      const rows = (wu.history.areas[r.name] ||= []);
      rows.push([at, r.temp, r.humidity, r.rain, r.rainTotal]);
      rows.splice(0, Math.max(0, rows.length - KEEP));
      if (r.rainTotal !== null) {
        const days = ((wu.history.days ||= {})[r.name] ||= {});
        days[at.slice(0, 10)] = Math.max(days[at.slice(0, 10)] ?? 0, r.rainTotal);
        for (const old of Object.keys(days).sort().slice(0, -62)) delete days[old];
      }
    }
    wu.readAt = Date.now();
    saveState();
    log(`Weather Union: ${readings.length} localities${errors.length ? ", " + errors.length + " errors" : ""}, ${callsLastDay()} calls in 24 h`);
  } catch (e) {
    log("Weather Union read failed:", e.message);
  } finally {
    wu.busy = false;
  }
}

// Spacing between readings: INTERVAL, or wider so the day's calls stay in budget
// (Chennai every time, the other cities about 8 times a day).
function wuSpacing() {
  const chennai = wu.locs.filter((l) => l.city === "Chennai").length || 28;
  const others = wu.locs.filter((l) => l.city !== "Chennai").length;
  const left = Math.max(1, DAILY_CALLS - others * 8);
  return Math.max(INTERVAL_MS, Math.ceil((86400000 * chennai) / left));
}

function startWeatherUnion() {
  if (!KEY) return log("WEATHER_UNION_KEY is not set: Weather Union comes from the data branch");
  loadState();
  const tick = () => {
    if (Date.now() - wu.lastTry >= wuSpacing() - 1000 && callsLastDay() < DAILY_CALLS - 30) readWeatherUnion();
  };
  // A reading right away unless a recent one survived a restart.
  if (Date.now() - wu.readAt > wuSpacing()) readWeatherUnion();
  setInterval(tick, 60000).unref();
}

// ---- Serving (cached copies) ---------------------------------------------

const ghCache = new Map(); // name -> { at, body (string) }

async function dataBranchCopy(name) {
  const hit = ghCache.get(name);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.body;
  try {
    const r = await fetch(GH + name + "?t=" + Math.floor(Date.now() / 300000), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const body = await r.text();
    ghCache.set(name, { at: Date.now(), body });
    return body;
  } catch (e) {
    if (hit) return hit.body;
    throw e;
  }
}

const OWN_OK_MS = 3 * 3600 * 1000; // an own reading older than this loses to the data branch if that is newer

async function weatherUnionFile(name) {
  const own = { "latest.json": wu.latest, "history.json": wu.history, "localities.json": wu.locs.length ? wu.locs : null }[name];
  const ownFresh = own && Date.now() - wu.readAt < OWN_OK_MS;
  if (ownFresh) return { body: JSON.stringify(own), from: "server" };
  try {
    return { body: await dataBranchCopy(name), from: "data branch" };
  } catch (e) {
    if (own) return { body: JSON.stringify(own), from: "server (old)" };
    throw e;
  }
}

// ---- TN-SMART --------------------------------------------------------------

const tns = new Map(); // file name -> { at, status, body (Buffer), gz (Buffer) }
const TNS_FILE = /^hourly_rainfall_(\d{4}-\d\d-\d\d)\.json$/;

async function refreshTnsmart(file) {
  const r = await fetch(TNS + file, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(45000) });
  const body = Buffer.from(await r.arrayBuffer());
  if (body.length > 20 * 1024 * 1024) throw new Error("too large");
  if (r.ok) JSON.parse(body.toString("utf8")); // a half-sent or HTML answer is not kept
  const entry = { at: Date.now(), status: r.ok ? 200 : r.status === 404 ? 404 : 502, body, gz: null };
  if (entry.status === 200) entry.gz = require("node:zlib").gzipSync(body);
  if (entry.status !== 502 || !tns.has(file)) tns.set(file, entry);
  for (const k of [...tns.keys()].sort().slice(0, -8)) tns.delete(k);
  return tns.get(file);
}

const tnsTtl = (file, entry) => {
  const day = TNS_FILE.exec(file)[1];
  const recent = day >= istDay(Date.now() - 86400000 * 1);
  return entry.status === 200 ? (recent ? Math.max(60000, INTERVAL_MS - 5 * 60000) : 6 * 3600000) : 5 * 60000;
};

async function tnsmartFile(file) {
  if (!TNS_FILE.test(file)) return null;
  const hit = tns.get(file);
  if (hit && Date.now() - hit.at < tnsTtl(file, hit)) return hit;
  try {
    return await refreshTnsmart(file);
  } catch (e) {
    if (hit) return hit; // the last good copy
    throw e;
  }
}

function startTnsmart() {
  const warm = () => {
    for (const d of [istDay(), istDay(Date.now() - 86400000)]) {
      refreshTnsmart(`hourly_rainfall_${d}.json`).catch((e) => log("TN-SMART", d, e.message));
    }
  };
  warm();
  setInterval(warm, INTERVAL_MS).unref();
}

// ---- Routes ---------------------------------------------------------------

// GET /data/weatherunion/<file>.json and /data/tnsmart/<file>.json.
// send(req, res, body, type, extra) is server.js's serveFile; `gz` bodies are sent pre-compressed.
async function handleData(req, res, pathname, send) {
  const bad = (code, text) => {
    res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(text);
  };
  let m = /^\/data\/weatherunion\/(latest|history|localities)\.json$/.exec(pathname);
  if (m) {
    try {
      const { body, from } = await weatherUnionFile(m[1] + ".json");
      return send(req, res, Buffer.from(body), "application/json; charset=utf-8", { "X-Data-From": from });
    } catch {
      return bad(502, "No data");
    }
  }
  m = /^\/data\/tnsmart\/([\w.-]+)$/.exec(pathname);
  if (m) {
    try {
      const e = await tnsmartFile(m[1]);
      if (!e) return bad(404, "Not found");
      if (e.status !== 200) return bad(e.status, e.status === 404 ? "No file for that day" : "TN-SMART didn't answer");
      return send(req, res, e.body, "application/json; charset=utf-8", { "X-Data-From": "server" });
    } catch {
      return bad(502, "TN-SMART didn't answer");
    }
  }
  return bad(404, "Not found");
}

function start() {
  startWeatherUnion();
  startTnsmart();
}

module.exports = { start, handleData };
