// TN temperature (#tntemp): hourly temperature at 54 places across Tamil Nadu
// (every district headquarters plus hill stations and towns, Open-Meteo model
// values kept hourly on the `data` branch) with Weather Union's real station
// readings mixed in where they exist (purple). Four tabs share one set of
// filters (district, source, what to show, search, day): a map, a sortable
// table, charts and a two-place comparison. The data code is in js/tempdata.js.
import { loadLeaflet, isDark } from "./stationmap.js";
import { drawBars, drawLines } from "./chart.js";
import { toTemp, tempUnit, toTempDelta } from "./prefs.js";
import { routeParams } from "./route.js";
import { when } from "./offline.js";
import {
  loadAll, loadDaily, loadStoredDay, forgetDaily, today, shiftDay, niceDay, hourLabel, hourLong, nowHour,
  latest, stats, feels, series, BANDS, colourOf, LIGHT, isNum,
} from "./tempdata.js";

const AREA_KEY = "myweather.tntemp.area";
const TAB_KEY = "myweather.tntemp.tab";
const PAGE_ROWS = 100;

const $ = (id) => document.getElementById(id);
const status = $("tt-status");
const areaPick = $("tt-area");
const srcPick = $("tt-src");
const showPick = $("tt-show");
const search = $("tt-search");
const dateInput = $("tt-date");
const table = $("tt-table");

let L = null;
let map = null;
let layer = null;
let all = []; // every place and station
let info = null; // { updated, source, note }
let day = today();
let picked = null;
let fitted = "";
let tab = "map";
let sortKey = "now";
let sortDir = -1;
let tableRows = PAGE_ROWS;
let histDays = 30;
let histRun = 0;
let loadedAt = 0;
let run = 0;

function say(text, error = false) {
  status.textContent = text;
  status.className = error ? "status error" : "status";
}

// ---- Numbers ----

const num = (v, d = 1) => (isNum(v) ? toTemp(v).toFixed(d) : "–");
const deg = (v) => (isNum(v) ? `${num(v)}${tempUnit()}` : "–");
const delta = (v) => (isNum(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(toTempDelta(v)).toFixed(1)}${tempUnit()}` : "–");
const isToday = () => day === today();

/** What the "Show" box picks, for a place on the shown day. */
function valueOf(e, mode = showPick.value) {
  if (mode === "max") return stats(e, day)?.max ?? null;
  if (mode === "min") return stats(e, day)?.min ?? null;
  if (mode === "avg") return stats(e, day)?.avg ?? null;
  if (mode === "feels") return feels(e, day);
  return latest(e, day)?.v ?? null;
}
const lastHour = () => {
  let h = -1;
  for (const e of all) {
    const l = latest(e, day);
    if (l && l.h > h) h = l.h;
  }
  return h;
};

// ---- Filters ----

function fillAreas() {
  const districts = [...new Set(all.map((e) => e.district))].sort();
  const keep = areaPick.value;
  areaPick.replaceChildren(new Option("All Tamil Nadu", "all"), ...districts.map((d) => new Option(d, d)));
  areaPick.value = districts.includes(keep) ? keep : "all";
}
function inArea() {
  const q = search.value.trim().toLowerCase();
  const src = srcPick.value;
  return all.filter((e) => {
    if (areaPick.value !== "all" && e.district !== areaPick.value) return false;
    if (src === "station" && e.kind !== "station") return false;
    if (src === "model" && e.kind !== "model") return false;
    if (src === "hq" && !e.hq) return false;
    if (q && !e.name.toLowerCase().includes(q) && !e.district.toLowerCase().includes(q)) return false;
    return true;
  });
}
const areaName = () => (areaPick.value === "all" ? "Tamil Nadu" : areaPick.value);
const withValue = (list, mode) => list.filter((e) => isNum(valueOf(e, mode)));

// ---- Loading ----

async function ensureDay(d) {
  if (all.some((e) => e.byDay[d])) return true;
  const file = await loadStoredDay(d);
  if (!file) return false;
  for (const e of all) {
    if (e.kind === "model" && file.t?.[e.id]) e.byDay[d] = { t: file.t[e.id], rh: file.rh?.[e.id] || Array(24).fill(null) };
  }
  return true;
}

async function load(force = false) {
  if (!force && all.length && Date.now() - loadedAt < 10 * 60 * 1000) return redraw();
  const my = ++run;
  say("Loading the temperatures…");
  try {
    const data = await loadAll(force);
    if (my !== run) return;
    all = data.entities;
    info = data;
    loadedAt = Date.now();
    if (!isToday()) await ensureDay(day);
    fillAreas();
    const want = routeParams().get("place");
    if (want) {
      const e = all.find((x) => x.id === want);
      if (e) {
        picked = e;
        areaPick.value = e.district;
      }
    }
    redraw();
    const n = all.filter((e) => latest(e, day)).length;
    const st = all.filter((e) => e.kind === "station" && latest(e, day)).length;
    const ago = info.updated ? ` · updated ${when(info.updated)}` : "";
    say(
      `${niceDay(day, { weekday: "short", day: "numeric", month: "short" })} · ${n} places${st ? ` (${st} real stations)` : ""}${isToday() ? ` · up to ${hourLong(lastHour())}` : ""}${ago}` +
        (info.note ? ` · ${info.note}` : ""),
      info.source === "saved"
    );
    $("tt-source").innerHTML = `Records: <a target="_blank" rel="noopener noreferrer" href="https://github.com/gkgsiva/MyWeather/tree/data/temperature">temperature/ on the data branch</a> · weather data by <a target="_blank" rel="noopener noreferrer" href="https://open-meteo.com/">Open-Meteo.com</a>`;
  } catch (e) {
    if (my === run) say(`Couldn't load the temperatures (${e.message}). Check the connection and try again.`, true);
  }
}

