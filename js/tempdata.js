// Hourly temperature for Tamil Nadu, shared by "TN temperature" (#tntemp) and
// "Temperature cards" (#tempcards).
//
// Two kinds of place:
//  - Model places: 54 towns (every district headquarters plus hill stations
//    and others, js/tnplaces.json). Their hourly temperature and humidity are
//    Open-Meteo's model values, kept one file per day on the `data` branch by
//    the "TN temperature" workflow (scripts/tn_temperature.py). If the stored
//    file is missing or old, the phone asks Open-Meteo itself for today and
//    yesterday, so the screens always have something to show.
//  - Stations: Weather Union's automatic weather stations (real readings) in
//    Chennai and a few other cities, from the Weather Union workflow's
//    latest.json and history.json. Hourly values are the last reading in each hour.
//
// An entity is { id, name, district, lat, lon, hq, kind: "model" | "station",
// byDay: { "YYYY-MM-DD": { t: [24], rh: [24] } } } (hours 0-23, IST; null where
// there is no value, and for hours that haven't happened).
import { heatIndex } from "./heat.js";

const RAW = "https://raw.githubusercontent.com/gkgsiva/MyWeather/data/";
export const TEMP_DATA = `${RAW}temperature/`;
const WU = `${RAW}weatherunion/`;
const OPEN_METEO = "https://api.open-meteo.com/v1/forecast";
const SAVED_KEY = "myweather.tntemp.saved";
const STALE = 3 * 3600 * 1000;

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// ---- Time in India ----

