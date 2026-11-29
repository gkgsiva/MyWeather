// Rain alerts on the web version (Settings → Rain alerts). The phone gets a
// notification from the server (push.js) when rain is on, or coming within
// about 90 minutes, at a place saved in My places. Works on an iPhone only
// when the app is added to the Home Screen (iOS 16.4 or newer).
//
// The server keeps this phone's push address and a copy of My places, and is
// sent both again whenever the app opens or the places change.
import { WEB_PROXY } from "./route.js";
import { savedPlaces } from "./placestore.js";

const KEY = "myweather.pushalerts";

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};
const write = (o) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {}
};

export const isOn = () => read().on === true;
export const quietAtNight = () => read().quiet !== false;
export function setQuiet(v) {
  write({ ...read(), quiet: !!v });
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;

/** "ok", or why this phone can't use rain alerts (text for the screen). */
export function support() {
  if (!WEB_PROXY) return "Rain alerts are in the web version of MyWeather only.";
  if (isIos() && !standalone()) return "On an iPhone, first tap Share → Add to Home Screen, then open MyWeather from the Home Screen.";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "This browser can't receive notifications.";
  return "ok";
}

async function serverKey() {
  const r = await fetch("/push/key", { cache: "no-store" });
  if (!r.ok) throw new Error("The server didn't answer.");
  const j = await r.json();
  if (!j.enabled) throw new Error("Rain alerts aren't set up on this server yet (VAPID keys).");
  return j.key;
}

const bytes = (b64u) => Uint8Array.from(atob(b64u.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function post(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`The server refused (${r.status}).`);
}

/** Sends the push address and the saved places to the server. */
async function upload(sub) {
  const places = savedPlaces().map(({ id, name, lat, lon }) => ({ id, name, lat, lon }));
  await post("/push/subscribe", { subscription: sub.toJSON(), places, quiet: quietAtNight() });
}

async function subscription(create) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(await serverKey()) });
  return sub;
}

/** Turns alerts on (must come from a tap: the phone asks for permission). Throws a plain-words Error. */
export async function enable() {
  const why = support();
  if (why !== "ok") throw new Error(why);
  if (!savedPlaces().length) throw new Error("Save a place in My places first; alerts are for those.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them for MyWeather in the phone's settings, then try again.");
  const sub = await subscription(true);
  await upload(sub);
  write({ ...read(), on: true });
}

export async function disable() {
  write({ ...read(), on: false });
  try {
    const sub = await subscription(false);
    if (sub) {
      await post("/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe();
    }
  } catch {}
}

/** Re-sends everything (new places, quiet hours); quietly does nothing when alerts are off. */
export async function sync() {
  if (!isOn() || support() !== "ok" || Notification.permission !== "granted") return;
  try {
    await upload(await subscription(true));
  } catch (e) {
    console.warn("rain alerts sync:", e.message || e);
  }
}

let timer = null;
/** Called once when the app starts. */
export function initPushAlerts() {
  if (!WEB_PROXY || !isOn()) return;
  sync();
  window.addEventListener("myweather:places", () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 3000);
  });
}
