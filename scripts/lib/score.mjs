// Pure scoring: no network, no clock. Everything is driven by config.yaml.
import { tideState, tideAt } from './tide-state.mjs';
import { lightAngle } from './sun.mjs';
import {
  clamp, ramp, interp, inSector, isNum, round, median, mean, stdev, circMean,
  lisbonParts, lisbonMidnight, lisbonAt, addDays, dateRange, daysBetween, fmtHM, fmtDay, compass,
} from './util.mjs';

export const TIERS = ['NO-GO', 'BIG', 'XXL'];
const tierRank = (t) => TIERS.indexOf(t);

// ------------------------------------------------------------------ swell
export function sizeIndex(hs, tp, dir, cfg) {
  if (!isNum(hs) || !isNum(tp) || !isNum(dir)) return null;
  const s = cfg.swell;
  const wDir = interp(s.direction_weight.anchors, ((dir % 360) + 360) % 360);
  const pw = s.period_weight;
  const wTp = tp < pw.min_s ? 0 : tp >= pw.full_s ? 1 : pw.weight_at_min + ((1 - pw.weight_at_min) * (tp - pw.min_s)) / (pw.full_s - pw.min_s);
  return hs * tp * wDir * wTp;
}

export function swellTier(hs, tp, dir, si, cfg) {
  if (!isNum(si)) return null;
  const { big, xxl } = cfg.swell.tiers;
  if (si >= xxl.si_min && hs >= xxl.hs_min_m && tp >= xxl.tp_min_s && dir >= xxl.dir_range[0] && dir <= xxl.dir_range[1]) return 'XXL';
  if (si >= big.si_min && hs >= big.hs_min_m && tp >= big.tp_min_s) return 'BIG';
  return 'NO-GO';
}

// ------------------------------------------------------------------ wind
export function windSector(dir, cfg) {
  return cfg.wind.sectors.find((s) => inSector(dir, s.from, s.to)) ?? cfg.wind.sectors[0];
}

export function windFactor(speed, gust, dir, cfg) {
  if (!isNum(speed) || !isNum(dir)) return { factor: null, sector: null };
  const w = cfg.wind;
  const sec = windSector(dir, cfg);
  const at = (d) => { const s = windSector(d, cfg); return interp([[s.ideal, 1], [s.workable, 0.7], [s.marginal, 0.35], [s.blown, 0.05]], speed); };
  // average over +-15 deg so a few degrees of wind shift across a sector edge cannot swing the score
  let f = speed <= w.calm_kmh ? 1 : mean([-15, -7.5, 0, 7.5, 15].map((o) => at(dir + o)));
  if (isNum(gust)) {
    if (gust >= w.gust_blown_kmh) f = Math.min(f, 0.05);
    else if (gust >= w.gust_downgrade_kmh && sec.name !== 'offshore') f *= 0.5;
  }
  return { factor: f, sector: speed <= w.calm_kmh ? 'calm' : sec.name };
}

// ------------------------------------------------------------------ light, visibility, tide
export function daylightFactor(t, sun, date, cfg) {
  if (!sun?.sunrise || !sun?.sunset || t < sun.sunrise || t >= sun.sunset) return 0;
  const d = cfg.daylight;
  const sinceRise = (t - sun.sunrise) / 60;
  const toSet = (sun.sunset - t) / 60;
  if (toSet <= d.last_minutes) return d.last_factor;
  if (sinceRise < d.ramp_after_sunrise_min) return 0.5 + 0.5 * (sinceRise / d.ramp_after_sunrise_min);
  if (t < lisbonAt(date, d.full_until_local)) return 1;
  if (t < lisbonAt(date, d.late_from_local)) return d.afternoon_factor;
  return d.late_factor;
}

export function visibilityFactor(vis, cfg) {
  if (!isNum(vis)) return 1;
  if (vis >= cfg.visibility.clear_m) return 1;
  return vis >= cfg.visibility.poor_m ? 0.5 : 0.1;
}

export function tideFactor(state, cfg) {
  if (!state) return 1;
  for (const r of cfg.tide.rules) {
    const dirOk = r.when === 'any' || (r.when === 'rising') === state.rising;
    if (dirOk && state.p >= r.p_min && state.p < r.p_max) return r.factor;
  }
  return cfg.tide.default_factor;
}