// ---- Headline tiles ----

function tile(name, sub, big, cat) {
  const el = document.createElement("div");
  el.className = "sc-tile";
  if (cat) el.style.setProperty("--cat", cat);
  el.innerHTML = `<p class="sc-tile-name"></p><p class="sc-tile-sub"></p><p class="sc-big"><b></b></p>`;
  el.querySelector(".sc-tile-name").textContent = name;
  el.querySelector(".sc-tile-sub").textContent = sub;
  el.querySelector("b").textContent = big;
  return el;
}

function drawTiles(list) {
  const box = $("tt-tiles");
  const now = withValue(list, "now");
  if (!now.length) {
    box.replaceChildren(Object.assign(document.createElement("p"), { className: "sc-tile sc-pending", textContent: "No readings for this day yet." }));
    return;
  }
  const hot = now.reduce((a, e) => (valueOf(e, "now") > valueOf(a, "now") ? e : a));
  const cool = now.reduce((a, e) => (valueOf(e, "now") < valueOf(a, "now") ? e : a));
  const avg = now.reduce((a, e) => a + valueOf(e, "now"), 0) / now.length;
  const hi = withValue(list, "max").reduce((a, e) => (valueOf(e, "max") > valueOf(a, "max") ? e : a));
  const lo = withValue(list, "min").reduce((a, e) => (valueOf(e, "min") < valueOf(a, "min") ? e : a));
  const hh = (e) => hourLong(latest(e, day).h);
  // The same hour yesterday: how much warmer or cooler today is.
  const h = lastHour();
  const prev = shiftDay(day, -1);
  const yv = list.map((e) => e.byDay[prev]?.t?.[h]).filter(isNum);
  const tv = list.map((e) => (isNum(e.byDay[day]?.t?.[h]) && isNum(e.byDay[prev]?.t?.[h]) ? e.byDay[day].t[h] - e.byDay[prev].t[h] : null)).filter(isNum);
  const d = tv.length ? tv.reduce((a, b) => a + b, 0) / tv.length : null;
  box.replaceChildren(
    tile("Hottest now", `${hot.name}, ${hot.district} · ${hh(hot)}`, deg(valueOf(hot, "now")), colourOf(valueOf(hot, "now"))),
    tile("Coolest now", `${cool.name}, ${cool.district} · ${hh(cool)}`, deg(valueOf(cool, "now")), colourOf(valueOf(cool, "now"))),
    tile(`${areaName()} average`, `${now.length} places${yv.length && isNum(d) ? ` · ${delta(d)} on this hour ${isToday() ? "yesterday" : "the day before"}` : ""}`, deg(avg), colourOf(avg)),
    tile("Day's highest", `${hi.name} · ${hourLong(stats(hi, day).maxHour)}`, deg(valueOf(hi, "max")), colourOf(valueOf(hi, "max"))),
    tile("Day's lowest", `${lo.name} · ${hourLong(stats(lo, day).minHour)}`, deg(valueOf(lo, "min")), colourOf(valueOf(lo, "min")))
  );
}

// ---- Map ----

function ensureMap() {
  if (map) return;
  const box = $("tt-map");
  map = L.map(box, { preferCanvas: false }).setView([10.9, 78.4], 7);
  layer = L.layerGroup().addTo(map);
  const theme = () => box.classList.toggle("dark-tiles", isDark());
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    referrerPolicy: "origin",
    maxZoom: 18,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · temperature: Open-Meteo, Weather Union',
  }).addTo(map);
  theme();
  new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  map.on("zoomend", () => all.length && drawMap(inArea()));
}

