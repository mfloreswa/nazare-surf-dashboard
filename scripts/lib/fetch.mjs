// Network layer. Every fetcher returns { ok, ...data, error } and never throws: a dead source degrades the
// dashboard instead of breaking the run. Runs on GitHub Actions (Node 20+, global fetch).
import { isNum } from './util.mjs';

const UA = 'nazare-surf-dashboard/1.0 (GitHub Actions; personal trip tool)';
const inBrowser = typeof window !== 'undefined';   // browsers send their own; a custom one forces a preflight
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

export async function getText(url, { timeoutMs = 30000, retries = 3, headers = {}, method = 'GET', body } = {}) {
  let last = { ok: false, status: 0, error: 'not attempted' };
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep([2000, 6000, 15000][attempt - 1] ?? 15000);
    try {
      const res = await fetch(url, { method, body, headers: { ...(inBrowser ? {} : { 'User-Agent': UA }), Accept: 'application/json,text/plain,*/*', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      last = { ok: res.ok, status: res.status, text, error: res.ok ? null : `HTTP ${res.status}: ${text.slice(0, 200)}` };
      if (res.ok) return last;
      if (res.status !== 429 && res.status < 500) return last; // client errors are not worth retrying
    } catch (e) {
      last = { ok: false, status: 0, error: `${e.name}: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}` };
    }
  }
  return last;
}

export async function getJson(url, opts) {
  const r = await getText(url, opts);
  if (!r.ok) return r;
  try {
    return { ...r, json: JSON.parse(r.text) };
  } catch (e) {
    return { ok: false, status: r.status, error: `invalid JSON: ${r.text.slice(0, 120)}` };
  }
}

const qs = (o) => Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const countNums = (a) => (Array.isArray(a) ? a.reduce((n, v) => n + (isNum(v) ? 1 : 0), 0) : 0);

// ---------------------------------------------------------------- wave models (Open-Meteo Marine)
async function fetchOneModel(cfg, model, point, log) {
  const m = cfg.sources.marine;
  const base = { latitude: point.lat, longitude: point.lon, models: model.id, timeformat: 'unixtime', timezone: 'GMT', forecast_days: m.forecast_days, past_days: m.past_days };
  for (const vars of [m.variables, m.fallback_variables]) {
    const url = `${m.url}?${qs({ ...base, hourly: vars.join(',') })}`;
    const r = await getJson(url);
    if (!r.ok) {
      log(`marine ${model.id} @${point.lat},${point.lon}: ${r.error}`);
      if (r.status === 400) continue; // unknown variable for this build of the API: retry with the minimal set
      return { ok: false, error: r.error };
    }
    const h = r.json.hourly ?? {};
    const n = countNums(h[model.hs]);
    if (n < 24) {
      log(`marine ${model.id} @${point.lat},${point.lon}: only ${n} non-null ${model.hs} values`);
      return { ok: false, error: `no data at this point (${n} values)` };
    }
    const series = {};
    for (const [k, v] of Object.entries(h)) if (k !== 'time' && countNums(v) > 0) series[k] = v;
    return { ok: true, gridLat: r.json.latitude, gridLon: r.json.longitude, time: h.time, series, units: r.json.hourly_units ?? {} };
  }
  return { ok: false, error: 'request rejected (HTTP 400) even with the minimal variable set' };
}

async function fetchModelMeta(cfg, id) {
  const tpl = cfg.sources.marine.meta_url;
  if (!tpl) return null;
  const r = await getJson(tpl.replace('{model}', id), { retries: 0, timeoutMs: 10000 });
  if (!r.ok) return null;
  return { runInit: r.json.last_run_initialisation_time ?? null, runAvailable: r.json.last_run_availability_time ?? null };
}

export async function fetchMarine(cfg, log = console.log) {
  const m = cfg.sources.marine;
  const out = { fetchedAt: nowSec(), models: [], tried: [] };
  for (const model of m.models) {
    if (out.models.length >= m.max_models) break;
    let got = null;
    let lastErr = null;
    for (const point of cfg.location.wave_points) {
      const r = await fetchOneModel(cfg, model, point, log);
      if (r.ok) { got = { ...r, point }; break; }
      lastErr = r.error;
    }
    if (!got) { out.tried.push({ id: model.id, label: model.label, ok: false, error: lastErr }); continue; }
    const meta = await fetchModelMeta(cfg, model.id);
    const vars = Object.keys(got.series);
    log(`marine ${model.id}: ok, grid ${got.gridLat},${got.gridLon}, ${got.time.length} h, vars: ${vars.join(' ')}${meta?.runInit ? `, run ${new Date(meta.runInit * 1000).toISOString()}` : ''}`);
    out.tried.push({ id: model.id, label: model.label, ok: true });
    out.models.push({ id: model.id, label: model.label, point: got.point, gridLat: got.gridLat, gridLon: got.gridLon, time: got.time, series: got.series, meta });
  }
  out.ok = out.models.length > 0;
  if (!out.ok) out.error = 'no wave model returned data';
  return out;
}

// ---------------------------------------------------------------- wind (Open-Meteo Forecast)
export async function fetchWind(cfg, log = console.log) {
  const w = cfg.sources.wind;
  const p = cfg.location.wind_point;
  const base = { latitude: p.lat, longitude: p.lon, wind_speed_unit: 'kmh', timeformat: 'unixtime', timezone: 'GMT', forecast_days: w.forecast_days, past_days: w.past_days };
  const attempts = [
    { ...base, hourly: w.variables.join(','), cell_selection: w.cell_selection },
    { ...base, hourly: w.variables.join(',') },
    { ...base, hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m' },
  ];
  let lastErr = null;
  for (const a of attempts) {
    const r = await getJson(`${w.url}?${qs(a)}`);
    if (!r.ok) { lastErr = r.error; log(`wind: ${r.error}`); if (r.status === 400) continue; break; }
    const h = r.json.hourly ?? {};
    if (countNums(h.wind_speed_10m) < 24) { lastErr = 'no wind values'; continue; }
    log(`wind: ok, grid ${r.json.latitude},${r.json.longitude} elev ${r.json.elevation} m, ${h.time.length} h, cell_selection=${a.cell_selection ?? 'default'}`);
    return {
      ok: true, fetchedAt: nowSec(), gridLat: r.json.latitude, gridLon: r.json.longitude, elevation: r.json.elevation, cell: a.cell_selection ?? 'default',
      time: h.time, speed: h.wind_speed_10m, gust: h.wind_gusts_10m ?? null, dir: h.wind_direction_10m,
      visibility: countNums(h.visibility) ? h.visibility : null, weatherCode: countNums(h.weather_code) ? h.weather_code : null,
      precip: countNums(h.precipitation) ? h.precipitation : null, cloud: countNums(h.cloud_cover) ? h.cloud_cover : null,
    };
  }
  return { ok: false, fetchedAt: nowSec(), error: lastErr ?? 'wind request failed' };
}

// ---------------------------------------------------------------- live buoy
const distKm = (a, b) => {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

/** "2026-12-25 08:00" in UTC -> unix seconds, or null. */
const utcStamp = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(v ?? ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000 : null;
};
const field = (row, name) => {
  const v = row?.[name];
  if (v == null || String(v).trim() === '') return null;
  const n = Number(v);
  return isNum(n) && n >= 0 ? n : null;
};

/** Hourly series of the MONICAN buoy viewer (one per parameter group, times in UTC) -> observations, oldest first. */
export function monicanObs(heights, periods, directions, now) {
  const at = (rows, name) => new Map((Array.isArray(rows) ? rows : []).map((r) => [utcStamp(r.SDATA), field(r, name)]));
  const hmax = at(heights, 'HMAX'), tp = at(periods, 'TP'), dir = at(directions, 'THTP');
  return [...at(heights, 'HS')]
    .filter(([t, hs]) => t != null && t <= now + 600 && hs != null && hs > 0 && hs < 25)
    .sort((a, b) => a[0] - b[0])
    .map(([t, hs]) => ({ t, hs, hmax: hmax.get(t) ?? null, tp: tp.get(t) ?? null, dir: dir.get(t) ?? null }));
}

/** Instituto Hidrográfico: the data behind its own Nazaré buoy viewer (monican.hidrografico.pt/boias.nazare). */
async function buoyMonican(c, cfg, log) {
  const dtime = new Date().toISOString().slice(0, 16).replace('T', ' ');
  // the feed only answers requests that come from the viewer page: open it first and carry its session over
  let cookie = '';
  try {
    const page = await fetch(c.page, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    cookie = page.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    await page.text();
  } catch (e) {
    return { ok: false, error: `buoy page: ${e.name}: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}` };
  }
  const ask = (par) => getJson(c.url, {
    retries: 1, timeoutMs: 20000, method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest', Referer: c.page, ...(cookie ? { Cookie: cookie } : {}) },
    body: qs({ ...c.query, dtz: 'UTC', par, dtime }),
  });
  const heights = await ask(1);
  if (!heights.ok) return { ok: false, error: heights.error };
  const [periods, directions] = await Promise.all([ask(2), ask(3)]); // optional: height alone is still a reading
  const obs = monicanObs(heights.json, periods.json, directions.json, nowSec());
  log(`buoy monican: ${obs.length} hourly readings; latest ${JSON.stringify(obs[obs.length - 1] ?? null)}; periods ${periods.ok ? 'ok' : periods.error}; directions ${directions.ok ? 'ok' : directions.error}`);
  if (!obs.length) return { ok: false, error: 'no wave height in the response' };
  const here = cfg.sources.buoy.nazare;
  return { ok: true, station: 'Nazaré Costeira buoy (Instituto Hidrográfico)', lat: here.lat, lon: here.lon, obs };
}

/** NOAA NDBC relay of GTS buoy reports: nearest station in the box that reports a wave height. */
async function buoyNdbcLatest(c, cfg, log) {
  const r = await getText(c.url, { retries: 1, timeoutMs: 30000 });
  if (!r.ok) return { ok: false, error: r.error };
  const lines = r.text.split('\n');
  const header = lines.find((l) => l.startsWith('#STN'))?.replace('#', '').trim().split(/\s+/);
  if (!header) return { ok: false, error: 'unexpected file format' };
  const col = (name) => header.indexOf(name);
  const b = c.bbox;
  const here = cfg.sources.buoy.nazare;
  const rows = [];
  for (const l of lines) {
    if (!l || l.startsWith('#')) continue;
    const f = l.trim().split(/\s+/);
    const lat = parseFloat(f[col('LAT')]), lon = parseFloat(f[col('LON')]);
    if (!(lat >= b.lat_min && lat <= b.lat_max && lon >= b.lon_min && lon <= b.lon_max)) continue;
    const num = (name) => { const v = parseFloat(f[col(name)]); return isNum(v) ? v : null; };
    const hs = num('WVHT');
    const t = Date.UTC(+f[col('YYYY')], +f[col('MM')] - 1, +f[col('DD')], +f[col('hh')], +f[col('mm')]) / 1000;
    rows.push({ stn: f[0], lat, lon, t, hs, tp: num('DPD'), dir: num('MWD'), dist: distKm(here, { lat, lon }) });
  }
  const withWaves = rows.filter((x) => x.hs != null).sort((x, y) => x.dist - y.dist);
  log(`buoy ndbc: ${rows.length} stations in box, ${withWaves.length} with wave height: ${withWaves.slice(0, 5).map((x) => `${x.stn}@${Math.round(x.dist)}km`).join(', ') || 'none'}`);
  if (!withWaves.length) return { ok: false, error: `no station in ${b.lat_min}-${b.lat_max}N ${-b.lon_max}-${-b.lon_min}W reports wave height` };
  const s = withWaves[0];
  return { ok: true, station: `NDBC ${s.stn}`, lat: s.lat, lon: s.lon, distKm: Math.round(s.dist), obs: [{ t: s.t, hs: s.hs, hmax: null, tp: s.tp, dir: s.dir }] };
}

/** Any ERDDAP table of GTS reports (NOAA OSMC): nearest moored buoy in the box with a recent wave height. */
async function buoyErddapBbox(c, cfg, log) {
  const b = c.bbox, v = c.vars;
  const cons = [`${v.lat}>=${b.lat_min}`, `${v.lat}<=${b.lat_max}`, `${v.lon}>=${b.lon_min}`, `${v.lon}<=${b.lon_max}`, `${v.time}>=now-${cfg.sources.buoy.max_age_hours}hours`, `${v.hs}>=0`];
  const url = `${c.base}/${c.dataset}.json?${[v.id, v.type, v.time, v.lat, v.lon, v.hs].join(',')}&${cons.map(encodeURIComponent).join('&')}`;
  const r = await getJson(url, { retries: 1, timeoutMs: 40000 });
  if (!r.ok) return { ok: false, error: /no matching results/i.test(r.error ?? '') ? 'no platform in the box reported a wave height in the last hours' : r.error };
  const cols = r.json.table?.columnNames ?? [];
  const rows = (r.json.table?.rows ?? []).map((row) => Object.fromEntries(cols.map((k, i) => [k, row[i]])));
  const here = cfg.sources.buoy.nazare;
  const want = (c.platform_types ?? []).map((x) => x.toLowerCase());
  const ok = rows.filter((x) => isNum(x[v.hs]) && (!want.length || want.includes(String(x[v.type]).toLowerCase())))
    .map((x) => ({ id: x[v.id], type: x[v.type], t: Math.round(Date.parse(x[v.time]) / 1000), lat: x[v.lat], lon: x[v.lon], hs: x[v.hs], dist: distKm(here, { lat: x[v.lat], lon: x[v.lon] }) }));
  log(`buoy erddap: ${rows.length} reports, ${ok.length} usable; types seen: ${[...new Set(rows.map((x) => x[v.type]))].join(', ') || 'none'}`);
  if (!ok.length) return { ok: false, error: `${rows.length} report(s) in the box, none from a moored buoy with wave height` };
  const nearest = ok.reduce((a, x) => (x.dist < a.dist ? x : a));
  const obs = ok.filter((x) => x.id === nearest.id).sort((a, x) => a.t - x.t).map((x) => ({ t: x.t, hs: Math.round(x.hs * 10) / 10, hmax: null, tp: null, dir: null }));
  const name = nearest.dist <= 5 ? `Nazaré Costeira buoy (WMO ${nearest.id})` : `WMO ${nearest.id}`;
  return { ok: true, station: name, lat: nearest.lat, lon: nearest.lon, distKm: Math.round(nearest.dist), obs };
}

const BUOY_KINDS = { ih_monican: buoyMonican, ndbc_latest: buoyNdbcLatest, erddap_bbox: buoyErddapBbox };

export async function fetchBuoy(cfg, log = console.log) {
  const b = cfg.sources.buoy;
  const attempts = [];
  for (const c of b.candidates) {
    const fn = BUOY_KINDS[c.kind];
    let r;
    try {
      r = fn ? await fn(c, cfg, log) : { ok: false, error: `unknown buoy kind ${c.kind}` };
    } catch (e) {
      r = { ok: false, error: `${e.name}: ${e.message}` };
    }
    if (r.ok) {
      const latest = r.obs[r.obs.length - 1];
      const ageH = (nowSec() - latest.t) / 3600;
      const far = r.distKm ?? Math.round(distKm(b.nazare, { lat: r.lat, lon: r.lon }));
      if (far > b.max_dist_km) r = { ok: false, error: `nearest reporting buoy (${r.station}) is ${far} km away, too far to stand in for Nazaré` };
      else if (ageH > b.max_age_hours) r = { ok: false, error: `latest observation is ${Math.round(ageH)} h old (${new Date(latest.t * 1000).toISOString()})` };
    }
    attempts.push({ id: c.id, label: c.label, ok: r.ok, error: r.error ?? null });
    log(`buoy ${c.id}: ${r.ok ? 'ok' : r.error}`);
    if (r.ok) {
      const d = r.distKm ?? Math.round(distKm(b.nazare, { lat: r.lat, lon: r.lon }));
      return { ok: true, fetchedAt: nowSec(), source: c.id, label: c.label, page: c.page, station: r.station, lat: r.lat, lon: r.lon, distKm: d, obs: r.obs, attempts };
    }
  }
  return { ok: false, fetchedAt: nowSec(), error: attempts.map((a) => `${a.label}: ${a.error}`).join(' | '), attempts };
}

export async function fetchAll(cfg, log = console.log) {
  const [marine, wind, buoy] = await Promise.all([fetchMarine(cfg, log), fetchWind(cfg, log), fetchBuoy(cfg, log)]);
  return { fetchedAt: nowSec(), marine, wind, buoy };
}
