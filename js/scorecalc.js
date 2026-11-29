// Scores for the Model rain scores screen (#modelscore), kept apart from the
// screen so they can be checked on their own.
//
// Input is scores.json from the Model score workflow (scripts/model_score.py):
//   { models: [id…], points: [name…], days: { "<rain day end>": { obs: [mm|null per point],
//     fc: { "1": { <model>: [mm|null per point] }, "2": …, "3": … } } } }
// Point 0 is Chennai; the others together are Tamil Nadu. Rain days run
// 8:30 AM to 8:30 AM IST and are named by the day they end on.
//
// A forecast's score at one point on one day is 100% less how far it was off,
// measured against the larger of forecast and rain plus 2.5 mm (so 5 mm
// forecast against 0 mm fell is a poor miss, but 52 mm against 48 mm is a good
// one; both dry is 100%). The model's score is the mean of those. The screen
// also shows the mean miss in mm and how often the model got "rain (2.5 mm or
// more) or not" right.

export const RAIN_MM = 2.5;
export const MIN_DAYS = 7; // a full ranking
export const EARLY_DAYS = 3; // an early look

export const pointScore = (f, o) => Math.round(100 * (1 - Math.abs(f - o) / (Math.max(f, o) + RAIN_MM)) * 10) / 10;

const ok = (v) => typeof v === "number" && Number.isFinite(v);

/** Point indexes of an area: "chennai" or "tn". */
export const areaPoints = (points, area) => (area === "chennai" ? [0] : points.map((_, i) => i).filter((i) => i > 0));

/** Rain days (sorted) that have gauge readings for the area. */
export function scoredDays(data, area) {
  const idx = areaPoints(data.points || [], area);
  return Object.keys(data.days || {})
    .filter((d) => idx.some((i) => ok(data.days[d].obs?.[i])))
    .sort();
}

/**
 * opts: { area: "chennai"|"tn", lead: "1"|"2"|"3"|"all", rainyOnly: boolean }.
 * Returns { days, rainyDays, from, to, models: [{ id, score, mae, called, n }] } with the models best first.
 */
export function summarise(data, opts) {
  const idx = areaPoints(data.points || [], opts.area);
  const dayKeys = scoredDays(data, opts.area);
  const leads = opts.lead === "all" ? ["1", "2", "3"] : [opts.lead];
  const rows = (data.models || []).map((id) => ({ id, sum: 0, abs: 0, hit: 0, n: 0 }));
  const rainy = new Set();
  for (const d of dayKeys) {
    const day = data.days[d];
    for (const i of idx) if (ok(day.obs[i]) && day.obs[i] >= RAIN_MM) rainy.add(d);
    for (const lead of leads) {
      const fc = day.fc?.[lead];
      if (!fc) continue;
      for (const r of rows) {
        const f = fc[r.id];
        if (!f) continue;
        for (const i of idx) {
          const o = day.obs[i];
          if (!ok(o) || !ok(f[i])) continue;
          if (opts.rainyOnly && o < RAIN_MM) continue;
          r.sum += pointScore(f[i], o);
          r.abs += Math.abs(f[i] - o);
          r.hit += f[i] >= RAIN_MM === o >= RAIN_MM ? 1 : 0;
          r.n++;
        }
      }
    }
  }
  const models = rows
    .filter((r) => r.n)
    .map((r) => ({ id: r.id, score: Math.round(r.sum / r.n), mae: r.abs / r.n, called: Math.round((100 * r.hit) / r.n), n: r.n }))
    .sort((a, b) => b.score - a.score || a.mae - b.mae);
  return { days: dayKeys.length, rainyDays: rainy.size, from: dayKeys[0] || "", to: dayKeys[dayKeys.length - 1] || "", models };
}