function renderLegend() {
  const parts = BANDS.map(([, c, label]) => {
    const s = document.createElement("span");
    s.style.setProperty("--level", c);
    s.textContent = tempUnit() === "°F" ? label.replace(/\d+/g, (n) => Math.round(toTemp(Number(n)))) : label;
    return s;
  });
  const key = Object.assign(document.createElement("span"), { className: "wu-key", textContent: "Station reading" });
  $("tt-legend").replaceChildren(...parts, Object.assign(document.createElement("small"), { textContent: tempUnit() }), key);
}

function popup(e) {
  const div = document.createElement("div");
  div.className = "map-pop";
  const l = latest(e, day);
  const s = stats(e, day);
  const t = Object.assign(document.createElement("strong"), { textContent: e.name });
  const a = Object.assign(document.createElement("span"), {
    textContent: l ? `${deg(l.v)} at ${hourLong(l.h)}${isNum(l.rh) ? ` · humidity ${Math.round(l.rh)}%` : ""}` : "No reading",
  });
  const b = Object.assign(document.createElement("span"), { textContent: s ? `High ${deg(s.max)} · low ${deg(s.min)}` : "" });
  const d = Object.assign(document.createElement("small"), {
    textContent: `${e.district} · ${e.kind === "station" ? "Weather Union station (reading)" : "model value (Open-Meteo)"}`,
  });
  div.append(t, a, b, d);
  return div;
}

function drawMap(list) {
  if (!map) return;
  layer.clearLayers();
  const pins = list.length <= 70 || map.getZoom() >= 9;
  const sorted = [...list].sort((a, b) => (valueOf(a) ?? -99) - (valueOf(b) ?? -99)); // hottest on top
  for (const e of sorted) {
    const v = valueOf(e);
    const c = colourOf(v);
    let m;
    if (pins) {
      const icon = L.divIcon({
        className: "",
        html: `<span class="pin${e.kind === "station" ? " wu" : ""}${isNum(v) ? "" : " off"}" style="background:${c};color:${LIGHT.has(c) ? "#111" : "#fff"}">${num(v)}</span>`,
        iconSize: null,
      });
      m = L.marker([e.lat, e.lon], { icon, title: e.name });
    } else {
      m = L.circleMarker([e.lat, e.lon], { radius: 6, color: "rgba(0,0,0,.45)", weight: 1, fillColor: c, fillOpacity: isNum(v) ? 0.95 : 0.35 });
    }
    m.bindPopup(() => popup(e));
    m.on("click", () => pick(e));
    m.addTo(layer);
  }
  const fitKey = `${areaPick.value}|${srcPick.value}|${search.value}`;
  if (fitted !== fitKey && list.length && $("tt-map").offsetWidth) {
    map.fitBounds(L.latLngBounds(list.map((e) => [e.lat, e.lon])), { padding: [16, 16], maxZoom: 10 });
    fitted = fitKey;
  }
}

// ---- Charts ----

const axisRange = (values) => {
  const v = values.filter(isNum).map(toTemp);
  if (!v.length) return { min: 20, max: 40 };
  const min = Math.floor(Math.min(...v)) - 1;
  return { min, max: min + 2 * Math.ceil((Math.max(...v) + 1 - min) / 2) };
};
const hourTicks = () => Array.from({ length: 8 }, (_, k) => ({ at: k * 3, label: hourLabel(k * 3) }));

function pick(e) {
  picked = e;
  drawPlace();
  drawHistory();
}

function drawPlace() {
  const e = picked;
  const head = $("tt-place-name");
  const svg = $("tt-place-chart");
  const readout = $("tt-place-readout");
  if (!e) {
    head.textContent = "Tap a place on the map";
    svg.replaceChildren();
    readout.textContent = "Its temperature hour by hour shows here.";
    return;
  }
  const v = series(e, day);
  const s = stats(e, day);
  head.textContent = `${e.name} · ${e.district}${s ? ` · ${deg(s.min)} to ${deg(s.max)}` : ""}`;
  const r = axisRange(v);
  const rh = e.byDay[day]?.rh || [];
  const l = latest(e, day);
  drawLines(
    svg,
    readout,
    {
      count: 24,
      series: [{ values: v.map((x) => (isNum(x) ? toTemp(x) : null)) }],
      ticks: hourTicks(),
      points: Array.from({ length: 24 }, (_, h) => ({
        at: h,
        text: isNum(v[h]) ? `${hourLong(h)}: ${deg(v[h])}${isNum(rh[h]) ? ` · humidity ${Math.round(rh[h])}%` : ""}` : `${hourLong(h)}: ${isToday() && h > nowHour() ? "not yet" : "no reading"}`,
      })),
      marks: s ? [{ at: s.maxHour, value: toTemp(s.max), label: num(s.max) }, { at: s.minHour, value: toTemp(s.min), label: num(s.min), cls: "low" }] : [],
    },
    l ? "Tap the chart for any hour." : "No readings for this place on this day.",
    { unit: tempUnit(), min: r.min, max: r.max, now: isToday() && l ? l.h : undefined }
  );
}

