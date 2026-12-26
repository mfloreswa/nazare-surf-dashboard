#!/usr/bin/env node
// Hourly pipeline: fetch sources -> score -> write site/data/latest.json -> alerts (ntfy) -> persist state.
//   node scripts/build.mjs [--out site/data/latest.json] [--state data/state.json] [--raw data/raw.json]
//                          [--from-raw file] [--now ISO] [--no-alerts]
// Env: NTFY_TOPIC (secret), TEST_NOTIFICATION=true to send a test message.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import yaml from 'js-yaml';
import { fetchAll } from './lib/fetch.mjs';
import { predictTide } from './lib/tide.mjs';
import { sunTimes } from './lib/sun.mjs';
import { buildDashboard, describeDay } from './lib/score.mjs';
import { decideAlerts, sendNtfy } from './lib/alerts.mjs';
import { lisbonMidnight, lisbonParts, addDays, fmtDay, fmtHM } from './lib/util.mjs';

const args = process.argv.slice(2);
const arg = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(`--${name}`);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const p = (f) => path.resolve(root, f);
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const writeJson = (f, obj) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };

const cfg = yaml.load(fs.readFileSync(p('config.yaml'), 'utf8'));
const outFile = p(arg('out', 'site/data/latest.json'));
const stateFile = p(arg('state', 'data/state.json'));
const rawFile = p(arg('raw', 'data/raw.json'));
const now = arg('now') ? Math.floor(Date.parse(arg('now')) / 1000) : Math.floor(Date.now() / 1000);
const log = (...a) => console.log(...a);

const state = readJson(stateFile, {});
const prevRaw = readJson(rawFile, null);

// 1. sources
let raw;
if (arg('from-raw')) {
  raw = readJson(p(arg('from-raw')), null);
  if (!raw) { console.error('cannot read --from-raw file'); process.exit(1); }
  log(`using raw payloads from ${arg('from-raw')}`);
} else {
  raw = await fetchAll(cfg, log);
  // a source that is down keeps its last good payload, flagged stale, instead of blanking the page
  for (const k of ['marine', 'wind']) {
    if (!raw[k].ok && prevRaw?.[k]?.ok) { log(`${k}: fetch failed, reusing payload from ${new Date(prevRaw[k].fetchedAt * 1000).toISOString()}`); raw[k] = { ...prevRaw[k], stale: true, error: raw[k].error }; }
  }
  writeJson(rawFile, raw);
}

// 2. tide + sun (offline) and scoring
const today = lisbonParts(now).date;
const t0 = lisbonMidnight(addDays(today, -3));
const t1 = lisbonMidnight(addDays(cfg.trip.leave, 2));
const tide = predictTide(t0, t1, { stepSec: cfg.sources.tide.step_minutes * 60, datum: cfg.sources.tide.datum });
const fort = cfg.location.fort;
const dash = buildDashboard({ raw, cfg, now, tide, sunFor: (d) => sunTimes(d, fort.lat, fort.lon), buoyHistory: state.buoyHistory ?? [] });
if (raw.marine?.stale) dash.sources.marine.stale = true;
if (raw.wind?.stale) dash.sources.wind.stale = true;
writeJson(outFile, dash);
// everything the page needs to refresh itself in the browser (scripts/live-entry.mjs)
writeJson(path.join(path.dirname(outFile), 'live.json'), { cfg, tide, buoy: raw.buoy, buoyHistory: dash.buoy.history });

