import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import yaml from 'js-yaml';
import { makeFixture } from './fixture.mjs';
import { predictTide } from '../scripts/lib/tide.mjs';
import { sunTimes } from '../scripts/lib/sun.mjs';
import { buildDashboard, sizeIndex, swellTier, windFactor, tideFactor } from '../scripts/lib/score.mjs';
import { fetchBuoy, monicanObs } from '../scripts/lib/fetch.mjs';
import { decideAlerts } from '../scripts/lib/alerts.mjs';
import { lisbonMidnight, lisbonParts, addDays, fmtHM, interp } from '../scripts/lib/util.mjs';

const cfg = yaml.load(fs.readFileSync(new URL('../config.yaml', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-20T19:30:00Z') / 1000;

function dashAt(now, opts, buoyHistory) {
  const raw = makeFixture(now, opts);
  const today = lisbonParts(now).date;
  const tide = predictTide(lisbonMidnight(addDays(today, -3)), lisbonMidnight(addDays(cfg.trip.leave, 2)));
  return buildDashboard({ raw, cfg, now, tide, sunFor: (d) => sunTimes(d, cfg.location.fort.lat, cfg.location.fort.lon), buoyHistory });
}

test('Lisbon time helpers', () => {
  assert.equal(new Date(lisbonMidnight('2026-12-25') * 1000).toISOString(), '2026-12-25T00:00:00.000Z'); // WET = UTC
  assert.equal(new Date(lisbonMidnight('2026-07-01') * 1000).toISOString(), '2026-06-30T23:00:00.000Z'); // WEST = UTC+1
});

test('tide matches the published table for 25 Dec 2026 (within 10 min / 0.15 m)', () => {
  const t0 = lisbonMidnight('2026-12-25');
  const tide = predictTide(t0, t0 + 86400);
  const got = tide.extremes.filter((e) => e.t >= t0 && e.t < t0 + 86400);
  // seatemperatu.re table for Nazaré: H 03:08 3.4 m, L 09:25 0.3 m, H 15:38 3.1 m, L 21:39 0.4 m
  const want = [['high', '03:08', 3.4], ['low', '09:25', 0.3], ['high', '15:38', 3.1], ['low', '21:39', 0.4]];
  assert.equal(got.length, 4);
  got.forEach((e, i) => {
    const [type, hm, h] = want[i];
    const [H, M] = hm.split(':').map(Number);
    assert.equal(e.type, type);
    assert.ok(Math.abs(e.t - (t0 + H * 3600 + M * 60)) <= 600, `${type} at ${fmtHM(e.t)} vs ${hm}`);
    assert.ok(Math.abs(e.h - h) <= 0.15, `${type} height ${e.h} vs ${h}`);
  });
});

test('sun times at the Fort on 25 Dec are a short winter day', () => {
  const s = sunTimes('2026-12-25', cfg.location.fort.lat, cfg.location.fort.lon);
  assert.equal(fmtHM(s.sunrise).slice(0, 2), '07');
  assert.equal(fmtHM(s.sunset).slice(0, 2), '17');
  assert.ok(s.goldenAmEnd > s.sunrise && s.goldenPmStart < s.sunset);
});

test('swell tiers follow the researched anchors', () => {
  const tier = (hs, tp, dir) => swellTier(hs, tp, dir, sizeIndex(hs, tp, dir, cfg), cfg);
  assert.equal(tier(5.4, 18, 300), 'XXL');   // record day, 2020-10-29
  assert.equal(tier(4.5, 19, 300), 'XXL');   // 2025-12-13 contest: sets to 75 ft
  assert.equal(tier(4.0, 17, 300), 'BIG');   // 2025-02-18, the lowest tow-contest day
  assert.equal(tier(5.5, 18, 330), 'XXL');   // 2018-01-18 'Big Mama': NNW in the reanalysis, still giant
  assert.equal(tier(3.0, 15, 300), 'NO-GO'); // under the BIG floor
  assert.equal(tier(2.0, 12, 300), 'NO-GO');
  assert.equal(tier(6.0, 10, 300), 'NO-GO'); // wind swell, whatever the height
  assert.equal(tier(5.4, 18, 350), 'NO-GO'); // too northerly to focus
  assert.equal(tier(9.0, 15, 300), 'BIG');   // huge but under 16 s: capped at BIG
});

test('direction weight is 1 inside 287-320 and falls away both sides', () => {
  const w = (d) => interp(cfg.swell.direction_weight.anchors, d);
  assert.equal(w(300), 1);
  assert.ok(w(270) < w(285) && w(335) < w(315) && w(240) === 0.25 && w(355) === 0.3);
});

test('wind: light offshore is ideal, strong onshore is blown out', () => {
  assert.equal(windFactor(15, 22, 90, cfg).factor, 1);
  assert.equal(windFactor(6, 9, 290, cfg).sector, 'calm');
  assert.ok(windFactor(36, 70, 340, cfg).factor <= 0.05); // Storm Diane, 20 Dec 2026
  assert.ok(windFactor(12, 18, 290, cfg).factor < windFactor(12, 18, 90, cfg).factor);
});

test('tide: mid incoming scores best', () => {
  assert.equal(tideFactor({ p: 0.6, rising: true }, cfg), 1);
  assert.ok(tideFactor({ p: 0.05, rising: true }, cfg) < tideFactor({ p: 0.6, rising: false }, cfg));
});

test('dashboard: blocks are ranked, bands are sane, night scores are zero', () => {
  const d = dashAt(NOW);
  assert.equal(d.models.length, 3);
  assert.equal(d.blocks.all.length, 13 + 12); // every 3- and 4-day stay between 25 Dec and 8 Jan
  for (const b of d.blocks.all) assert.ok(b.lo <= b.score && b.score <= b.hi && b.lo >= 0 && b.hi <= 100);
  assert.deepEqual(d.blocks.all.map((b) => b.rank), d.blocks.all.map((_, i) => i + 1));
  assert.ok(d.blocks.top.length >= 1 && d.blocks.top.length <= 3);
  const midnight = Math.round((lisbonMidnight('2026-12-26') - d.grid.t0) / 3600);
  assert.equal(d.consensus.towin[midnight], 0);
  const far = d.blocks.all.find((b) => b.noForecastDays === b.len);
  assert.ok(far && Math.abs(far.score - cfg.blocks.prior.day_score) < 0.01, 'stays with no forecast fall back to the prior');
});

test('alerts: fire once, then stay quiet', () => {
  const at = Date.parse('2026-12-26T07:10:00Z') / 1000; // 07:10 Lisbon, inside the trip
  const dash = dashAt(at);
  let state = {};
  const first = decideAlerts({ dash, state, cfg, now: at });
  assert.ok(first.alerts.some((a) => a.kind === 'brief'));
  state = first.commit(first.alerts.map((a) => a.key));
  const again = decideAlerts({ dash, state, cfg, now: at + 600 });
  assert.equal(again.alerts.length, 0);
  // undelivered alerts are not marked as sent
  const retry = decideAlerts({ dash, state: {}, cfg, now: at });
  const kept = retry.commit([]);
  assert.equal(Object.keys(kept.sent).length, 0);
});

test('alerts: swell 24-72 h out, upgrade re-alerts, change detection uses the baseline', () => {
  const at = Date.parse('2026-12-25T10:00:00Z') / 1000;
  const dash = dashAt(at);
  const r = decideAlerts({ dash, state: {}, cfg, now: at });
  const swell = r.alerts.filter((a) => a.kind === 'swell');
  for (const a of swell) {
    const date = a.key.split('|')[1];
    const day = dash.days.find((x) => x.date === date);
    const ahead = (day.ref.t - at) / 3600;
    assert.ok(ahead >= 24 && ahead <= 72 && day.inTrip);
  }
  let state = r.commit(r.alerts.map((a) => a.key));
  assert.ok(state.baseline && !r.alerts.some((a) => a.kind === 'change'), 'first run only records a baseline');
  // same forecast later: no change alert
  const same = decideAlerts({ dash, state, cfg, now: at + 7 * 3600 });
  assert.ok(!same.alerts.some((a) => a.kind === 'change'));
  // flip one trip day's tier: change alert, then silence once delivered
  const mutated = structuredClone(dash);
  const target = mutated.days.find((x) => x.inTrip && x.tier);
  target.tier = target.tier === 'NO-GO' ? 'BIG' : 'NO-GO';
  const changed = decideAlerts({ dash: mutated, state, cfg, now: at + 7 * 3600 });
  assert.ok(changed.alerts.some((a) => a.kind === 'change'));
  state = changed.commit(changed.alerts.map((a) => a.key));
  assert.ok(!decideAlerts({ dash: mutated, state, cfg, now: at + 14 * 3600 }).alerts.some((a) => a.kind === 'change'));
});

test('change alerts ignore far-out flicker and HOLD reshuffles, but report a call change', () => {
  const at = Date.parse('2026-12-22T15:00:00Z') / 1000; // outside the brief window, before the trip
  const base = dashAt(at);
  base.blocks.call = { level: 'hold', text: 'Hold: nothing stands out.' };
  const state0 = decideAlerts({ dash: base, state: {}, cfg, now: at });
  const state = state0.commit([]);
  const changeOf = (dash) => decideAlerts({ dash, state, cfg, now: at + 7 * 3600 }).alerts.find((a) => a.kind === 'change');
  const setExp = (dash, date, exp) => { for (const b of dash.blocks.all) for (const x of b.days) if (x.date === date) x.exp = exp; };

  // a day 12+ days out swings 40 raw points and flips tier: its discounted score barely moves, so no alert
  const far = structuredClone(base);
  const farDay = far.days.find((x) => x.inTrip && x.tier && x.lead >= 12);
  assert.ok(farDay, 'fixture has a forecast day at least 12 days out');
  farDay.score = (farDay.score ?? 0) + 40;
  farDay.tier = farDay.tier === 'NO-GO' ? 'BIG' : 'NO-GO';
  setExp(far, farDay.date, far.blocks.all.flatMap((b) => b.days).find((x) => x.date === farDay.date).exp + 4);
  assert.equal(changeOf(far), undefined);

  // the same tier flip 5 days out is news
  const nearDash = structuredClone(base);
  const nearDay = nearDash.days.find((x) => x.inTrip && x.tier && x.lead <= 7);
  nearDay.tier = nearDay.tier === 'NO-GO' ? 'BIG' : 'NO-GO';
  assert.match(changeOf(nearDash).message, new RegExp(`${nearDay.lead} d out`));

  // under HOLD, a different top block is a climatology reshuffle: silent
  const shuffled = structuredClone(base);
  [shuffled.blocks.all[0], shuffled.blocks.all[1]] = [shuffled.blocks.all[1], shuffled.blocks.all[0]];
  shuffled.blocks.all[0].score += 10;
  assert.equal(changeOf(shuffled), undefined);

  // the call changing level always alerts
  const lean = structuredClone(base);
  lean.blocks.call = { level: 'lean', text: 'Lean ...' };
  assert.match(changeOf(lean).message, /Call HOLD → LEAN/);

  // a baseline saved in the old format is replaced silently, not compared
  const legacy = { ...state, baseline: { topBlock: 'x|y', topScore: 1, days: {} } };
  assert.ok(!decideAlerts({ dash: lean, state: legacy, cfg, now: at + 7 * 3600 }).alerts.some((a) => a.kind === 'change'));
});

test('morning brief still goes out on a late first run of the day', () => {
  const late = Date.parse('2026-12-26T11:40:00Z') / 1000; // 11:40 Lisbon
  assert.ok(decideAlerts({ dash: dashAt(late), state: {}, cfg, now: late }).alerts.some((a) => a.kind === 'brief'));
  const tooLate = Date.parse('2026-12-26T12:05:00Z') / 1000;
  assert.ok(!decideAlerts({ dash: dashAt(tooLate), state: {}, cfg, now: tooLate }).alerts.some((a) => a.kind === 'brief'));
});

test('a dead buoy degrades to the model nowcast', () => {
  const d = dashAt(NOW, { buoy: false });
  assert.equal(d.buoy.ok, false);
  assert.equal(d.live.basis, 'model');
});

test('MONICAN buoy series: UTC times, gaps and bad values', () => {
  const now = Date.parse('2026-12-25T08:30:00Z') / 1000;
  const obs = monicanObs(
    [{ SDATA: '2026-12-25 08:00', HS: '2.9', HMAX: '3.75' }, { SDATA: '2026-12-25 07:00', HS: '2.5', HMAX: null }, { SDATA: '2026-12-25 06:00', HS: 'NaN', HMAX: 'NaN' }, { SDATA: '2026-12-25 05:00', HS: null }],
    [{ SDATA: '2026-12-25 08:00', TP: '16.1' }], undefined, now);
  assert.deepEqual(obs, [
    { t: Date.parse('2026-12-25T07:00:00Z') / 1000, hs: 2.5, hmax: null, tp: null, dir: null },
    { t: Date.parse('2026-12-25T08:00:00Z') / 1000, hs: 2.9, hmax: 3.75, tp: 16.1, dir: null },
  ]);
  assert.deepEqual(monicanObs({ error: 'x' }, null, null, now), []);
});

test('a buoy far from Nazaré is refused', async () => {
  const c = structuredClone(cfg);
  c.sources.buoy.candidates = c.sources.buoy.candidates.filter((x) => x.kind === 'erddap_bbox');
  const real = globalThis.fetch;
  const reply = (lat, lon) => { globalThis.fetch = async () => new Response(JSON.stringify({ table: { columnNames: ['platform_code', 'platform_type', 'time', 'latitude', 'longitude', 'wvht'], rows: [['6200084', 'MOORED BUOYS', new Date().toISOString(), lat, lon, 4]] } })); };
  try {
    reply(42.12, -9.43);
    const far = await fetchBuoy(c, () => {});
    assert.equal(far.ok, false);
    assert.match(far.error, /too far/);
    reply(39.55, -9.2);
    assert.equal((await fetchBuoy(c, () => {})).ok, true);
  } finally { globalThis.fetch = real; }
});

test('stored buoy readings of unknown origin are dropped', () => {
  const t = NOW - 7200;
  const raw = makeFixture(NOW);
  const d = dashAt(NOW, {}, [{ t, hs: 9 }, { t: t - 3600, hs: 2, src: 'ih_monican' }]);
  assert.ok(!d.buoy.history.some((h) => h.hs === 9));
  assert.ok(d.buoy.history.some((h) => h.t === t - 3600));
  assert.ok(d.buoy.history.some((h) => h.t === raw.buoy.obs[0].t));
});

test('live refresh in the browser scores exactly like the scheduled build', async () => {
  const { score } = await import('../scripts/live-entry.mjs');
  const { makeFixture: fx } = await import('./fixture.mjs');
  const yamlLib = (await import('js-yaml')).default;
  const fsLib = (await import('node:fs')).default;
  const { predictTide } = await import('../scripts/lib/tide.mjs');
  const { sunTimes } = await import('../scripts/lib/sun.mjs');
  const { buildDashboard } = await import('../scripts/lib/score.mjs');
  const c = yamlLib.load(fsLib.readFileSync(new URL('../config.yaml', import.meta.url), 'utf8'));
  const at = Math.floor(Date.parse('2026-12-26T19:00:00Z') / 1000);
  const raw = fx(at);
  const tide = predictTide(at - 4 * 86400, at + 16 * 86400);
  const server = buildDashboard({ raw, cfg: c, now: at, tide, sunFor: (d) => sunTimes(d, c.location.fort.lat, c.location.fort.lon), buoyHistory: [] });
  const input = JSON.parse(JSON.stringify({ cfg: c, tide, buoy: raw.buoy, buoyHistory: [], marine: raw.marine, wind: raw.wind }));
  const { fetchedLive, ...live } = JSON.parse(JSON.stringify(score({ ...input, now: at })));
  assert.equal(fetchedLive, true);
  assert.deepEqual(live, JSON.parse(JSON.stringify(server)));
  const later = score({ ...input, now: at + 12 * 3600 });
  assert.equal(later.buoy.ok, false, 'an old buoy reading is not carried forward');
});