async function drawHistory() {
  const e = picked;
  const head = $("tt-hist-head");
  const svg = $("tt-hist-chart");
  const readout = $("tt-hist-readout");
  const note = $("tt-hist-note");
  for (const b of document.querySelectorAll("#tt-hist-pick button")) b.setAttribute("aria-pressed", String(Number(b.dataset.days) === histDays));
  if (!e) {
    head.textContent = "Past days";
    svg.replaceChildren();
    readout.textContent = "";
    note.textContent = "Tap a place on the map first.";
    return;
  }
  head.textContent = `${e.name}: past days`;
  if (e.kind === "station") {
    svg.replaceChildren();
    readout.textContent = "";
    note.textContent = "Weather Union stations keep only the last day or two of readings here. Pick a model place (a town) for the past days.";
    return;
  }
  const my = ++histRun;
  note.textContent = "Loading…";
  const days = Array.from({ length: histDays }, (_, i) => shiftDay(day, i - histDays + 1));
  const stored = await loadDaily();
  if (my !== histRun) return;
  const rows = days.map((d) => stored?.[d]?.[e.id] || null);
  let hi = rows.map((r) => r?.[0] ?? null);
  let lo = rows.map((r) => r?.[1] ?? null);
  const have = rows.filter(Boolean).length;
  let how = `${have} of ${histDays} days from the stored hourly records`;
  // The stored records are still being collected: ask Open-Meteo for this one town.
  if (have < Math.min(histDays, 3)) {
    try {
      const q = new URLSearchParams({
        latitude: e.lat, longitude: e.lon, daily: "temperature_2m_max,temperature_2m_min", timezone: "Asia/Kolkata",
        past_days: String(Math.min(92, histDays + Math.max(0, Math.round((Date.parse(today()) - Date.parse(day)) / 864e5)))), forecast_days: "1",
      });
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      if (my !== histRun) return;
      const at = new Map((j.daily?.time || []).map((d, i) => [d, i]));
      hi = days.map((d) => j.daily?.temperature_2m_max?.[at.get(d)] ?? null);
      lo = days.map((d) => j.daily?.temperature_2m_min?.[at.get(d)] ?? null);
      how = "Collecting history: the stored records have only " + have + " day" + (have === 1 ? "" : "s") + " so far, so these come straight from Open-Meteo";
    } catch {
      how = `Collecting history: only ${have} day${have === 1 ? "" : "s"} stored so far`;
    }
  }
  const r = axisRange([...hi, ...lo]);
  const every = histDays > 10 ? 5 : 1;
  drawLines(
    svg,
    readout,
    {
      count: days.length,
      series: [
        { values: hi.map((x) => (isNum(x) ? toTemp(x) : null)), cls: "ir-max" },
        { values: lo.map((x) => (isNum(x) ? toTemp(x) : null)), cls: "ir-min" },
      ],
      ticks: days.map((d, i) => ((days.length - 1 - i) % every === 0 ? { at: i, label: niceDay(d, { day: "numeric" }) } : null)).filter(Boolean),
      points: days.map((d, i) => ({ at: i, text: `${niceDay(d)}: high ${deg(hi[i])} · low ${deg(lo[i])}` })),
    },
    "Tap the chart for any day. Red is the day's highest, blue the lowest.",
    { unit: tempUnit(), min: r.min, max: r.max }
  );
  const got = hi.filter(isNum);
  note.textContent =
    (got.length
      ? `Average high ${deg(got.reduce((a, b) => a + b, 0) / got.length)}, average low ${deg(lo.filter(isNum).reduce((a, b) => a + b, 0) / Math.max(1, lo.filter(isNum).length))} over ${got.length} days. `
      : "") + `${how}. Model values, not a thermometer.`;
}

function legendOf(id, items) {
  const box = $(id);
  box.replaceChildren(
    ...items.map(([label, css]) => {
      const s = document.createElement("span");
      s.style.setProperty("--level", css);
      s.textContent = label;
      return s;
    })
  );
}