// ------------------------------------------------------------------ helpers
function alignTo(grid, time, values, factor = 1) {
  if (!values) return grid.map(() => null);
  const idx = new Map(time.map((t, i) => [t, i]));
  return grid.map((t) => {
    const i = idx.get(t);
    const v = i == null ? null : values[i];
    return isNum(v) ? v * factor : null;
  });
}

function lastValid(arr, grid) {
  for (let i = arr.length - 1; i >= 0; i--) if (isNum(arr[i])) return grid[i];
  return null;
}

const r1 = (a) => a.map((v) => round(v, 1));
const r2 = (a) => a.map((v) => round(v, 2));
const r0 = (a) => a.map((v) => round(v, 0));

// ------------------------------------------------------------------ main
/**
 * Turn raw source payloads into everything the page and the alerts need.
 * @param raw   { marine, wind, buoy } as returned by fetch.mjs
 * @param tide  result of predictTide() covering the grid
 * @param sunFor (dateStr) => sun times
 */
export function buildDashboard({ raw, cfg, now, tide, sunFor, buoyHistory = [] }) {
  const today = lisbonParts(now).date;
  const fort = cfg.location.fort;
  const gridStart = lisbonMidnight(addDays(today, -2));
  const gridEnd = lisbonMidnight(addDays(cfg.trip.leave, 1));
  const grid = [];
  for (let t = gridStart; t < gridEnd; t += 3600) grid.push(t);
  const n = grid.length;
  const dates = dateRange(addDays(today, -2), cfg.trip.leave);
  const sun = Object.fromEntries(dates.map((d) => [d, { ...sunFor(d), midnight: lisbonMidnight(d) }]));
  const dateOf = grid.map((t) => lisbonParts(t).date);
  const mid = grid.map((t) => t + 1800); // hourly values are judged at mid-slot

  // --- wind and the model-independent hourly factors
  const w = raw.wind?.ok ? raw.wind : null;
  const wind = {
    speed: w ? alignTo(grid, w.time, w.speed) : grid.map(() => null),
    gust: w?.gust ? alignTo(grid, w.time, w.gust) : grid.map(() => null),
    dir: w ? alignTo(grid, w.time, w.dir) : grid.map(() => null),
    vis: w?.visibility ? alignTo(grid, w.time, w.visibility) : grid.map(() => null),
  };
  const fWind = [], windSec = [], fDay = [], fVis = [], fTide = [], tideP = [], tideRising = [], tideLevel = [];
  for (let i = 0; i < n; i++) {
    const wf = windFactor(wind.speed[i], wind.gust[i], wind.dir[i], cfg);
    fWind.push(wf.factor);
    windSec.push(wf.sector);
    fDay.push(daylightFactor(mid[i], sun[dateOf[i]], dateOf[i], cfg));
    fVis.push(visibilityFactor(wind.vis[i], cfg));
    const st = tideState(tide, mid[i]);
    fTide.push(1 - cfg.tide.weight * (1 - tideFactor(st, cfg)));
    tideP.push(st ? round(st.p, 2) : null);
    tideRising.push(st ? st.rising : null);
    tideLevel.push(round(tideAt(tide, grid[i]), 2));
  }
  const cond = grid.map((_, i) => (fWind[i] == null ? null : fWind[i] * fDay[i] * fVis[i] * fTide[i]));

  // --- per-model swell, size index and scores
  const sc = cfg.score;
  const models = (raw.marine?.models ?? []).map((m) => {
    const map = cfg.sources.marine.models.find((x) => x.id === m.id) ?? {};
    const s = m.series;
    const hs = alignTo(grid, m.time, s[map.hs]);
    let tp = alignTo(grid, m.time, s[map.tp], map.tp_factor ?? 1);
    let tpBasis = map.tp;
    let tpEst = (map.tp_factor ?? 1) !== 1;
    if (!tp.some(isNum) && map.tp_fallback && s[map.tp_fallback]) {
      tp = alignTo(grid, m.time, s[map.tp_fallback], map.tp_fallback_factor ?? 1);
      tpBasis = map.tp_fallback;
      tpEst = true;
    }
    if (!tp.some(isNum) && s.wave_period) { tp = alignTo(grid, m.time, s.wave_period, 1.17); tpBasis = 'wave_period'; tpEst = true; }
    const dir = alignTo(grid, m.time, s[map.dir]);
    const si = grid.map((_, i) => sizeIndex(hs[i], tp[i], dir[i], cfg));
    const tier = grid.map((_, i) => swellTier(hs[i], tp[i], dir[i], si[i], cfg));
    const towin = grid.map((_, i) => (si[i] == null || cond[i] == null ? null : 100 * ramp(si[i], sc.tow_in.si_zero, sc.tow_in.si_full) * cond[i]));
    const spectacle = grid.map((_, i) => (towin[i] == null ? null : towin[i] * (sc.spectacle_base + (1 - sc.spectacle_base) * ramp(si[i], cfg.swell.tiers.big.si_min, cfg.swell.tiers.xxl.si_min))));
    return {
      id: m.id, label: m.label, gridLat: m.gridLat, gridLon: m.gridLon, runInit: m.meta?.runInit ?? null,
      tpBasis, tpEst, lastValid: lastValid(hs, grid),
      hs, tp, dir, si, tier, towin, spectacle,
      swellHs: map.swell_hs && s[map.swell_hs] ? alignTo(grid, m.time, s[map.swell_hs]) : null,
      swellTp: map.swell_tp && s[map.swell_tp] ? alignTo(grid, m.time, s[map.swell_tp]) : null,
      swellDir: map.swell_dir && s[map.swell_dir] ? alignTo(grid, m.time, s[map.swell_dir]) : null,
    };
  });

  // --- consensus across models, hour by hour
  const across = (key, i) => models.map((m) => m[key][i]).filter(isNum);
  const cons = { hs: [], hsMin: [], hsMax: [], tp: [], dir: [], si: [], face: [], towin: [], spectacle: [], n: [] };
  for (let i = 0; i < n; i++) {
    const hs = across('hs', i);
    cons.n.push(hs.length);
    cons.hs.push(median(hs));
    cons.hsMin.push(hs.length ? Math.min(...hs) : null);
    cons.hsMax.push(hs.length ? Math.max(...hs) : null);
    cons.tp.push(median(across('tp', i)));
    cons.dir.push(circMean(across('dir', i)));
    const si = median(across('si', i));
    cons.si.push(si);
    cons.face.push(si == null ? null : cfg.swell.size_index.face_k * si);
    cons.towin.push(median(across('towin', i)));
    cons.spectacle.push(median(across('spectacle', i)));
  }

  // --- days
  const dayIdx = {};
  dateOf.forEach((d, i) => (dayIdx[d] ??= []).push(i));
  const bw = sc.best_window;
  const winLen = sc.day_window_hours;

  const bestRun = (arr, idxs, len) => {
    let best = null;
    for (let k = 0; k + len <= idxs.length; k++) {
      const vals = idxs.slice(k, k + len).map((i) => arr[i]);
      if (vals.some((v) => !isNum(v))) continue;
      const m = mean(vals);
      if (best == null || m > best) best = m;
    }
    return best;
  };

  const days = dateRange(addDays(today, -1), cfg.trip.leave).map((date) => {
    const idxs = dayIdx[date] ?? [];
    const lit = idxs.filter((i) => fDay[i] > 0);
    const lead = daysBetween(today, date);
    const perModel = models.map((m) => {
      const have = lit.filter((i) => isNum(m.si[i])).length;
      if (!lit.length || have < Math.min(4, lit.length)) return { id: m.id, tier: null, score: null };
      const cnt = (t) => lit.filter((i) => tierRank(m.tier[i]) >= tierRank(t)).length;
      const minH = cfg.swell.min_hours_for_tier;
      const tier = cnt('XXL') >= minH ? 'XXL' : cnt('BIG') >= minH ? 'BIG' : 'NO-GO';
      return { id: m.id, tier, score: round(bestRun(m.spectacle, idxs, winLen) ?? 0, 1), towinPeak: round(Math.max(...lit.map((i) => m.towin[i] ?? 0)), 0) };
    });
    const got = perModel.filter((p) => p.tier);
    const ranks = got.map((p) => tierRank(p.tier)).sort((a, b) => a - b);
    const tier = got.length ? TIERS[ranks[Math.floor((ranks.length - 1) / 2)]] : null; // lower median = conservative
    const agree = got.filter((p) => tierRank(p.tier) >= tierRank(tier)).length;
    const scores = got.map((p) => p.score);

    // best window on the consensus tow-in curve
    let window = null;
    let peakI = null;
    for (const i of lit) if (isNum(cons.towin[i]) && (peakI == null || cons.towin[i] > cons.towin[peakI])) peakI = i;
    const peak = peakI == null ? null : cons.towin[peakI];
    if (peakI != null && peak >= bw.min_score) {
      let a = peakI, b = peakI;
      const ok = (i) => lit.includes(i) && isNum(cons.towin[i]) && cons.towin[i] >= bw.keep_within * peak;
      while (ok(a - 1)) a--;
      while (ok(b + 1)) b++;
      while (b - a + 1 < bw.min_hours) {
        const left = lit.includes(a - 1) ? cons.towin[a - 1] ?? -1 : -1;
        const right = lit.includes(b + 1) ? cons.towin[b + 1] ?? -1 : -1;
        if (left < 0 && right < 0) break;
        if (left >= right) a--; else b++;
      }
      const s = sun[date];
      const start = Math.max(grid[a], s.sunrise);
      const end = Math.min(grid[b] + 3600, s.sunset);
      window = { start, end, label: `${fmtHM(start)}–${fmtHM(end)}`, peakHour: grid[peakI], score: round(mean(lit.filter((i) => i >= a && i <= b).map((i) => cons.towin[i])), 0) };
    }

    // headline numbers: at the peak tow-in hour if there is one, else at the biggest daylight hour
    let refI = peakI;
    if (refI == null || !(peak > 0)) {
      refI = null;
      for (const i of lit) if (isNum(cons.si[i]) && (refI == null || cons.si[i] > cons.si[refI])) refI = i;
    }
    const s = sun[date];
    const tides = tide.extremes.filter((e) => e.t >= lisbonMidnight(date) && e.t < lisbonMidnight(addDays(date, 1)));
    const maxHsI = lit.reduce((best, i) => (isNum(cons.hs[i]) && (best == null || cons.hs[i] > cons.hs[best]) ? i : best), null);
    const light = refI != null ? lightAngle(grid[refI] + 1800, fort.lat, fort.lon, cfg.location.view_bearing_deg) : null;
    return {
      date, lead, lowSkill: lead > cfg.blocks.skill.low_skill_after_days, inTrip: date >= cfg.trip.arrive && date <= cfg.trip.leave,
      tier, agree, nModels: got.length, perModel,
      score: scores.length ? round(mean(scores), 1) : null,
      scoreSd: scores.length > 1 ? round(stdev(scores), 1) : null,
      towin: peak == null ? null : round(peak, 0),
      window,
      storm: maxHsI != null && cons.hsMax[maxHsI] >= cfg.swell.storm_flag_hs_m,
      ref: refI == null ? null : {
        t: grid[refI], hs: round(cons.hs[refI], 1), hsMin: round(cons.hsMin[refI], 1), hsMax: round(cons.hsMax[refI], 1), tp: round(cons.tp[refI], 0), dir: round(cons.dir[refI], 0),
        face: round(cons.face[refI], 0), si: round(cons.si[refI], 0),
        wind: round(wind.speed[refI], 0), gust: round(wind.gust[refI], 0), windDir: round(wind.dir[refI], 0), windSector: windSec[refI], windFactor: round(fWind[refI], 2),
        tideP: tideP[refI], tideRising: tideRising[refI], tideLevel: tideLevel[refI], vis: round(wind.vis[refI], 0), light,
      },
      maxHs: maxHsI == null ? null : round(cons.hs[maxHsI], 1),
      sun: s, tides,
    };
  });

  const blocks = rankBlocks(days, cfg);

  // --- live: is it on right now?
  const nowI = Math.max(0, Math.min(n - 1, Math.floor((now - gridStart) / 3600)));
  const b = raw.buoy?.ok ? raw.buoy : null;
  const obs = b ? b.obs[b.obs.length - 1] : null;
  // the buoy reading can be an hour or more old: compare it with the models at its own hour, then
  // carry that ratio forward to correct the models' current hour
  const obsI = obs ? Math.max(0, Math.min(n - 1, Math.round((obs.t - gridStart) / 3600))) : null;
  const modelAtObs = obsI == null ? null : cons.hs[obsI];
  const ratio = obs && isNum(modelAtObs) && modelAtObs > 0.3 ? clamp(obs.hs / modelAtObs, 0.6, 1.5) : null;
  const liveHs = isNum(cons.hs[nowI]) ? cons.hs[nowI] * (ratio ?? 1) : null;
  const liveTp = cons.tp[nowI];
  const liveDir = cons.dir[nowI];
  const liveSi = sizeIndex(liveHs, liveTp, liveDir, cfg);
  const liveTow = liveSi == null || cond[nowI] == null ? null : 100 * ramp(liveSi, sc.tow_in.si_zero, sc.tow_in.si_full) * cond[nowI];
  const live = {
    t: now, basis: ratio != null ? 'buoy' : 'model',
    hs: round(liveHs, 1), tp: round(liveTp, 0), dir: round(liveDir, 0),
    obs: obs ? { t: obs.t, hs: obs.hs, hmax: obs.hmax ?? null, tp: round(obs.tp, 0), dir: round(obs.dir, 0), modelHs: round(modelAtObs, 1), ratio: round(ratio, 2) } : null,
    face: liveSi == null ? null : round(cfg.swell.size_index.face_k * liveSi, 0),
    tier: swellTier(liveHs, liveTp, liveDir, liveSi, cfg),
    modelHs: round(cons.hs[nowI], 1), modelTp: round(cons.tp[nowI], 0), modelDir: round(cons.dir[nowI], 0),
    wind: round(wind.speed[nowI], 0), gust: round(wind.gust[nowI], 0), windDir: round(wind.dir[nowI], 0), windSector: windSec[nowI],
    tideLevel: tideLevel[nowI], tideRising: tideRising[nowI], daylight: fDay[nowI] > 0,
    towin: round(liveTow, 0),
    on: liveTow != null && liveTow >= cfg.alerts.live_now.tow_in_min,
  };

  // --- buoy history kept across runs so observed-vs-forecast can be drawn
  // entries without a `src` predate the distance limit and may come from a buoy 285 km away: dropped
  const fresh = b ? b.obs.map((o) => ({ t: o.t, hs: o.hs, tp: o.tp ?? null, dir: o.dir ?? null, hmax: o.hmax ?? null, src: b.source })) : [];
  const freshT = new Set(fresh.map((o) => o.t));
  const hist = [...buoyHistory.filter((h) => h.src && !freshT.has(h.t)), ...fresh];
  const keep = hist.filter((h) => h.t >= gridStart).sort((x, y) => x.t - y.t);

  const src = cfg.sources;
  return {
    generatedAt: now,
    today,
    trip: cfg.trip,
    site: cfg.site,
    grid: { t0: gridStart, step: 3600, n },
    models: models.map((m) => ({
      id: m.id, label: m.label, gridLat: m.gridLat, gridLon: m.gridLon, runInit: m.runInit, tpBasis: m.tpBasis, tpEst: m.tpEst, lastValid: m.lastValid,
      hs: r2(m.hs), tp: r1(m.tp), dir: r0(m.dir), towin: r0(m.towin),
      swellHs: m.swellHs ? r2(m.swellHs) : null, swellTp: m.swellTp ? r1(m.swellTp) : null, swellDir: m.swellDir ? r0(m.swellDir) : null,
    })),
    consensus: { hs: r2(cons.hs), hsMin: r2(cons.hsMin), hsMax: r2(cons.hsMax), tp: r1(cons.tp), dir: r0(cons.dir), face: r1(cons.face), towin: r0(cons.towin), n: cons.n },
    wind: { speed: r1(wind.speed), gust: r1(wind.gust), dir: r0(wind.dir), factor: r2(fWind), sector: windSec, vis: r0(wind.vis) },
    tide: { datum: tide.datum, t0: tide.t0, step: tide.stepSec, levels: tide.levels, extremes: tide.extremes.filter((e) => e.t >= gridStart && e.t <= gridEnd), hourly: tideLevel },
    sun,
    days, blocks, live,
    buoy: { ok: !!b, label: b?.label ?? null, station: b?.station ?? null, distKm: b?.distKm ?? null, page: b?.page ?? null, error: raw.buoy?.error ?? null, attempts: raw.buoy?.attempts ?? [], history: keep },
    sources: {
      marine: { ok: !!raw.marine?.ok, fetchedAt: raw.marine?.fetchedAt ?? null, error: raw.marine?.error ?? null, tried: raw.marine?.tried ?? [], docs: src.marine.docs },
      wind: { ok: !!w, fetchedAt: raw.wind?.fetchedAt ?? null, error: raw.wind?.error ?? null, cell: w?.cell ?? null, lastValid: lastValid(wind.speed, grid), docs: src.wind.docs },
      buoy: { ok: !!b, fetchedAt: raw.buoy?.fetchedAt ?? null, latest: obs?.t ?? null, error: raw.buoy?.error ?? null },
      tide: { ok: true, computedAt: now, station: src.tide.station, note: src.tide.source },
      sun: { ok: true, computedAt: now, note: 'SunCalc at the Fort' },
    },
    thresholds: {
      big: cfg.swell.tiers.big, xxl: cfg.swell.tiers.xxl, faceK: cfg.swell.size_index.face_k, faceKRange: cfg.swell.size_index.face_k_range,
      dirOptimal: cfg.swell.direction_weight.optimal, stormHs: cfg.swell.storm_flag_hs_m,
      towinLikely: sc.tow_in.likely_min, towinPossible: sc.tow_in.possible_min, lowSkillDays: cfg.blocks.skill.low_skill_after_days,
      periodMin: cfg.swell.period_weight.min_s, periodFull: cfg.swell.period_weight.full_s,
      // stay-score landmarks the page draws on its 0-100 scale
      bookMin: cfg.blocks.call.book_min, leanMin: cfg.blocks.call.lean_min, typicalDay: cfg.blocks.prior.day_score,
    },
    links: cfg.links,
    fort: cfg.fort,
  };
}

