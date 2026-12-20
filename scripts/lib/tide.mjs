// Astronomical tide for Nazaré from published harmonic constants (TICON-4), predicted offline.
import fs from 'node:fs';
import { useStation } from '@neaps/tide-predictor';

const stationData = JSON.parse(fs.readFileSync(new URL('./tide_station_nazare.json', import.meta.url), 'utf8'));
const station = useStation(stationData);

/** Tide curve and high/low extremes between two epoch-second instants. Heights in metres above `datum`. */
export function predictTide(t0, t1, { stepSec = 600, datum = 'LAT' } = {}) {
  const start = new Date(t0 * 1000);
  const end = new Date(t1 * 1000);
  const tl = station.getTimelinePrediction({ start, end, timeFidelity: stepSec, datum }).timeline;
  const ex = station.getExtremesPrediction({ start: new Date((t0 - 8 * 3600) * 1000), end: new Date((t1 + 8 * 3600) * 1000), datum }).extremes;
  return {
    datum,
    stepSec,
    t0: Math.round(tl[0].time.getTime() / 1000),
    levels: tl.map((p) => Math.round(p.level * 100) / 100),
    extremes: ex.map((e) => ({ t: Math.round(e.time.getTime() / 1000), h: Math.round(e.level * 100) / 100, type: e.high ? 'high' : 'low' })),
    station: { name: stationData.name, lat: stationData.latitude, lon: stationData.longitude, source: stationData.source?.name },
  };
}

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