// The highest, average and lowest temperature of the filtered places each hour.
function drawArea(list) {
  $("tt-area-head").textContent = `${areaName()}: temperature each hour`;
  legendOf("tt-area-legend", [["Highest", "#e53935"], ["Average", "var(--bar)"], ["Lowest", "#1e88e5"]]);
  const hi = [];
  const av = [];
  const lo = [];
  const who = [];
  for (let h = 0; h < 24; h++) {
    const v = list.map((e) => ({ e, v: e.byDay[day]?.t?.[h] })).filter((x) => isNum(x.v));
    if (!v.length) {
      hi.push(null), av.push(null), lo.push(null), who.push(null);
      continue;
    }
    const top = v.reduce((a, b) => (b.v > a.v ? b : a));
    const bot = v.reduce((a, b) => (b.v < a.v ? b : a));
    hi.push(top.v);
    lo.push(bot.v);
    av.push(v.reduce((a, b) => a + b.v, 0) / v.length);
    who.push([top.e.name, bot.e.name, v.length]);
  }
  const r = axisRange([...hi, ...lo]);
  const conv = (a) => a.map((x) => (isNum(x) ? toTemp(x) : null));
  drawLines(
    $("tt-area-chart"),
    $("tt-area-readout"),
    {
      count: 24,
      series: [{ values: conv(hi), cls: "ir-max" }, { values: conv(av) }, { values: conv(lo), cls: "ir-min" }],
      ticks: hourTicks(),
      points: Array.from({ length: 24 }, (_, h) => ({
        at: h,
        text: who[h]
          ? `${hourLong(h)}: average ${deg(av[h])} · highest ${deg(hi[h])} (${who[h][0]}) · lowest ${deg(lo[h])} (${who[h][1]}) · ${who[h][2]} places`
          : `${hourLong(h)}: no readings`,
      })),
    },
    "Tap the chart for an hour.",
    { unit: tempUnit(), min: r.min, max: r.max }
  );
}

// The average each hour, this day against the day before.
function drawVs(list) {
  const prev = shiftDay(day, -1);
  const avgOf = (d) =>
    Array.from({ length: 24 }, (_, h) => {
      const v = list.map((e) => e.byDay[d]?.t?.[h]).filter(isNum);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    });
  const a = avgOf(day);
  const b = avgOf(prev);
  $("tt-vs-head").textContent = `${areaName()}: ${isToday() ? "today" : niceDay(day)} and the day before`;
  legendOf("tt-vs-legend", [[isToday() ? "Today" : niceDay(day), "var(--accent)"], [niceDay(prev), "var(--muted)"]]);
  const r = axisRange([...a, ...b]);
  const conv = (x) => x.map((v) => (isNum(v) ? toTemp(v) : null));
  drawLines(
    $("tt-vs-chart"),
    $("tt-vs-readout"),
    {
      count: 24,
      series: [{ values: conv(b), cls: "last-year" }, { values: conv(a), cls: "this-year" }],
      ticks: hourTicks(),
      points: Array.from({ length: 24 }, (_, h) => ({
        at: h,
        text: `${hourLong(h)}: ${deg(a[h])} ${isNum(a[h]) && isNum(b[h]) ? `(${delta(a[h] - b[h])} on ${niceDay(prev)}'s ${deg(b[h])})` : ""}`,
      })),
    },
    "Tap the chart for an hour.",
    { unit: tempUnit(), min: r.min, max: r.max, now: isToday() ? lastHour() : undefined }
  );
  const h = lastHour();
  const note = $("tt-vs-note");
  note.textContent =
    isNum(a[h]) && isNum(b[h])
      ? `At ${hourLong(h)} the average is ${deg(a[h])}, ${delta(a[h] - b[h])} ${a[h] >= b[h] ? "warmer" : "cooler"} than the same hour on ${niceDay(prev)}.`
      : `Nothing stored yet for ${niceDay(prev)}.`;
}

function drawBands(list) {
  const vals = withValue(list).map((e) => valueOf(e));
  const counts = BANDS.map(() => 0);
  for (const v of vals) counts[BANDS.findIndex(([max]) => v < max)]++;
  const svg = $("tt-band-chart");
  const ticks = ["<15", "15", "20", "24", "27", "30", "33", "36", "40+"];
  drawBars(
    svg,
    $("tt-band-readout"),
    BANDS.map(([, , label], i) => ({
      tick: tempUnit() === "°F" ? String(Math.round(toTemp([14, 15, 20, 24, 27, 30, 33, 36, 40][i]))) : ticks[i],
      value: counts[i],
      text: `${label.replace(/\d+/g, (n) => (tempUnit() === "°F" ? Math.round(toTemp(Number(n))) : n))}: ${counts[i]} places`,
    })),
    `Tap a bar for the count. ${vals.length} places · ${$("tt-show").selectedOptions[0].textContent.toLowerCase()}.`,
    { unit: "places", peak: (v) => String(v) }
  );
  [...svg.querySelectorAll(".bar")].forEach((g, i) => {
    const f = g.querySelector(".fill");
    if (f) f.style.fill = BANDS[i][1];
  });
}

function rankList(ol, items, lo, hi) {
  ol.replaceChildren(
    ...items.map(({ name, sub, value, onClick }) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rank-row";
      btn.innerHTML = `<span class="rank-name"></span><span class="rank-val"></span><span class="rank-bar"><i></i></span>`;
      btn.querySelector(".rank-name").textContent = sub ? `${name} · ${sub}` : name;
      btn.querySelector(".rank-val").textContent = deg(value);
      const bar = btn.querySelector("i");
      bar.style.width = `${hi > lo ? Math.max(4, ((value - lo) / (hi - lo)) * 100) : 100}%`;
      bar.style.background = colourOf(value);
      btn.addEventListener("click", onClick);
      li.append(btn);
      return li;
    })
  );
}

