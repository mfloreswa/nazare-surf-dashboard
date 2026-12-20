#!/usr/bin/env node
// Checks the thresholds in config.yaml against reanalysis: (1) what the scoring says about documented big days,
// (2) base rates for late December / early January, which set the block-ranking prior.
// Runs in GitHub Actions (needs Open-Meteo): node scripts/calibrate.mjs --out <dir>
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { getJson } from './lib/fetch.mjs';
import { predictTide } from './lib/tide.mjs';
import { sunTimes } from './lib/sun.mjs';
import { buildDashboard, rankBlocks } from './lib/score.mjs';
import { lisbonMidnight, addDays, mean, stdev, isNum, compass } from './lib/util.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const cfg = yaml.load(fs.readFileSync(path.join(root, 'config.yaml'), 'utf8'));
const ev = yaml.load(fs.readFileSync(path.join(root, 'research/events.yaml'), 'utf8'));
const outDir = path.resolve(root, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'research/out');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pt = cfg.location.wave_points[0];
const wp = cfg.location.wind_point;
const VARS = 'wave_height,wave_direction,wave_period,wave_peak_period,swell_wave_height,swell_wave_direction,swell_wave_period';
const MAP = {
  era5_ocean: { id: 'era5_ocean', label: 'ERA5', hs: 'wave_height', tp: 'wave_peak_period', tp_factor: 1, tp_fallback: 'wave_period', tp_fallback_factor: 1.17, dir: 'wave_direction' },
};
for (const m of cfg.sources.marine.models) MAP[m.id] = m;
cfg.sources.marine.models = Object.values(MAP);

