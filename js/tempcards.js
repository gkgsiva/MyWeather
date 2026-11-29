// Temperature cards (#tempcards): the day's hottest or coolest places, a panel
// for each district you pick, and a month-so-far card, as pictures to share
// (the same look as Rainfall cards). Temperatures are the hourly records of
// js/tempdata.js: Open-Meteo model values at 54 places, plus Weather Union's
// real station readings (marked "station").
import { loadAll, loadDaily, today, shiftDay, niceDay, hourLong, latest, stats, isNum, colourOf } from "./tempdata.js";
import { toTemp, tempUnit, toTempDelta, homeDistrict, matchDistrict } from "./prefs.js";
import { when } from "./offline.js";

const KEY = "myweather.tempcards.districts";
const KTCC = ["Chennai", "Kancheepuram", "Tiruvallur", "Chengalpattu"];
const COLOURS = ["#c0502f", "#b0692f", "#1a6a88", "#6a58a6", "#1a876a", "#b23a55", "#4f6e1e", "#2f4f9e"];
const MAX_PICK = 8;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const t1 = (v) => (isNum(v) ? toTemp(v).toFixed(1) : "–");
const deg = (v) => (isNum(v) ? `${t1(v)}${tempUnit()}` : "–");
const delta = (v) => (isNum(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(toTempDelta(v)).toFixed(1)}${tempUnit()}` : "–");

let all = [];
let info = null;
let picks = null;
let run = 0;

function say(text, error = false) {
  $("tc-status").textContent = text;
  $("tc-status").className = error ? "status error" : "status";
}

function readPicks(names) {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(p)) return p.filter((n) => names.includes(n)).slice(0, MAX_PICK);
  } catch {}
  return KTCC.filter((n) => names.includes(n));
}
function setPicks(list) {
  picks = list.slice(0, MAX_PICK);
  try {
    localStorage.setItem(KEY, JSON.stringify(picks));
  } catch {}
  paintPicker();
  draw();
}

const districts = () => [...new Set(all.map((e) => e.district))].sort();

function paintPicker() {
  const box = $("tc-pick");
  box.replaceChildren(
    ...districts().map((d) => {
      const label = document.createElement("label");
      label.className = "dr-chip";
      const cb = Object.assign(document.createElement("input"), { type: "checkbox", checked: picks.includes(d) });
      cb.addEventListener("change", () => {
        const next = cb.checked ? [...picks, d] : picks.filter((x) => x !== d);
        if (next.length > MAX_PICK) {
          cb.checked = false;
          return;
        }
        setPicks(next);
      });
      label.append(cb, document.createTextNode(d));
      return label;
    })
  );
  $("tc-pick-count").textContent = picks.length ? `${picks.length} picked` : "none picked";
}

// ---- Card pieces ----

const valueOf = (e, mode) => (mode === "max" ? stats(e)?.max : mode === "min" ? stats(e)?.min : latest(e)?.v) ?? null;
const whenLabel = { now: "RIGHT NOW", max: "TODAY'S HIGHEST", min: "TODAY'S LOWEST" };

function row(rank, e, v, lo, hi, top) {
  const w = hi > lo ? Math.max(6, ((v - lo) / (hi - lo)) * 100) : 100;
  return `<li class="${top ? "dr-top" : ""}">
      <span class="dr-rank">${rank}</span>
      <span class="dr-name">${esc(e.name)}${e.kind === "station" ? ` <small class="tc-st">station</small>` : ""}${e.district !== e.name ? `<small>${esc(e.district)}</small>` : ""}</span>
      <span class="dr-bar"><i style="width:${w}%;background:${colourOf(v)}"></i></span>
      <span class="dr-mm" style="color:${colourOf(v) === "#ffee58" ? "#8a6d00" : colourOf(v)}">${t1(v)}°</span>
    </li>`;
}

function rankCard(hot) {
  const mode = $("tc-when").value;
  const n = Number($("tc-n").value);
  const on = all.filter((e) => isNum(valueOf(e, mode))).sort((a, b) => (hot ? valueOf(b, mode) - valueOf(a, mode) : valueOf(a, mode) - valueOf(b, mode)));
  const top = on.slice(0, n);
  if (!top.length) return emptyCard("No readings yet today.");
  const vals = top.map((e) => valueOf(e, mode));
  const lo = Math.min(...vals) - 2;
  const hi = Math.max(...vals);
  const colour = hot ? "#c0502f" : "#1a6a88";
  const h = Math.max(...all.map((e) => latest(e)?.h ?? -1));
  $("tc-title").innerHTML = `<strong>${hot ? "HOTTEST" : "COOLEST"} PLACES</strong> <b>·</b> TAMIL NADU`;
  $("tc-sub").textContent = `${whenLabel[mode]} · ${niceDay(today(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).toUpperCase()}${mode === "now" && h >= 0 ? ` · ${hourLong(h).toUpperCase()}` : ""} · ${tempUnit()}`;
  const avg = on.reduce((a, e) => a + valueOf(e, mode), 0) / on.length;
  $("tc-panels").innerHTML = `<section class="dr-panel" style="--dr:${colour}">
      <h3 class="dr-head">${hot ? "HOTTEST" : "COOLEST"} ${top.length}</h3>
      <div class="dr-cols"><span>Rank</span><span>Place</span><span>Temperature</span></div>
      <ol class="dr-list">${top.map((e, i) => row(i + 1, e, valueOf(e, mode), lo, hi, i === 0)).join("")}</ol>
      <p class="dr-foot">${on.length} places reporting · Tamil Nadu average ${deg(avg)}</p>
    </section>`;
}

function emptyCard(text) {
  $("tc-panels").innerHTML = `<p class="dr-empty">${esc(text)}</p>`;
}

function districtCards() {
  const mode = $("tc-when").value;
  $("tc-title").innerHTML = `<strong>TEMPERATURE BY DISTRICT</strong>`;
  $("tc-sub").textContent = `${whenLabel[mode]} · ${niceDay(today(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).toUpperCase()} · ${tempUnit()}`;
  if (!picks.length) return emptyCard("Pick one or more districts above.");
  $("tc-panels").innerHTML = picks
    .map((name, i) => {
      const list = all.filter((e) => e.district === name && isNum(valueOf(e, mode))).sort((a, b) => valueOf(b, mode) - valueOf(a, mode));
      const vals = list.map((e) => valueOf(e, mode));
      const lo = Math.min(...vals) - 2;
      const hi = Math.max(...vals);
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      return `<section class="dr-panel" style="--dr:${COLOURS[i % COLOURS.length]}">
        <h3 class="dr-head">${esc(name.toUpperCase())}</h3>
        ${
          list.length
            ? `<div class="dr-cols"><span>Rank</span><span>Place</span><span>Temperature</span></div><ol class="dr-list">${list.map((e, k) => row(k + 1, e, valueOf(e, mode), lo, hi, k === 0)).join("")}</ol>`
            : `<p class="dr-empty">No readings for this district yet.</p>`
        }
        <p class="dr-foot">${list.length} place${list.length === 1 ? "" : "s"}${avg != null ? ` · average ${deg(avg)}` : ""}</p>
      </section>`;
    })
    .join("");
}

// ---- Month so far ----

async function dailyFor(e) {
  const stored = await loadDaily();
  const days = {};
  for (const [d, rows] of Object.entries(stored || {})) if (rows[e.id]) days[d] = rows[e.id];
  const have = Object.keys(days).length;
  const first = `${today().slice(0, 7)}-01`;
  const prevFirst = `${shiftDay(first, -1).slice(0, 7)}-01`;
  // The stored records may not reach back to last month yet: top up from Open-Meteo.
  if (!stored || !days[prevFirst] || have < 40) {
    try {
      const q = new URLSearchParams({
        latitude: e.lat, longitude: e.lon, daily: "temperature_2m_max,temperature_2m_min", timezone: "Asia/Kolkata", past_days: "62", forecast_days: "1",
      });
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
      if (res.ok) {
        const j = await res.json();
        (j.daily?.time || []).forEach((d, i) => {
          if (!days[d] && d <= today()) days[d] = [j.daily.temperature_2m_max[i], j.daily.temperature_2m_min[i]];
        });
        return { days, how: have ? "stored hourly records, topped up from Open-Meteo" : "Open-Meteo (the stored hourly records are still being collected)" };
      }
    } catch {
      // fall through
    }
  }
  return { days, how: "stored hourly records" };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

async function monthCard(my) {
  const name = $("tc-district").value;
  const e = all.find((x) => x.district === name && x.hq) || all.find((x) => x.district === name && x.kind === "model");
  $("tc-title").innerHTML = `<strong>${esc((name || "").toUpperCase())}</strong> <b>·</b> MONTH SO FAR`;
  if (!e) return emptyCard("Pick a district.");
  const { days, how } = await dailyFor(e);
  if (my !== run) return;
  const first = `${today().slice(0, 7)}-01`;
  const dayNo = Number(today().slice(8));
  const month = Object.keys(days).filter((d) => d >= first && d <= today()).sort();
  const prevFirst = `${shiftDay(first, -1).slice(0, 7)}-01`;
  // Last month's matching days (1st to the same date, or its whole length when shorter).
  const prev = Object.keys(days).filter((d) => d >= prevFirst && d < first && Number(d.slice(8)) <= dayNo).sort();
  $("tc-sub").textContent = `${niceDay(first, { month: "long", year: "numeric" }).toUpperCase()} · ${e.name.toUpperCase()} · ${tempUnit()}`;
  if (month.length < 2) {
    emptyCard("Collecting history: not enough days stored yet.");
    return;
  }
  const hi = month.map((d) => days[d][0]);
  const lo = month.map((d) => days[d][1]);
  const pHi = prev.map((d) => days[d][0]);
  const pLo = prev.map((d) => days[d][1]);
  const hottest = month[hi.indexOf(Math.max(...hi))];
  const coolest = month[lo.indexOf(Math.min(...lo))];
  const hot35 = hi.filter((v) => v >= 35).length;
  const dh = pHi.length ? mean(hi) - mean(pHi) : null;
  const dl = pLo.length ? mean(lo) - mean(pLo) : null;
  const strip = month
    .map((d, i) => {
      const w = Math.max(6, ((hi[i] - (Math.min(...lo) - 1)) / (Math.max(...hi) - Math.min(...lo) + 1)) * 100);
      return `<li><span class="dr-rank">${Number(d.slice(8))}</span><span class="dr-name">${niceDay(d, { weekday: "short" })}</span><span class="dr-bar"><i style="width:${w}%;background:${colourOf(hi[i])}"></i></span><span class="dr-mm">${t1(hi[i])}° <small>${t1(lo[i])}°</small></span></li>`;
    })
    .join("");
  $("tc-panels").innerHTML = `<div class="dr-boxes tc-boxes">
      <div class="dr-box dr-high"><span>Average high so far</span><strong>${deg(mean(hi))}</strong><p>${dh == null ? "" : `${delta(dh)} against ${niceDay(prevFirst, { month: "long" })}'s first ${prev.length} days`}</p></div>
      <div class="dr-box dr-high"><span>Average low so far</span><strong>${deg(mean(lo))}</strong><p>${dl == null ? "" : `${delta(dl)} against ${niceDay(prevFirst, { month: "long" })}'s first ${prev.length} days`}</p></div>
      <div class="dr-box"><span>Hottest day</span><strong>${deg(Math.max(...hi))}</strong><p>${niceDay(hottest)}</p></div>
      <div class="dr-box"><span>Coolest night</span><strong>${deg(Math.min(...lo))}</strong><p>${niceDay(coolest)}</p></div>
      <div class="dr-box tc-wide"><span>Days at 35° or hotter</span><strong>${hot35} of ${month.length}</strong></div>
    </div>
    <section class="dr-panel" style="--dr:#c0502f">
      <h3 class="dr-head">DAY BY DAY · HIGH AND LOW</h3>
      <ol class="dr-list tc-days">${strip}</ol>
      <p class="dr-foot">Model values for ${esc(e.name)} (${esc(how)}).</p>
    </section>`;
}

// ---- Screen ----

async function draw() {
  const my = ++run;
  const type = $("tc-type").value;
  $("tc-when-label").hidden = type === "month";
  $("tc-n-label").hidden = type === "districts" || type === "month";
  $("tc-d-label").hidden = type !== "month";
  $("tc-picker").hidden = type !== "districts";
  $("tc-card").hidden = !all.length;
  if (!all.length) return;
  if (type === "hot" || type === "cool") rankCard(type === "hot");
  else if (type === "districts") districtCards();
  else await monthCard(my);
  if (my !== run) return;
  const st = all.filter((e) => e.kind === "station" && latest(e)).length;
  $("tc-source").textContent = `SOURCE: Open-Meteo model values at 54 places, hourly${st ? " · Weather Union stations (real readings)" : ""} · India time`;
}

async function load(force = false) {
  say("Loading the temperatures…");
  try {
    const data = await loadAll(force);
    all = data.entities;
    info = data;
    const names = districts();
    if (!picks) picks = readPicks(names);
    paintPicker();
    const keep = $("tc-district").value;
    $("tc-district").replaceChildren(...names.map((d) => new Option(d, d)));
    $("tc-district").value = names.includes(keep) ? keep : matchDistrict(names.map((d) => ({ value: d, text: d })), homeDistrict()) || "Chennai";
    say(`${all.filter((e) => latest(e)).length} places${info.updated ? ` · updated ${when(info.updated)}` : ""}${info.note ? ` · ${info.note}` : ""}`, info.source === "saved");
    draw();
  } catch (e) {
    say(`Couldn't load the temperatures (${e.message}). Check the connection and try again.`, true);
  }
}

export function initTempCards() {
  for (const id of ["tc-type", "tc-when", "tc-n", "tc-district"]) $(id).addEventListener("change", draw);
  $("tc-refresh").addEventListener("click", () => load(true));
  $("tc-ktcc").addEventListener("click", () => setPicks(KTCC.filter((n) => districts().includes(n))));
  $("tc-home").addEventListener("click", () => {
    const h = matchDistrict(districts().map((d) => ({ value: d, text: d })), homeDistrict());
    if (h) setPicks([h]);
  });
  $("tc-clear").addEventListener("click", () => setPicks([]));
}

export function showTempCards() {
  load();
}