function focus(e) {
  setTab("map");
  pick(e);
  if (!map) return;
  map.setView([e.lat, e.lon], Math.max(map.getZoom(), 9));
  map.invalidateSize();
  $("tt-map").scrollIntoView({ behavior: "smooth", block: "center" });
}

function drawRanks(list) {
  const what = $("tt-show").selectedOptions[0].textContent.toLowerCase();
  const on = withValue(list).sort((a, b) => valueOf(b) - valueOf(a));
  const lo = on.length ? valueOf(on[on.length - 1]) - 2 : 0;
  const hi = on.length ? valueOf(on[0]) : 0;
  const items = (arr) =>
    arr.map((e) => ({
      name: e.name,
      sub: `${areaPick.value === "all" && e.district !== e.name ? `${e.district} · ` : ""}${e.kind === "station" ? "station" : "model"}`,
      value: valueOf(e),
      onClick: () => focus(e),
    }));
  $("tt-hot-head").textContent = `Hottest in ${areaName()} (${what})`;
  $("tt-cool-head").textContent = `Coolest in ${areaName()} (${what})`;
  rankList($("tt-hot"), items(on.slice(0, 10)), lo, hi);
  rankList($("tt-cool"), items([...on].reverse().slice(0, 10)), lo, hi);
  // Districts: the average of everything in each, whatever district is picked.
  const keep = areaPick.value;
  areaPick.value = "all";
  const every = inArea();
  areaPick.value = keep;
  $("tt-districts").hidden = keep !== "all";
  const by = new Map();
  for (const e of every) {
    const v = valueOf(e);
    if (!isNum(v)) continue;
    const d = by.get(e.district) || { sum: 0, n: 0 };
    d.sum += v;
    d.n++;
    by.set(e.district, d);
  }
  const ds = [...by].map(([name, d]) => ({ name, avg: d.sum / d.n, n: d.n })).sort((a, b) => b.avg - a.avg);
  rankList(
    $("tt-district-list"),
    ds.map((d) => ({
      name: d.name,
      sub: `${d.n} place${d.n > 1 ? "s" : ""}`,
      value: d.avg,
      onClick: () => {
        areaPick.value = d.name;
        areaPick.dispatchEvent(new Event("change"));
        status.scrollIntoView({ behavior: "smooth", block: "start" });
      },
    })),
    ds.length ? ds[ds.length - 1].avg - 2 : 0,
    ds[0]?.avg || 0
  );
}

// ---- Table ----

function sortValue(e, k) {
  if (k === "name") return e.name;
  if (k === "district") return e.district;
  if (k === "now") return latest(e, day)?.v;
  if (k === "max") return stats(e, day)?.max;
  if (k === "min") return stats(e, day)?.min;
  return feels(e, day);
}