// ------------------------------------------------------------------ block ranking
/**
 * Rank every 3-4 day stay. Each day's forecast score is shrunk toward a climatological prior by forecast skill
 * at that lead time; the band widens with model disagreement and with lead time; ranking penalises the band.
 */
export function rankBlocks(days, cfg) {
  const B = cfg.blocks;
  const byDate = Object.fromEntries(days.map((d) => [d.date, d]));
  const tripDates = dateRange(cfg.trip.arrive, cfg.trip.leave);
  const dayView = (date) => {
    const d = byDate[date];
    const has = d && d.score != null && d.nModels > 0;
    // weight on the forecast = skill at this lead time x how well the models agree with each other
    const sdModel = !has ? 0 : Math.max(B.min_model_sd, d.nModels > 1 ? d.scoreSd ?? 0 : B.single_model_sd);
    const agreement = 1 / (1 + (sdModel / B.agreement_sd_ref) ** 2);
    const w = has ? interp(B.skill.anchors, Math.max(0, d.lead)) * agreement : 0;
    const exp = w * (has ? d.score : 0) + (1 - w) * B.prior.day_score;
    const sd = Math.sqrt((w * sdModel) ** 2 + ((1 - w) * B.prior.day_sd) ** 2);
    return { date, exp, sd, w, has, tier: d?.tier ?? null, nModels: d?.nModels ?? 0, lead: d?.lead ?? daysBetween(days[0]?.date ?? date, date), lowSkill: d ? d.lowSkill : true, raw: d?.score ?? null, agree: d?.agree ?? 0 };
  };
  const blocks = [];
  for (const len of cfg.trip.block_lengths_days) {
    for (let k = 0; k + len <= tripDates.length; k++) {
      const ds = tripDates.slice(k, k + len).map(dayView);
      const sorted = [...ds].sort((a, b) => b.exp - a.exp);
      let score = 0, band = 0, wsum = 0;
      B.day_weights.forEach((wt, j) => { if (sorted[j]) { score += wt * sorted[j].exp; band += wt * sorted[j].sd; wsum += wt; } });
      score /= wsum; band /= wsum;
      blocks.push({
        start: ds[0].date, end: ds[len - 1].date, len,
        score: round(score, 1), lo: round(clamp(score - band, 0, 100), 1), hi: round(clamp(score + band, 0, 100), 1), band: round(band, 1),
        rankScore: round(score - B.risk_aversion * band, 3),
        bestDay: sorted[0].date,
        lowSkillDays: ds.filter((d) => d.lowSkill).length,
        noForecastDays: ds.filter((d) => !d.has).length,
        bigDays: ds.filter((d) => d.tier === 'BIG' || d.tier === 'XXL').length,
        days: ds.map((d) => ({ date: d.date, tier: d.tier, exp: round(d.exp, 1), raw: d.raw, nModels: d.nModels, agree: d.agree, lead: d.lead, lowSkill: d.lowSkill, has: d.has, weight: round(d.w, 2) })),
      });
    }
  }
  blocks.sort((a, b) => b.rankScore - a.rankScore);
  blocks.forEach((b, i) => (b.rank = i + 1));
  // top-N cards: skip stays that are mostly the same days as one already shown
  const top = [];
  for (const b of blocks) {
    const set = new Set(b.days.map((d) => d.date));
    const clash = top.some((t) => t.days.filter((d) => set.has(d.date)).length > cfg.blocks.max_overlap_days);
    if (!clash) top.push(b);
    if (top.length >= B.top_n) break;
  }
  return { all: blocks, top: top.map((b) => b.rank), call: bookingCall(blocks, days, cfg) };
}

