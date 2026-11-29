// Model rain scores (#modelscore): which of the six Model charts models has
// forecast the rain best, scored against what the TN-SMART rain gauges
// recorded. The Model score workflow (scripts/model_score.py, daily) saves each
// day's forecasts and, after the rain day ends, the gauge totals; this screen
// reads that file from the `data` branch and scores it (js/scorecalc.js).
// Until 7 rain days have been scored it says it is still collecting.
import { when } from "./offline.js";
import { MODELS } from "./models.js";
import { summarise, scoredDays, MIN_DAYS, EARLY_DAYS } from "./scorecalc.js";

const DATA = "https://raw.githubusercontent.com/gkgsiva/MyWeather/data/modelscore/scores.json";
const SAVED_KEY = "myweather.modelscore.saved";
const PREF = "myweather.modelscore.";
const $ = (id) => document.getElementById(id);
const LEADS = { 1: "next rain day", 2: "2 days ahead", 3: "3 days ahead", all: "all three leads" };
let data = null;

const niceDay = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const pref = (k, d) => {
  try {
    return localStorage.getItem(PREF + k) || d;
  } catch {
    return d;
  }
};
const setPref = (k, v) => {
  try {
    localStorage.setItem(PREF + k, v);
  } catch {}
};

async function fetchData() {
  try {
    const r = await fetch(`${DATA}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
    if (r.status === 404) return { days: {}, models: [], points: [], none: true };
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(d));
    } catch {}
    return d;
  } catch (e) {
    try {
      const s = JSON.parse(localStorage.getItem(SAVED_KEY));
      if (s?.days) return { ...s, saved: true };
    } catch {}
    throw e;
  }
}

function say(text, error = false) {
  const s = $("ms-status");
  s.textContent = text;
  s.className = error ? "status error" : "status";
}

function render() {
  const card = $("ms-card");
  const wrap = $("ms-card-wrap");
  const wait = $("ms-wait");
  if (!data) {
    card.hidden = wrap.hidden = true;
    wait.hidden = true;
    return;
  }
  const area = $("ms-area").value;
  const lead = $("ms-lead").value;
  const rainyOnly = $("ms-days").value === "rainy";
  const days = scoredDays(data, area).length;
  const res = summarise(data, { area, lead, rainyOnly });
  const areaName = area === "chennai" ? "Chennai" : "Tamil Nadu";
  // Collecting: not enough rain days scored yet for a ranking.
  const w = Math.min(100, Math.round((100 * days) / MIN_DAYS));
  wait.hidden = days >= MIN_DAYS;
  $("ms-wait-text").textContent =
    days < EARLY_DAYS
      ? `Collecting data: ${days} of ${MIN_DAYS} rain days scored. The app saves every model's forecast each morning and checks it against the rain gauges once the rain day ends. A ranking appears after ${EARLY_DAYS} days (an early look) and is complete after ${MIN_DAYS}.`
      : `Early look: ${days} of ${MIN_DAYS} rain days scored so far. The order can still change.`;
  $("ms-wait-bar").style.width = `${w}%`;
  card.hidden = wrap.hidden = days < EARLY_DAYS || !res.models.length;
  if (card.hidden) return;
  const best = res.models[0];
  const name = (id) => MODELS.find((m) => m.id === id) || { name: id, long: id, colour: "#888" };
  $("ms-sub").textContent = `${areaName} · ${LEADS[lead]} · ${res.days} rain days, ${niceDay(res.from)} to ${niceDay(res.to)}${days < MIN_DAYS ? " · early" : ""}${rainyOnly ? " · days it rained" : ""}`;
  $("ms-best").innerHTML = `<span>Most reliable so far</span> <b></b>`;
  $("ms-best").querySelector("b").textContent = `${name(best.id).long} · ${best.score}%`;
  const ul = $("ms-rows");
  ul.replaceChildren();
  res.models.forEach((m, i) => {
    const info = name(m.id);
    const li = document.createElement("li");
    li.className = "ms-row";
    li.innerHTML = `<span class="ms-rank"></span><span class="ms-dot"></span><b class="ms-name"></b><span class="ms-score"></span><span class="ms-bar"><i></i></span><span class="ms-meta"></span>`;
    li.querySelector(".ms-rank").textContent = String(i + 1);
    li.querySelector(".ms-dot").style.background = info.colour;
    li.querySelector(".ms-name").textContent = info.long;
    li.querySelector(".ms-score").textContent = `${m.score}%`;
    li.querySelector(".ms-bar i").style.width = `${m.score}%`;
    li.querySelector(".ms-bar i").style.background = info.colour;
    li.querySelector(".ms-meta").textContent = `Off by ${m.mae < 10 ? m.mae.toFixed(1) : Math.round(m.mae)} mm on average · rain or dry right ${m.called}% of the time`;
    ul.append(li);
  });
}

async function load() {
  say("Loading the scores…");
  try {
    data = await fetchData();
    const stamp = data.updated ? ` Updated ${when(Date.parse(data.updated))}.` : "";
    if (data.none) say("The daily job hasn't published any scores yet.");
    else say(data.saved ? "Couldn't refresh; showing the saved scores." : stamp.trim() || "Loaded.", !!data.saved);
    render();
  } catch (e) {
    data = null;
    render();
    say(`Couldn't load the scores (${e.message}).`, true);
  }
}

export function initModelScore() {
  $("ms-area").value = pref("area", "chennai");
  $("ms-lead").value = pref("lead", "1");
  $("ms-days").value = pref("days", "all");
  for (const id of ["area", "lead", "days"]) {
    $("ms-" + id).addEventListener("change", () => {
      setPref(id, $("ms-" + id).value);
      render();
    });
  }
}

export function showModelScore() {
  load();
}
