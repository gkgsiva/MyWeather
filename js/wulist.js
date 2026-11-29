// Weather Union stations (#wulist): one plain list of every Weather Union
// station and rain gauge the app reads (name, kind, last reading), with a
// Chennai / Whole Tamil Nadu choice, a kind filter and a search box. The data
// is the same latest.json as Neighbourhood weather (js/weatherunion.js).
import { when } from "./offline.js";
import { toTemp, tempUnit } from "./prefs.js";
import { getScope, setScope, inScope, SCOPE_OPTIONS } from "./scope.js";
import { loadWuLatest, wuRaining, wuRainTxt } from "./weatherunion.js";

const $ = (id) => document.getElementById(id);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
let data = null;

// "3 h ago" style age of a reading (its own time, else the file's).
function ago(r) {
  const t = Date.parse(r.at || data.at);
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 2) return "just now";
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function render() {
  const q = $("wl-find").value.trim().toLowerCase();
  const type = $("wl-type").value;
  const list = (data?.readings || [])
    .filter((r) => inScope([r.lat, r.lon]))
    .filter((r) => (type === "all" ? true : type === "wet" ? wuRaining(r) : String(r.dev) === type))
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const stamp = data ? new Date(data.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  $("wl-sub").textContent = data ? `${list.length} ${list.length === 1 ? "locality" : "localities"} · read ${stamp}` : "";
  const ul = $("wl-rows");
  ul.replaceChildren();
  for (const r of list) {
    const li = document.createElement("li");
    li.className = `wu-row${wuRaining(r) ? " wu-wet" : ""}`;
    li.innerHTML = `<b class="wu-name"></b><span class="wu-t"></span><span class="wu-m"></span>`;
    li.querySelector(".wu-name").textContent = r.name;
    const gauge = r.dev === 2;
    const t = li.querySelector(".wu-t");
    if (isNum(r.temp)) t.textContent = `${toTemp(r.temp).toFixed(1)}${tempUnit()}`;
    else {
      // A rain gauge only measures rain; a weather station with nothing is offline.
      t.textContent = gauge ? "Rain gauge" : "Not reporting";
      t.classList.add("wu-none");
    }
    const parts = [gauge ? "Rain gauge" : "Weather station"];
    if (isNum(r.humidity)) parts.push(Math.round(r.humidity) + "%");
    parts.push(wuRainTxt(r), ago(r));
    li.querySelector(".wu-m").textContent = parts.filter(Boolean).join(" · ");
    ul.append(li);
  }
  if (data && !list.length) say("No locality matches.");
}

function say(text, error = false) {
  const s = $("wl-status");
  s.textContent = text;
  s.className = error ? "status error" : "status";
}

async function load() {
  say("Loading Weather Union readings…");
  try {
    data = await loadWuLatest();
    const old = Date.now() - Date.parse(data.at) > 3 * 3600000;
    say(`Updated ${when(Date.parse(data.at))}.${old ? " These readings are several hours old: Weather Union's data is refreshed by a scheduled job that can run late." : ""}`);
    render();
  } catch (e) {
    say(`Couldn't load Weather Union readings (${e.message}).`, true);
  }
}

export function initWuList() {
  const scope = $("wl-scope");
  scope.replaceChildren(...SCOPE_OPTIONS.map(([k, v]) => new Option(v, k)));
  scope.value = getScope();
  scope.addEventListener("change", () => {
    setScope(scope.value);
    render();
  });
  $("wl-type").addEventListener("change", render);
  $("wl-find").addEventListener("input", render);
}

export function showWuList() {
  $("wl-scope").value = getScope();
  load();
}
