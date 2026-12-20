// Small shared helpers: Lisbon-time handling, units, interpolation. All internal times are epoch seconds (UTC).
export const TZ = 'Europe/Lisbon';

const dtf = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});

/** Local (Lisbon) calendar parts of an epoch-seconds instant. */
export function lisbonParts(sec) {
  const p = Object.fromEntries(dtf.formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute, weekday: p.weekday };
}

/** Epoch seconds of 00:00 Lisbon time on `dateStr` (YYYY-MM-DD). Handles WET/WEST. */
export function lisbonMidnight(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) / 1000;
  for (const off of [0, -3600, 3600]) {
    const p = lisbonParts(guess + off);
    if (p.date === dateStr && p.hour === 0 && p.minute === 0) return guess + off;
  }
  return guess;
}

/** Epoch seconds of a local wall-clock time "HH:MM" on `dateStr`. */
export function lisbonAt(dateStr, hhmm) {
  const [h, mi] = hhmm.split(':').map(Number);
  return lisbonMidnight(dateStr) + h * 3600 + mi * 60;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export const fmtHM = (sec) => {
  const p = lisbonParts(sec);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

export function fmtDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(dt);
}

export const M_TO_FT = 3.28084;
export const KMH_TO_KT = 0.539957;
export const ft = (m) => Math.round(m * M_TO_FT);
export const kt = (kmh) => Math.round(kmh * KMH_TO_KT);
export const mft = (m, dp = 1) => (m == null ? '–' : `${m.toFixed(dp)} m (${ft(m)} ft)`);
export const kmhkt = (v) => (v == null ? '–' : `${Math.round(v)} km/h (${kt(v)} kt)`);

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg) => (deg == null ? '–' : COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]);

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
export const round = (x, dp = 1) => (isNum(x) ? Math.round(x * 10 ** dp) / 10 ** dp : null);

/** Linear ramp: 0 at `a`, 1 at `b` (clamped). */
export const ramp = (x, a, b) => clamp((x - a) / (b - a));

/** Piecewise-linear interpolation through [[x, y], ...] sorted by x; flat beyond the ends. */
export function interp(anchors, x) {
  if (x <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i];
    if (x <= x1) {
      const [x0, y0] = anchors[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/** True if compass direction `deg` lies in the sector from→to (clockwise, may wrap through north). */
export function inSector(deg, from, to) {
  const d = ((deg % 360) + 360) % 360;
  return from <= to ? d >= from && d < to : d >= from || d < to;
}

export function median(arr) {
  const a = arr.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

export function mean(arr) {
  const a = arr.filter(isNum);
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
}

export function stdev(arr) {
  const a = arr.filter(isNum);
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}

/** Circular mean of directions in degrees. */
export function circMean(arr) {
  const a = arr.filter(isNum);
  if (!a.length) return null;
  const s = a.reduce((acc, d) => acc + Math.sin((d * Math.PI) / 180), 0);
  const c = a.reduce((acc, d) => acc + Math.cos((d * Math.PI) / 180), 0);
  return ((Math.atan2(s, c) * 180) / Math.PI + 360) % 360;
}