/** One-line recommendation: book, lean, or hold. */
function bookingCall(blocks, days, cfg) {
  const C = cfg.blocks.call;
  const top = blocks[0];
  if (!top) return { level: 'hold', text: 'No forecast available.' };
  const label = `${fmtDay(top.start)} → ${fmtDay(top.end)}`;
  const best = days.find((d) => d.date === top.bestDay);
  const tripDays = days.filter((d) => d.inTrip);
  const seen = tripDays.filter((d) => d.nModels > 0);
  const horizon = seen.length ? seen[seen.length - 1].date : null;
  const unseen = tripDays.length - seen.length;
  // plain-language sentences: the page shows BOOK / LEAN / HOLD as a label in front of them
  const bestTxt = best?.tier && best.tier !== 'NO-GO' ? `A ${best.tier} day is forecast for ${fmtDay(best.date)}: ${best.agree} of ${best.nModels} forecasts agree, ${best.lead} day${best.lead === 1 ? '' : 's'} out` : null;
  const far = best && best.lead > cfg.blocks.skill.low_skill_after_days ? ' That is more than a week away, so expect it to move.' : '';
  const range = `Score ${top.score} of 100, likely range ${top.lo}–${top.hi}.`;
  if (top.score >= C.book_min && bestTxt) return { level: 'book', block: top.rank, text: `Book ${label}. ${bestTxt}. ${range}${far}` };
  if (top.score >= C.lean_min && bestTxt) return { level: 'lean', block: top.rank, text: `${label} looks best so far, but it is not firm enough to lock in. ${bestTxt}. ${range}${far}` };
  const anyBig = seen.some((d) => d.tier === 'BIG' || d.tier === 'XXL');
  return {
    level: 'hold', block: top.rank,
    text: `Don't book yet. ${anyBig ? 'A big day shows up, but the wind is wrong or the forecasts disagree.' : `No big-wave day is forecast for ${fmtDay(cfg.trip.arrive)}${horizon ? ` → ${fmtDay(horizon)}` : ''}.`}${unseen ? ` The last ${unseen} day${unseen > 1 ? 's' : ''} of your window ${unseen > 1 ? 'are' : 'is'} too far out to forecast, so later stays are ranked only on what is typical for the season.` : ''}`,
  };
}

// ------------------------------------------------------------------ text helpers shared with alerts
export function describeDay(d) {
  if (!d || !d.ref) return 'no forecast yet';
  const r = d.ref;
  const ft = (m) => Math.round(m * 3.28084);
  const kt = (k) => Math.round(k * 0.539957);
  const swell = `${r.hs} m (${ft(r.hs)} ft) @ ${r.tp} s ${compass(r.dir)}`;
  const wind = isNum(r.wind) ? `wind ${compass(r.windDir)} ${r.wind} km/h (${kt(r.wind)} kt)` : 'wind n/a';
  return `${swell}, ${wind}`;
}