// 3. alerts
// If the scoring rules changed since the last run, the stored forecast baseline is no longer comparable:
// re-record it silently instead of reporting our own edit as a forecast change.
const rulesHash = crypto.createHash('sha256').update(JSON.stringify([cfg.swell, cfg.wind, cfg.tide, cfg.daylight, cfg.visibility, cfg.score, cfg.blocks, cfg.sources.marine.models])).digest('hex').slice(0, 16);
if (state.rulesHash !== rulesHash) { if (state.baseline) log('scoring rules changed since the last run: forecast-change baseline reset'); state.baseline = null; }
let nextState = { ...state, rulesHash, buoyHistory: dash.buoy.history, lastRun: now };
const test = String(process.env.TEST_NOTIFICATION ?? '').toLowerCase() === 'true';
if (!flag('no-alerts')) {
  const { alerts, commit } = decideAlerts({ dash, state: nextState, cfg, now, test });
  log(`alerts due: ${alerts.length ? alerts.map((a) => `${a.kind} [${a.title}]`).join(' | ') : 'none'}`);
  const delivered = await sendNtfy(alerts, { topic: process.env.NTFY_TOPIC, server: cfg.alerts.ntfy_server, click: cfg.site.url, log });
  nextState = commit(delivered);
  if (test && !delivered.some((k) => k.startsWith('test|'))) { console.error('test notification was NOT delivered'); process.exitCode = 1; }
}
writeJson(stateFile, nextState);

// 4. human-readable summary (job log + GitHub step summary)
const lines = [];
lines.push(`### Nazaré dashboard build · ${new Date(now * 1000).toISOString()} (Lisbon ${fmtHM(now)})`);
lines.push('');
lines.push('| Source | Status |', '|---|---|');
for (const t of dash.sources.marine.tried) lines.push(`| Waves · ${t.label} | ${t.ok ? 'ok' : `failed: ${t.error}`} |`);
for (const m of dash.models) lines.push(`| ↳ ${m.label} | grid ${m.gridLat},${m.gridLon}; period from \`${m.tpBasis}\`${m.tpEst ? ' (est.)' : ''}; data to ${m.lastValid ? fmtDay(lisbonParts(m.lastValid).date) : '?'}${m.runInit ? `; run ${new Date(m.runInit * 1000).toISOString().slice(0, 13)}Z` : ''} |`);
lines.push(`| Wind | ${dash.sources.wind.ok ? `ok (cell ${dash.sources.wind.cell})` : `failed: ${dash.sources.wind.error}`} |`);
lines.push(`| Buoy | ${dash.buoy.ok ? `ok: ${dash.buoy.station}, ${dash.buoy.distKm} km away` : `offline: ${dash.buoy.error}`} |`);
lines.push(`| Tide | computed offline (${tide.station.name}, ${tide.station.source}) |`, '');
lines.push('| Day | Lead | Tier | Models | Score | Tow-in | Fort window | Conditions |', '|---|---|---|---|---|---|---|---|');
for (const d of dash.days) lines.push(`| ${fmtDay(d.date)}${d.inTrip ? '' : ' ·'} | ${d.lead}d | ${d.tier ?? '–'} | ${d.agree}/${d.nModels} | ${d.score ?? '–'} | ${d.towin ?? '–'}% | ${d.window?.label ?? '–'} | ${describeDay(d)}${d.storm ? ' ⚠ storm' : ''} |`);
lines.push('', '| # | Block | Score | Band | Low-skill days | No-forecast days |', '|---|---|---|---|---|---|');
for (const b of dash.blocks.all.slice(0, 8)) lines.push(`| ${b.rank}${dash.blocks.top.includes(b.rank) ? '*' : ''} | ${fmtDay(b.start)} → ${fmtDay(b.end)} (${b.len} d) | ${b.score} | ${b.lo}–${b.hi} | ${b.lowSkillDays} | ${b.noForecastDays} |`);
lines.push('', `Live: ${dash.live.basis} ${dash.live.hs} m @ ${dash.live.tp} s, wind ${dash.live.wind} km/h from ${dash.live.windDir}°, tow-in ${dash.live.towin}%, on=${dash.live.on}`);
// cross-model period check, to tune tp_factor in config.yaml
const ref = dash.models.find((m) => !m.tpEst);
if (ref) for (const m of dash.models) if (m !== ref) {
  const ratios = m.tp.map((v, i) => (v && ref.tp[i] ? v / ref.tp[i] : null)).filter((x) => x).sort((a, b) => a - b);
  if (ratios.length) lines.push(`Period check: ${m.label} / ${ref.label} median ratio ${ratios[ratios.length >> 1].toFixed(2)} over ${ratios.length} h`);
}
log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (!dash.models.length) { console.error('no wave model data: the page will show sources as down'); process.exitCode = 1; }
