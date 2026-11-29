// The web version as a home-screen app (only where js/webproxy.js says this is
// the web version; nothing happens in the Android app).
//  - Registers the service worker (sw.js) and asks it for updates now and then.
//  - Install hint: Android Chrome's own install prompt, and on an iPhone a note on
//    Share → Add to Home Screen (iOS has no prompt). Not shown once installed.
//  - "New version ready" notice: the new files wait until Reload is tapped.
//  - Offline strip when the phone is offline or a screen got saved data.
import { when } from "./offline.js";

const HINT_KEY = "myweather.installHint"; // time the hint was put off
const HINT_QUIET_MS = 30 * 86400e3;

export const standalone = () => {
  try {
    return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  } catch {
    return false;
  }
};
const ua = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IOS_SAFARI = IOS && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);

let deferred = null; // Chrome's install prompt, kept until Install is tapped

function store(fn) {
  try {
    return fn(localStorage);
  } catch {
    return null;
  }
}

function bar(id, html, actions) {
  document.getElementById(id)?.remove();
  const el = document.createElement("div");
  el.id = id;
  el.className = "update-bar";
  el.setAttribute("role", "status");
  const p = document.createElement("p");
  p.innerHTML = html;
  const act = document.createElement("div");
  act.className = "update-actions";
  for (const [label, fn, primary] of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = primary ? "button" : "secondary small";
    b.textContent = label;
    b.addEventListener("click", fn);
    act.append(b);
  }
  el.append(p, act);
  document.querySelector(".topbar").after(el);
  return el;
}

const SHARE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The words for the install help, for the hint and Info's button. */
export function installSteps() {
  if (standalone()) return "MyWeather is already on your home screen.";
  if (IOS_SAFARI) return "Tap Share (the square with an arrow, at the bottom of Safari), then Add to Home Screen, then Add.";
  if (IOS) return "Open this page in Safari, tap Share, then Add to Home Screen.";
  return "In Chrome tap the ⋮ menu, then Install app (or Add to Home screen).";
}

/** Info's button: Chrome's install prompt when it has one, otherwise the steps. */
export async function installNow() {
  if (deferred) {
    const ev = deferred;
    deferred = null;
    ev.prompt();
    const { outcome } = await ev.userChoice;
    document.getElementById("install-bar")?.remove();
    return outcome === "accepted" ? "Installing… look for MyWeather on your home screen." : "Not installed.";
  }
  return installSteps();
}

function putOff() {
  store((s) => s.setItem(HINT_KEY, String(Date.now())));
  document.getElementById("install-bar")?.remove();
}
function hintAllowed() {
  if (standalone()) return false;
  const t = Number(store((s) => s.getItem(HINT_KEY))) || 0;
  return Date.now() - t > HINT_QUIET_MS;
}

function installHint() {
  if (!hintAllowed()) return;
  if (deferred) {
    bar("install-bar", "<strong>Install MyWeather.</strong> It opens full screen like an app and works offline.", [
      ["Install", () => installNow(), true],
      ["Not now", putOff],
    ]);
  } else if (IOS) {
    bar(
      "install-bar",
      IOS_SAFARI
        ? `<strong>Add MyWeather to your home screen.</strong> Tap Share ${SHARE_ICON} at the bottom, then <b>Add to Home Screen</b>.`
        : "<strong>Add MyWeather to your home screen.</strong> Open this page in Safari, tap Share, then <b>Add to Home Screen</b>.",
      [["Not now", putOff]]
    );
  }
}

function updateNotice(reg) {
  bar("web-update-bar", "<strong>A new version of MyWeather is ready.</strong> <span>Reload to use it.</span>", [
    [
      "Reload",
      () => {
        reg.waiting?.postMessage("SKIP_WAITING");
        // The page reloads once the new worker takes over (see controllerchange below).
        setTimeout(() => location.reload(), 3000);
      },
      true,
    ],
    ["Later", () => document.getElementById("web-update-bar")?.remove()],
  ]);
}

function offlineStrip(at) {
  const text = at
    ? `You're offline or the source isn't answering. Showing data saved at ${when(at)}.`
    : "You're offline. Screens show what was saved last.";
  const el = document.getElementById("offline-bar");
  if (el) el.querySelector("p").textContent = text;
  else bar("offline-bar", "", []).querySelector("p").textContent = text;
}

const onLoad = (fn) => (document.readyState === "complete" ? fn() : window.addEventListener("load", fn));

function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  let reloading = false;
  const hadWorker = !!navigator.serviceWorker.controller; // false on the very first visit: nothing to swap
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading || !hadWorker) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "stale") offlineStrip(e.data.at);
  });
  onLoad(async () => {
    let reg;
    try {
      reg = await navigator.serviceWorker.register("sw.js");
    } catch {
      return;
    }
    const watch = () => {
      if (reg.waiting && navigator.serviceWorker.controller) updateNotice(reg);
    };
    watch();
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => w.state === "installed" && watch());
    });
    // A home-screen app can stay open for days: look for a new version when it comes back.
    const check = () => navigator.onLine && reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
    setInterval(check, 3600e3);
  });
}

export function initWebApp() {
  registerWorker();
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    installHint();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    document.getElementById("install-bar")?.remove();
  });
  window.addEventListener("offline", () => offlineStrip(0));
  window.addEventListener("online", () => document.getElementById("offline-bar")?.remove());
  if (!navigator.onLine) offlineStrip(0);
  // The iPhone has no install event: show the note a few seconds after the app is up.
  if (IOS) onLoad(() => setTimeout(installHint, 6000));
}