function drawTable(list) {
  const sorted = [...list].sort((a, b) => {
    const x = sortValue(a, sortKey);
    const y = sortValue(b, sortKey);
    if (typeof x === "string" || typeof y === "string") return sortDir * String(x ?? "").localeCompare(String(y ?? ""));
    if (x == null || y == null) return (x == null) - (y == null);
    return sortDir * (x - y);
  });
  for (const th of table.querySelectorAll("th[data-sort]")) {
    if (th.dataset.sort === sortKey) th.setAttribute("aria-sort", sortDir < 0 ? "descending" : "ascending");
    else th.removeAttribute("aria-sort");
  }
  table.tBodies[0].replaceChildren(
    ...sorted.slice(0, tableRows).map((e) => {
      const tr = document.createElement("tr");
      const now = latest(e, day)?.v;
      const s = stats(e, day);
      const cells = [e.name, e.district, deg(now), deg(s?.max), deg(s?.min), deg(feels(e, day))];
      cells.forEach((text, i) => {
        const td = document.createElement(i ? "td" : "th");
        if (!i) {
          td.scope = "row";
          if (e.kind === "station") {
            const m = document.createElement("span");
            m.className = "tt-station";
            m.title = "Weather Union station: a real reading";
            m.textContent = "●";
            td.append(m, " ");
          }
        }
        if (i === 2) {
          const dot = document.createElement("span");
          dot.className = "dot";
          dot.style.setProperty("--level", colourOf(now));
          td.append(dot);
        }
        td.append(text);
        tr.append(td);
      });
      tr.addEventListener("click", () => focus(e));
      return tr;
    })
  );
  $("tt-count").textContent = `${list.length} places${list.length > tableRows ? `, showing ${tableRows}` : ""} · ${niceDay(day)}${isToday() ? ` · latest hour ${hourLong(lastHour())}` : ""}`;
  $("tt-more").hidden = list.length <= tableRows;
}

// ---- Compare ----

const cmp = { a: null, b: null };
const labelOf = (e) => `${e.name} · ${e.district}`;
const byLabel = (text) => {
  const t = text.trim().toLowerCase();
  return all.find((e) => labelOf(e).toLowerCase() === t) || all.find((e) => e.name.toLowerCase() === t) || null;
};

function drawCompare() {
  $("tt-list").replaceChildren(...all.map((e) => Object.assign(document.createElement("option"), { value: labelOf(e) })));
  const svg = $("tt-cmp-chart");
  const readout = $("tt-cmp-readout");
  const table2 = $("tt-cmp-stats");
  const legend = $("tt-cmp-legend");
  const note = $("tt-cmp-note");
  const { a, b } = cmp;
  if (!a || !b) {
    $("tt-cmp-head").textContent = "Two places";
    svg.replaceChildren();
    readout.textContent = "";
    table2.replaceChildren();
    legend.hidden = true;
    note.textContent = "Pick two places above, or tap one on the map and use it as A or B.";
    return;
  }
  $("tt-cmp-head").textContent = `${a.name} and ${b.name}: ${niceDay(day)}`;
  legendOf("tt-cmp-legend", [[a.name, "var(--s1)"], [b.name, "var(--s2)"]]);
  legend.hidden = false;
  const va = series(a, day);
  const vb = series(b, day);
  const r = axisRange([...va, ...vb]);
  const conv = (x) => x.map((v) => (isNum(v) ? toTemp(v) : null));
  drawLines(
    svg,
    readout,
    {
      count: 24,
      series: [{ values: conv(va), cls: "s1" }, { values: conv(vb), cls: "s2" }],
      ticks: hourTicks(),
      points: Array.from({ length: 24 }, (_, h) => ({
        at: h,
        text: `${hourLong(h)}: ${a.name} ${deg(va[h])} · ${b.name} ${deg(vb[h])}${isNum(va[h]) && isNum(vb[h]) ? ` (${delta(va[h] - vb[h])})` : ""}`,
      })),
    },
    "Tap the chart for an hour.",
    { unit: tempUnit(), min: r.min, max: r.max, now: isToday() ? lastHour() : undefined }
  );
  const sa = stats(a, day);
  const sb = stats(b, day);
  const row = (label, x, y, fmtF = deg) =>
    `<tr><th scope="row">${label}</th><td>${fmtF(x)}</td><td>${fmtF(y)}</td><td>${isNum(x) && isNum(y) ? delta(x - y) : "–"}</td></tr>`;
  table2.innerHTML =
    `<thead><tr><th></th><th></th><th></th><th>A − B</th></tr></thead><tbody>` +
    row("Now", latest(a, day)?.v, latest(b, day)?.v) +
    row("Highest", sa?.max, sb?.max) +
    row("Lowest", sa?.min, sb?.min) +
    row("Average", sa?.avg, sb?.avg) +
    row("Feels like", feels(a, day), feels(b, day)) +
    `</tbody>`;
  const [h1, h2] = table2.querySelectorAll("thead th:nth-child(2), thead th:nth-child(3)");
  h1.textContent = a.name;
  h2.textContent = b.name;
  note.textContent = [a, b].map((e) => `${e.name}: ${e.kind === "station" ? "a real station reading" : "a model value"}`).join(" · ");
}

function setCompare(which, e) {
  cmp[which] = e;
  $(`tt-${which}`).value = e ? labelOf(e) : "";
  drawCompare();
}

