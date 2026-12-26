// Reading a predicted tide curve. No file access, so it also runs in the browser.

/** Level at an arbitrary instant by linear interpolation of the curve. */
export function tideAt(tide, t) {
  const x = (t - tide.t0) / tide.stepSec;
  const i = Math.floor(x);
  if (i < 0 || i >= tide.levels.length - 1) return null;
  return tide.levels[i] + (tide.levels[i + 1] - tide.levels[i]) * (x - i);
}

/** Tide state at `t`: position p between the neighbouring low (0) and high (1), and whether it is rising. */
export function tideState(tide, t) {
  const ex = tide.extremes;
  let prev = null;
  let next = null;
  for (const e of ex) {
    if (e.t <= t) prev = e;
    else { next = e; break; }
  }
  if (!prev || !next) return null;
  const level = tideAt(tide, t);
  if (level == null) return null;
  const lo = Math.min(prev.h, next.h);
  const hi = Math.max(prev.h, next.h);
  const p = hi > lo ? (level - lo) / (hi - lo) : 0.5;
  return { level, p: Math.min(1, Math.max(0, p)), rising: next.type === 'high', prev, next };
}
