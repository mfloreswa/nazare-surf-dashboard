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

export { tideAt, tideState } from './tide-state.mjs';