// ---- Tabs and drawing ----

function setTab(name) {
  tab = name;
  for (const b of document.querySelectorAll("#view-tntemp [role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
  for (const t of ["map", "table", "charts", "compare"]) $(`tt-tab-${t}`).hidden = t !== name;
  try {
    localStorage.setItem(TAB_KEY, name);
  } catch {}
  if (name === "compare") drawCompare();
  if (name === "map" && map)
    setTimeout(() => {
      map.invalidateSize();
      if (all.length) drawMap(inArea());
    }, 0);
}

function redraw() {
  const list = inArea();
  renderLegend();
  drawTiles(list);
  drawMap(list);
  if (!picked || !list.includes(picked)) picked = withValue(list).sort((a, b) => valueOf(b) - valueOf(a))[0] || null;
  drawPlace();
  drawHistory();
  drawTable(list);
  drawArea(list);
  drawVs(list);
  drawBands(list);
  drawRanks(list);
  if (tab === "compare") drawCompare();
}

async function setDay(d) {
  day = d || today();
  dateInput.value = day;
  picked = null;
  if (all.length) {
    if (!isToday() && !(await ensureDay(day))) {
      say(`No stored records for ${niceDay(day)} yet. The hourly records started recently, so earlier days are still being collected.`, true);
    }
    if (!all.some((e) => e.byDay[shiftDay(day, -1)])) await ensureDay(shiftDay(day, -1));
    redraw();
    if (isToday() || all.some((e) => latest(e, day))) say(`${niceDay(day, { weekday: "short", day: "numeric", month: "short" })} · ${all.filter((e) => latest(e, day)).length} places`);
  } else load();
}

// ---- Screen ----

export function initTnTemp() {
  try {
    const a = localStorage.getItem(AREA_KEY);
    areaPick.replaceChildren(new Option(a && a !== "all" ? a : "All Tamil Nadu", a || "all"));
  } catch {
    areaPick.replaceChildren(new Option("All Tamil Nadu", "all"));
  }
  dateInput.max = today();
  const again = () => {
    picked = null;
    tableRows = PAGE_ROWS;
    if (all.length) redraw();
  };
  areaPick.addEventListener("change", () => {
    try {
      localStorage.setItem(AREA_KEY, areaPick.value);
    } catch {}
    fitted = "";
    again();
  });
  srcPick.addEventListener("change", again);
  showPick.addEventListener("change", () => all.length && redraw());
  let typing = 0;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(again, 250);
  });
  for (const th of table.querySelectorAll("th[data-sort]"))
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      sortDir = k === sortKey ? -sortDir : k === "name" || k === "district" ? 1 : -1;
      sortKey = k;
      drawTable(inArea());
    });
  $("tt-more").addEventListener("click", () => {
    tableRows += PAGE_ROWS;
    drawTable(inArea());
  });
  for (const b of document.querySelectorAll("#view-tntemp [role=tab]")) b.addEventListener("click", () => setTab(b.dataset.tab));
  try {
    const t = localStorage.getItem(TAB_KEY);
    if (["map", "table", "charts", "compare"].includes(t)) setTab(t);
  } catch {}
  dateInput.addEventListener("change", () => setDay(dateInput.value));
  $("tt-today").addEventListener("click", () => setDay(today()));
  $("tt-refresh").addEventListener("click", () => {
    forgetDaily();
    load(true);
  });
  for (const b of document.querySelectorAll("#tt-hist-pick button"))
    b.addEventListener("click", () => {
      histDays = Number(b.dataset.days);
      drawHistory();
    });
  for (const w of ["a", "b"]) {
    $(`tt-${w}`).addEventListener("change", () => setCompare(w, byLabel($(`tt-${w}`).value)));
    $(`tt-use-${w}`).addEventListener("click", () => picked && setCompare(w, picked));
  }
  $("tt-swap").addEventListener("click", () => {
    const { a, b } = cmp;
    cmp.a = b;
    cmp.b = a;
    $("tt-a").value = cmp.a ? labelOf(cmp.a) : "";
    $("tt-b").value = cmp.b ? labelOf(cmp.b) : "";
    drawCompare();
  });
}

export async function showTnTemp() {
  if (!isToday() && !dateInput.value) day = today();
  dateInput.value = day;
  dateInput.max = today();
  try {
    L = await loadLeaflet();
    ensureMap();
    setTimeout(() => {
      map.invalidateSize();
      fitted = "";
      if (all.length) drawMap(inArea());
    }, 0);
  } catch (e) {
    say(`Couldn't open the map (${e.message}).`, true);
  }
  load();
}