async function marine(model, from, to) {
  const u = `${cfg.sources.marine.url}?latitude=${pt.lat}&longitude=${pt.lon}&models=${model}&hourly=${VARS}&start_date=${from}&end_date=${to}&timeformat=unixtime&timezone=GMT`;
  const r = await getJson(u, { retries: 2 });
  await sleep(250);
  if (!r.ok) return { ok: false, error: r.error };
  const h = r.json.hourly ?? {};
  const series = {};
  for (const [k, v] of Object.entries(h)) if (k !== 'time' && v.some(isNum)) series[k] = v;
  if (!series.wave_height) return { ok: false, error: 'no wave_height' };
  return { ok: true, model: { id: model, label: MAP[model]?.label ?? model, gridLat: r.json.latitude, gridLon: r.json.longitude, time: h.time, series, meta: null } };
}
async function wind(from, to) {
  for (const cell of ['&cell_selection=sea', '']) {
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${wp.lat}&longitude=${wp.lon}&start_date=${from}&end_date=${to}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kmh&timeformat=unixtime&timezone=GMT${cell}`;
    const r = await getJson(u, { retries: 2 });
    await sleep(250);
    if (r.ok && r.json.hourly?.wind_speed_10m?.some(isNum)) { const h = r.json.hourly; return { ok: true, time: h.time, speed: h.wind_speed_10m, gust: h.wind_gusts_10m, dir: h.wind_direction_10m, visibility: null, cell: cell ? 'sea' : 'default' }; }
  }
  return { ok: false, error: 'no wind' };
}
function score(models, w, from, to) {
  const c = structuredClone(cfg);
  c.trip.arrive = from; c.trip.leave = to;
  const now = lisbonMidnight(from) + 60;
  const tide = predictTide(lisbonMidnight(addDays(from, -3)), lisbonMidnight(addDays(to, 2)));
  const dash = buildDashboard({ raw: { marine: { ok: true, models, tried: [] }, wind: w, buoy: { ok: false } }, cfg: c, now, tide, sunFor: (d) => sunTimes(d, c.location.fort.lat, c.location.fort.lon) });
  return { dash, c };
}
const row = (d) => (!d?.ref ? null : { tier: d.tier, hs: d.ref.hs, tp: d.ref.tp, dir: d.ref.dir, si: d.ref.si, face: d.ref.face, wind: d.ref.wind, gust: d.ref.gust, windDir: d.ref.windDir, sector: d.ref.windSector, towin: d.towin, score: d.score, maxHs: d.maxHs, window: d.window?.label ?? null });

// ---------------------------------------------------------------- 1. documented days
const out = { generatedAt: new Date().toISOString(), point: pt, events: [], climatology: null };
for (const e of ev.events) {
  const from = addDays(e.date, -1);
  const w = await wind(from, e.date);
  const rec = { ...e, wind: w.ok ? w.cell : w.error, models: {} };
  for (const id of ['era5_ocean', 'ecmwf_wam025', 'ncep_gfswave025', 'meteofrance_wave']) {
    const m = await marine(id, from, e.date);
    if (!m.ok) { rec.models[id] = { error: m.error }; continue; }
    const { dash } = score([m.model], w.ok ? w : { ok: false }, e.date, e.date);
    rec.models[id] = row(dash.days.find((d) => d.date === e.date)) ?? { error: 'no daylight data' };
  }
  out.events.push(rec);
  console.log(e.date, e.expect, JSON.stringify(rec.models.era5_ocean));
}

// ---------------------------------------------------------------- 2. base rates for the trip's time of year
const cl = ev.climatology;
const days = [];
const blocksAll = [];
for (let y = cl.first_winter; y <= cl.last_winter; y++) {
  const from = `${y}-${cl.window[0]}`, to = `${y + 1}-${cl.window[1]}`;
  const m = await marine('era5_ocean', addDays(from, -1), to);
  const w = await wind(addDays(from, -1), to);
  if (!m.ok || !w.ok) { console.log(`winter ${y}: ${m.error ?? w.error}`); continue; }
  const { dash, c } = score([m.model], w, from, to);
  const ds = dash.days.filter((d) => d.date >= from && d.date <= to && d.tier);
  for (const d of ds) days.push({ winter: y, ...row(d), date: d.date });
  // block scores with full hindsight (lead time 0), to see what a "good" block looks like
  const hind = ds.map((d) => ({ ...d, lead: 0, lowSkill: false, nModels: 1, scoreSd: 0 }));
  c.blocks.single_model_sd = 0; c.blocks.min_model_sd = 0;
  for (const b of rankBlocks(hind, c).all) blocksAll.push({ winter: y, start: b.start, len: b.len, score: b.score, bigDays: b.bigDays });
  console.log(`winter ${y}/${y + 1}: ${ds.length} days, BIG+ ${ds.filter((d) => d.tier !== 'NO-GO').length}, XXL ${ds.filter((d) => d.tier === 'XXL').length}, mean score ${mean(ds.map((d) => d.score)).toFixed(1)}`);
}
const q = (arr, p) => { const a = arr.filter(isNum).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null; };
const frac = (arr, f) => (arr.length ? arr.filter(f).length / arr.length : null);
const sc = days.map((d) => d.score);
out.climatology = {
  winters: [...new Set(days.map((d) => d.winter))], nDays: days.length,
  pBigPlus: frac(days, (d) => d.tier !== 'NO-GO'), pXXL: frac(days, (d) => d.tier === 'XXL'),
  pTowin30: frac(days, (d) => d.towin >= 30), pTowin60: frac(days, (d) => d.towin >= 60),
  dayScore: { mean: mean(sc), sd: stdev(sc), p50: q(sc, 0.5), p75: q(sc, 0.75), p90: q(sc, 0.9), max: Math.max(...sc) },
  maxHs: { p50: q(days.map((d) => d.maxHs), 0.5), p75: q(days.map((d) => d.maxHs), 0.75), p90: q(days.map((d) => d.maxHs), 0.9), max: Math.max(...days.map((d) => d.maxHs)) },
  blockScore: Object.fromEntries([3, 4].map((len) => { const b = blocksAll.filter((x) => x.len === len); const s = b.map((x) => x.score); return [len, { n: b.length, mean: mean(s), p50: q(s, 0.5), p75: q(s, 0.75), p90: q(s, 0.9), pAnyBig: frac(b, (x) => x.bigDays > 0), pScore40: frac(b, (x) => x.score >= 40), pScore22: frac(b, (x) => x.score >= 22) }]; })),
  days,
};

// ---------------------------------------------------------------- report
const f = (v, dp = 1) => (isNum(v) ? v.toFixed(dp) : '–');
const pct = (v) => (isNum(v) ? `${(100 * v).toFixed(0)}%` : '–');
const cell = (r) => (!r || r.error ? '–' : `${r.tier} · ${f(r.hs)} m @ ${f(r.tp, 0)} s ${compass(r.dir)} · SI ${f(r.si, 0)}`);
const md = [];
md.push(`# Threshold check against reanalysis (generated ${out.generatedAt})`, '', `Wave point ${pt.lat}, ${pt.lon}; scoring code and thresholds exactly as deployed. ERA5-Ocean is a 0.5° reanalysis and reads low at the top end, so its tiers are a lower bound.`, '');
md.push('## Documented days', '', '| Date | Record | Expect | ERA5 (at best daylight hour) | Wind (ERA5) | Tow-in | ECMWF WAM | GFS-Wave | MFWAM |', '|---|---|---|---|---|---|---|---|---|');
for (const e of out.events) {
  const r = e.models.era5_ocean;
  md.push(`| ${e.date} | ${e.label} | ${e.expect} | ${cell(r)} | ${r && !r.error && isNum(r.wind) ? `${compass(r.windDir)} ${f(r.wind, 0)} km/h, gust ${f(r.gust, 0)} (${r.sector})` : '–'} | ${r && !r.error ? `${f(r.towin, 0)}%` : '–'} | ${cell(e.models.ecmwf_wam025)} | ${cell(e.models.ncep_gfswave025)} | ${cell(e.models.meteofrance_wave)} |`);
}
const c = out.climatology;
md.push('', `## Base rates, ${cl.window[0]} → ${cl.window[1]}, winters ${c.winters[0]}/${c.winters[0] + 1}–${c.winters.at(-1)}/${c.winters.at(-1) + 1} (ERA5, ${c.nDays} days)`, '');
md.push(`- Days reaching BIG or better: **${pct(c.pBigPlus)}**; XXL: **${pct(c.pXXL)}**`, `- Days with tow-in likelihood ≥ 30%: ${pct(c.pTowin30)}; ≥ 60%: ${pct(c.pTowin60)}`);
md.push(`- Day score: mean **${f(c.dayScore.mean)}**, sd **${f(c.dayScore.sd)}**, median ${f(c.dayScore.p50)}, p75 ${f(c.dayScore.p75)}, p90 ${f(c.dayScore.p90)}, max ${f(c.dayScore.max)}`);
md.push(`- Daily max Hs (daylight): median ${f(c.maxHs.p50)} m, p75 ${f(c.maxHs.p75)} m, p90 ${f(c.maxHs.p90)} m, max ${f(c.maxHs.max)} m`);
for (const len of [3, 4]) { const b = c.blockScore[len]; md.push(`- ${len}-day stays (n=${b.n}, scored with hindsight): mean ${f(b.mean)}, median ${f(b.p50)}, p75 ${f(b.p75)}, p90 ${f(b.p90)}; contain a BIG+ day ${pct(b.pAnyBig)}; score ≥ 22: ${pct(b.pScore22)}; score ≥ 40: ${pct(b.pScore40)}`); }
md.push('', '| Winter | Days | BIG+ | XXL | Mean score | Best day |', '|---|---|---|---|---|---|');
for (const y of c.winters) { const ds = days.filter((d) => d.winter === y); const best = ds.reduce((a, b) => (b.score > a.score ? b : a)); md.push(`| ${y}/${y + 1} | ${ds.length} | ${ds.filter((d) => d.tier !== 'NO-GO').length} | ${ds.filter((d) => d.tier === 'XXL').length} | ${f(mean(ds.map((d) => d.score)))} | ${best.date}: ${best.tier}, ${f(best.hs)} m @ ${f(best.tp, 0)} s, score ${f(best.score, 0)} |`); }
fs.writeFileSync(path.join(outDir, 'calibration.json'), JSON.stringify(out));
fs.writeFileSync(path.join(outDir, 'calibration.md'), md.join('\n') + '\n');
console.log(md.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