const istNow = () => new Date(Date.now() + 5.5 * 3600 * 1000);
const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const today = () => dayKey(istNow());
export const nowHour = () => istNow().getUTCHours();
export function shiftDay(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return dayKey(d);
}
export const niceDay = (day, opts = { day: "numeric", month: "short" }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
export const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
export const hourLong = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

// ---- Colours: temperature bands, in °C ----

export const BANDS = [
  [15, "#2166ac", "< 15°"],
  [20, "#4aa3ff", "15–20°"],
  [24, "#26a69a", "20–24°"],
  [27, "#9ccc65", "24–27°"],
  [30, "#ffee58", "27–30°"],
  [33, "#ffca28", "30–33°"],
  [36, "#fb8c00", "33–36°"],
  [40, "#e53935", "36–40°"],
  [Infinity, "#8e1b1b", "40°+"],
];
export const colourOf = (v) => (isNum(v) ? BANDS.find(([max]) => v < max)[1] : "#9aa4af");
// Dark text on light pills.
export const LIGHT = new Set(["#4aa3ff", "#26a69a", "#9ccc65", "#ffee58", "#ffca28", "#fb8c00", "#9aa4af"]);

// ---- Reading an entity ----

export const series = (e, day) => e.byDay[day]?.t || [];
/** Hours of a day that have a temperature, as [hour, value]. */
export function readings(e, day) {
  return series(e, day).map((v, h) => [h, v]).filter(([, v]) => isNum(v));
}
/** The latest reading of a day: { v, h, rh } or null. */
export function latest(e, day = today()) {
  const r = readings(e, day);
  if (!r.length) return null;
  const [h, v] = r[r.length - 1];
  const rh = e.byDay[day]?.rh?.[h];
  return { v, h, rh: isNum(rh) ? rh : null };
}
/** Max, min and average of a day's readings so far. */
export function stats(e, day = today()) {
  const r = readings(e, day).map(([, v]) => v);
  if (!r.length) return null;
  const hi = r.indexOf(Math.max(...r));
  const lo = r.indexOf(Math.min(...r));
  const hours = readings(e, day).map(([h]) => h);
  return {
    max: Math.max(...r),
    min: Math.min(...r),
    avg: r.reduce((a, b) => a + b, 0) / r.length,
    maxHour: hours[hi],
    minHour: hours[lo],
    n: r.length,
  };
}
/** "Feels like" at the latest reading (heat index, °C), or null. */
export function feels(e, day = today()) {
  const l = latest(e, day);
  return l && isNum(l.rh) ? heatIndex(l.v, l.rh) : null;
}

// ---- Loading ----

async function getJson(url) {
  const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}t=${Math.floor(Date.now() / 600000)}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let placesPromise = null;
export function loadPlaces() {
  placesPromise ??= fetch(new URL("tnplaces.json", import.meta.url))
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .catch((e) => {
      placesPromise = null;
      throw e;
    });
  return placesPromise;
}

const blank = () => ({ t: Array(24).fill(null), rh: Array(24).fill(null) });

/** Open-Meteo straight from the phone: yesterday and today up to now. */
async function liveDays(places, past = 1) {
  const q = new URLSearchParams({
    latitude: places.map((p) => p.lat).join(","),
    longitude: places.map((p) => p.lon).join(","),
    hourly: "temperature_2m,relative_humidity_2m",
    past_days: String(past),
    forecast_days: "1",
    timezone: "Asia/Kolkata",
  });
  const res = await fetch(`${OPEN_METEO}?${q}`);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const j = await res.json();
  const list = Array.isArray(j) ? j : [j];
  const nowStamp = `${today()}T${pad(nowHour())}:59`;
  return places.map((p, i) => {
    const byDay = {};
    const h = list[i]?.hourly || {};
    (h.time || []).forEach((stamp, k) => {
      if (stamp > nowStamp) return; // a forecast hour
      const day = stamp.slice(0, 10);
      const hour = Number(stamp.slice(11, 13));
      const d = (byDay[day] ??= blank());
      const t = h.temperature_2m?.[k];
      const rh = h.relative_humidity_2m?.[k];
      d.t[hour] = isNum(t) ? Math.round(t * 10) / 10 : null;
      d.rh[hour] = isNum(rh) ? Math.round(rh * 10) / 10 : null;
    });
    return byDay;
  });
}

/** The stored day files (today and yesterday): { day: { t:{id:[24]}, rh:{id:[24]}, updated } } */
async function storedDays(days) {
  const got = await Promise.all(days.map((d) => getJson(`${TEMP_DATA}days/${d}.json`).catch(() => null)));
  const out = {};
  days.forEach((d, i) => got[i] && (out[d] = got[i]));
  return out;
}

/** Weather Union's weather stations with a temperature reading, as entities. */
async function wuStations() {
  const [latestJ, hist] = await Promise.all([getJson(`${WU}latest.json`), getJson(`${WU}history.json`).catch(() => null)]);
  if (!latestJ) return [];
  const t0 = today();
  const out = [];
  for (const r of latestJ.readings || []) {
    if (r.dev !== 1 || !isNum(r.temp)) continue;
    const d = blank();
    // The last reading in each hour of today, from the 48 kept.
    for (const row of hist?.areas?.[r.name] || []) {
      if (typeof row[0] !== "string" || !row[0].startsWith(t0) || !isNum(row[1])) continue;
      const h = Number(row[0].slice(11, 13));
      d.t[h] = Math.round(row[1] * 10) / 10;
      d.rh[h] = isNum(row[2]) ? Math.round(row[2]) : null;
    }
    const at = String(latestJ.at || "");
    if (at.startsWith(t0)) {
      const h = Number(at.slice(11, 13));
      d.t[h] = Math.round(r.temp * 10) / 10;
      d.rh[h] = isNum(r.humidity) ? Math.round(r.humidity) : null;
    }
    out.push({
      id: `wu:${r.id || r.name}`,
      name: r.name,
      district: r.region === "chennai" ? "Chennai" : r.city || "Chennai",
      lat: r.lat,
      lon: r.lon,
      hq: false,
      kind: "station",
      byDay: { [t0]: d },
    });
  }
  return out;
}

let cache = null; // { at, data }

/**
 * { entities, updated (ms), source: "stored" | "live" | "saved", note } for today and
 * yesterday. Stations are listed first.
 */
export async function loadAll(force = false) {
  if (!force && cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  const places = await loadPlaces();
  const days = [shiftDay(today(), -1), today()];
  let source = "stored";
  let updated = 0;
  let model = null; // [{ day: {t,rh} }] in places order
  let note = "";
  try {
    const stored = await storedDays(days);
    const t = stored[today()];
    updated = t ? Date.parse(t.updated) : 0;
    if (t && Date.now() - updated < STALE) {
      model = places.map((p) => Object.fromEntries(days.filter((d) => stored[d]?.t?.[p.id]).map((d) => [d, { t: stored[d].t[p.id], rh: stored[d].rh?.[p.id] || Array(24).fill(null) }])));
    }
  } catch {
    // fall through to live
  }
  if (!model) {
    try {
      model = await liveDays(places);
      source = "live";
      updated = Date.now();
      note = "Asked Open-Meteo directly: the stored hourly records aren't up to date.";
    } catch (e) {
      const saved = readSaved();
      if (!saved) throw e;
      cache = { at: Date.now(), data: saved };
      return saved;
    }
  }
  const entities = places.map((p, i) => ({ ...p, kind: "model", byDay: model[i] || {} }));
  let stations = [];
  try {
    stations = await wuStations();
  } catch {
    // stations are a bonus
  }
  const data = { entities: [...stations, ...entities], updated, source, note };
  cache = { at: Date.now(), data };
  save(data);
  return data;
}

function save(data) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ ...data, savedAt: Date.now() }));
  } catch {}
}
function readSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVED_KEY));
    if (s?.entities?.length) return { ...s, source: "saved", note: "No connection: showing the last readings kept on this phone." };
  } catch {}
  return null;
}

/** Daily [max, min, avg] per place for the stored days: { day: { id: [max,min,avg] } } or null. */
let dailyPromise = null;
export function loadDaily() {
  dailyPromise ??= getJson(`${TEMP_DATA}daily.json`)
    .then((d) => d?.days || null)
    .catch(() => null)
    .then((d) => {
      if (!d) dailyPromise = null;
      return d;
    });
  return dailyPromise;
}
export const forgetDaily = () => (dailyPromise = null);

/** One stored day of every place: { t:{id:[24]}, rh:{id:[24]} } or null. */
export async function loadStoredDay(day) {
  return getJson(`${TEMP_DATA}days/${day}.json`).catch(() => null);
}

// ---- Numbers for text ----

export const f1 = (v) => (isNum(v) ? (Math.round(v * 10) / 10).toFixed(1) : "–");
