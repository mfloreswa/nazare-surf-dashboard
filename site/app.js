// Nazaré dashboard front end. Reads data/latest.json (built hourly by GitHub Actions) and renders it.
// No dependencies; charts are hand-drawn SVG on one shared hourly timeline. All times are Europe/Lisbon.

const TZ = 'Europe/Lisbon';
const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- tiny DOM helpers (textContent only)
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}
function sv(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) { if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); }
  if (text != null) e.textContent = text;
  return e;
}
const clear = (node) => { while (node.firstChild) node.firstChild.remove(); return node; };

// ---------------------------------------------------------------- formatting
const fT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fDT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fISO = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const hm = (t) => fT.format(new Date(t * 1000));
const dt = (t) => fDT.format(new Date(t * 1000)).replace(',', '');
const dateOf = (t) => fISO.format(new Date(t * 1000));
const noon = (ds) => new Date(ds + 'T12:00:00Z');
const dlabel = (ds) => fDay.format(noon(ds)).replace(',', '');
const wd = (ds) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(noon(ds));
const dnum = (ds) => String(noon(ds).getUTCDate());
const mon = (ds) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(noon(ds));
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const ft = (m) => Math.round(m * 3.28084);
const kt = (k) => Math.round(k * 0.539957);
const mft = (m, dp = 1) => (isNum(m) ? `${m.toFixed(dp)} m (${ft(m)} ft)` : '–');
const kk = (v) => (isNum(v) ? `${Math.round(v)} km/h (${kt(v)} kt)` : '–');
const PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (d) => (isNum(d) ? PTS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16] : '–');
const dirTxt = (d) => (isNum(d) ? `${compass(d)} ${Math.round(d)}°` : '–');
function ago(t, now) {
  const m = Math.round((now - t) / 60);
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

// ---------------------------------------------------------------- state
const S = { d: null, day: null, block: null, range: 'all', hover: null, table: false };
const MODEL_VARS = { ecmwf_wam025: '--s1', ncep_gfswave025: '--s2', meteofrance_wave: '--s3' };
let modelColor = {};

const idx = (t) => Math.round((t - S.d.grid.t0) / 3600);
const tAt = (i) => S.d.grid.t0 + i * 3600;
const dayOf = (date) => S.d.days.find((x) => x.date === date);
const blockOf = (rank) => S.d.blocks.all.find((b) => b.rank === rank);

async function load(first) {
  try {
    const res = await fetch(`data/latest.json?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    S.d = await res.json();
  } catch (e) {
    if (first) $('asof').textContent = `Could not load data (${e.message}). The hourly job may not have run yet.`;
    return;
  }
  const d = S.d;
  const free = ['--s1', '--s2', '--s3'].filter((v) => !d.models.some((m) => MODEL_VARS[m.id] === v));
  modelColor = Object.fromEntries(d.models.map((m) => [m.id, MODEL_VARS[m.id] ?? free.shift() ?? '--ink-2']));
  if (first || !dayOf(S.day)) {
    S.block = d.blocks.top[0] ?? null;
    const today = dayOf(d.today);
    const best = blockOf(S.block);
    const bestDay = best && dayOf(best.bestDay);
    S.day = today?.inTrip ? d.today : bestDay?.tier ? bestDay.date : (d.days.find((x) => x.inTrip && x.tier)?.date ?? d.today);
  }
  renderAll();
}

function renderAll() {
  renderHeader(); renderBlocks(); renderVerdict(); renderLive(); renderCharts(); renderLinks(); renderFooter();
}

// ---------------------------------------------------------------- header
function renderHeader() {
  const d = S.d;
  const now = Date.now() / 1000;
  $('asof').textContent = `Updated ${dt(d.generatedAt)} Lisbon (${ago(d.generatedAt, now)}) · trip ${dlabel(d.trip.arrive)} → ${dlabel(d.trip.leave)}`;
  const banner = $('banner');
  const msgs = [];
  if (now - d.generatedAt > 3 * 3600) msgs.push(`Data is ${ago(d.generatedAt, now).replace(' ago', '')} old: the hourly job is late or failing.`);
  if (!d.models.length) msgs.push('No wave model data is available right now.');
  if (d.sources.marine.stale) msgs.push('Wave models: last fetch failed, showing the previous payload.');
  if (d.sources.wind.stale || !d.sources.wind.ok) msgs.push('Wind: source unavailable, scores ignore wind until it returns.');
  banner.hidden = !msgs.length;
  banner.textContent = msgs.join(' ');
  const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
  $('theme').textContent = dark ? '☀' : '☾';
}

// ---------------------------------------------------------------- block picker
function selectDay(date, { range } = {}) {
  if (!dayOf(date)) return;
  S.day = date;
  if (range) S.range = range;
  S.hover = null;
  renderBlocks(); renderVerdict(); renderCharts();
}
function selectBlock(rank) {
  const b = blockOf(rank);
  if (!b) return;
  S.block = rank;
  const best = dayOf(b.bestDay);
  S.day = best?.tier ? b.bestDay : (b.days.find((x) => x.has)?.date ?? b.start);
  S.range = 'block';
  S.hover = null;
  renderBlocks(); renderVerdict(); renderCharts();
}

function renderBlocks() {
  const d = S.d;
  const call = $('call');
  call.dataset.level = d.blocks.call.level;
  clear(call).append(el('b', { text: { book: 'BOOK · ', lean: 'LEAN · ', hold: 'HOLD · ' }[d.blocks.call.level] ?? '' }), d.blocks.call.text.replace(/^(Book|Lean|Hold):?\s*/, ''));

  const cards = clear($('blockcards'));
  d.blocks.top.forEach((rank, i) => {
    const b = blockOf(rank);
    const flags = [];
    if (b.noForecastDays) flags.push(`${b.noForecastDays}/${b.len} days beyond forecast`);
    else if (b.lowSkillDays) flags.push(`${b.lowSkillDays}/${b.len} days >7 d out`);
    if (b.bigDays) flags.push(`${b.bigDays} BIG+ day${b.bigDays > 1 ? 's' : ''}`);
    cards.append(el('button', { class: 'bcard', type: 'button', 'aria-pressed': String(S.block === rank), onclick: () => selectBlock(rank), 'aria-label': `Block ${i + 1}: ${dlabel(b.start)} to ${dlabel(b.end)}, score ${b.score}, band ${b.lo} to ${b.hi}` },
      el('span', { class: 'rk', text: `#${i + 1} · ${b.len} days` }),
      el('span', { class: 'dates', text: `${dnum(b.start)} ${mon(b.start)} → ${dnum(b.end)} ${mon(b.end)}` }),
      el('span', { class: 'score' }, String(Math.round(b.score)), el('small', { text: '/100' })),
      el('span', { class: 'bandbar', title: `confidence band ${b.lo}–${b.hi}` }, el('i', { style: `left:${b.lo}%;width:${Math.max(2, b.hi - b.lo)}%` }), el('b', { style: `left:${b.score}%` })),
      el('span', { class: 'band', text: `band ${Math.round(b.lo)}–${Math.round(b.hi)}` }),
      el('span', { class: 'minidays' }, b.days.map((x) => el('span', { 'data-tier': x.tier ?? '', 'data-has': x.has ? '1' : '0', title: `${dlabel(x.date)}: ${x.has ? x.tier : 'no forecast yet'}` }))),
      el('span', { class: 'flags', text: flags.join(' · ') || 'inside 7 days' }),
    ));
  });

  // day strip: today -> end of trip
  const strip = clear($('daystrip'));
  const days = d.days.filter((x) => x.date >= d.today);
  let seenTrip = false;
  for (const x of days) {
    const firstTrip = x.inTrip && !seenTrip && days[0] !== x;
    if (x.inTrip) seenTrip = true;
    const tierTxt = !x.tier ? '?' : x.tier === 'NO-GO' ? '–' : x.tier;
    strip.append(el('button', {
      class: `chip${firstTrip ? ' sep' : ''}`, type: 'button', role: 'option', 'aria-selected': String(S.day === x.date),
      'data-tier': x.tier ?? '', 'data-trip': x.inTrip ? '1' : '0', 'data-low': x.lowSkill ? '1' : '0',
      'aria-label': `${dlabel(x.date)}: ${x.tier ?? 'no forecast yet'}${x.score != null ? `, score ${Math.round(x.score)}` : ''}${x.lowSkill ? ', low skill' : ''}`,
      onclick: () => selectDay(x.date, { range: 'day' }),
    }, el('span', { class: 'wd', text: wd(x.date) }), el('span', { class: 'dn', text: dnum(x.date) }), el('span', { class: 'tr', text: tierTxt }), el('span', { class: 'sc', text: x.score != null ? String(Math.round(x.score)) : '·' })));
  }
  const sel = strip.querySelector('[aria-selected="true"]');
  if (sel) strip.scrollLeft = Math.max(0, sel.offsetLeft - strip.clientWidth / 2 + 22);

  clear($('striplegend')).append(
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--t2)' }), 'BIG'),
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--t3)' }), 'XXL'),
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:none;border:1px dashed var(--ink-3)' }), '>7 d out'),
    el('span', { class: 'key', text: '? = no forecast yet · number = day score' }),
  );
  $('skillnote').textContent = `Forecasts more than ~${d.thresholds.lowSkillDays} days out have low skill: read those days as a hint, not a plan. Scores are pulled toward a climatological prior as lead time grows and as the models disagree; "?" days are beyond every model and score on the prior alone.`;

  const tb = clear($('blocktable'));
  tb.append(el('tr', {}, ['#', 'Stay', 'Days', 'Score', 'Band', 'Best day', '>7 d', 'No fcst'].map((h) => el('th', { text: h }))));
  for (const b of d.blocks.all) {
    tb.append(el('tr', { class: 'rowbtn', onclick: () => selectBlock(b.rank) },
      el('td', { text: String(b.rank) }), el('td', { text: `${dlabel(b.start)} → ${dlabel(b.end)}` }), el('td', { text: String(b.len) }),
      el('td', { text: b.score.toFixed(1) }), el('td', { text: `${b.lo.toFixed(0)}–${b.hi.toFixed(0)}` }), el('td', { text: dlabel(b.bestDay) }),
      el('td', { text: String(b.lowSkillDays) }), el('td', { text: String(b.noForecastDays) })));
  }
}

// ---------------------------------------------------------------- selected-day verdict
function tidePhrase(p, rising) {
  if (!isNum(p)) return '';
  const lvl = p < 0.2 ? 'low' : p < 0.4 ? 'low-mid' : p < 0.65 ? 'mid' : p < 0.85 ? 'mid-high' : 'high';
  return `${lvl} tide, ${rising ? 'rising' : 'falling'}`;
}
function kv(label, value, sub, wide) {
  return el('div', { class: `kv${wide ? ' wide' : ''}` }, el('div', { class: 'lbl', text: label }), el('div', { class: 'val', text: value }), sub ? el('div', { class: 'sub', text: sub }) : null);
}

function renderVerdict() {
  const d = S.d;
  const x = dayOf(S.day);
  const body = clear($('verdictbody'));
  if (!x) return;
  const th = d.thresholds;
  $('verdictday').textContent = `${dlabel(x.date)} · ${x.lead === 0 ? 'today' : x.lead > 0 ? `${x.lead} d out` : `${-x.lead} d ago`}${x.inTrip ? '' : ' · outside trip'}`;
  const s = x.sun;
  const golden = `${hm(s.sunrise)}–${hm(s.goldenAmEnd)} and ${hm(s.goldenPmStart)}–${hm(s.sunset)}`;
  const r = x.ref;

  let winVal, winWhy;
  if (!x.tier) {
    winVal = 'No forecast yet';
    winWhy = `Beyond every model's horizon (${x.lead} d out). Tide and light below are exact; swell and wind will appear as the date comes into range.`;
  } else if (x.window) {
    winVal = x.window.label;
    winWhy = `Peak near ${hm(x.window.peakHour)}${r ? ` · ${tidePhrase(r.tideP, r.tideRising)}` : ''}${r?.light ? ` · ${r.light.kind}` : ''}`;
  } else {
    winVal = 'No session expected';
    const why = x.tier === 'NO-GO'
      ? (r ? `Swell under the tow-in line (${r.hs} m @ ${r.tp} s ${compass(r.dir)}).` : 'Swell under the tow-in line.')
      : r && r.windFactor <= 0.35 ? `Big enough, but wind kills it: ${compass(r.windDir)} ${kk(r.wind)}.`
      : r && isNum(r.vis) && r.vis < 5000 ? 'Big enough, but visibility is poor.' : 'Conditions do not line up in daylight.';
    winWhy = `${why} For photos anyway: golden hour ${golden}.`;
  }
  const level = !isNum(x.towin) ? 'unlikely' : x.towin >= th.towinLikely ? 'likely' : x.towin >= th.towinPossible ? 'possible' : 'unlikely';

  body.append(
    el('div', { class: 'vtop' },
      el('div', { class: 'tier', 'data-tier': x.tier ?? '' }, x.tier ?? '?', el('small', { text: x.tier ? `${x.agree}/${x.nModels} models` : 'no data' })),
      el('div', { class: 'window' }, el('div', { class: 'lbl', text: x.window && isNum(x.towin) && x.towin < th.towinPossible ? 'Best bet, if you go anyway' : 'Be at the Fort' }), el('div', { class: 'val', text: winVal }), el('div', { class: 'why', text: winWhy }))),
    el('div', { class: 'meter' },
      el('div', { class: 'row' }, el('span', { text: `Tow-in likelihood · ${level}` }), el('b', { text: isNum(x.towin) ? `${x.towin}%` : '–' })),
      el('div', { class: 'track', 'data-level': level, role: 'img', 'aria-label': `Tow-in likelihood ${x.towin ?? 0} percent` }, el('i', { style: `width:${x.towin ?? 0}%` }))),
  );
  if (x.storm) body.append(el('div', { class: 'flag', text: `Storm-scale sea (models reach ${th.stormHs} m+). Swell this big usually arrives with its own wind: sessions are doubtful, and the Fort road can close. Check IPMA warnings.` }));

  const tides = x.tides.map((e) => `${e.type === 'high' ? 'H' : 'L'} ${hm(e.t)} ${e.h.toFixed(1)}`).join(' · ');
  const grid = el('div', { class: 'kvs' });
  if (r) {
    grid.append(
      kv(x.window ? 'Swell at peak' : 'Swell (biggest daylight hour)', `${mft(r.hs)} @ ${r.tp} s`, `${dirTxt(r.dir)} · models ${r.hsMin}–${r.hsMax} m`),
      kv('Est. largest faces', isNum(r.face) && r.face >= 3 ? `~${r.face} m (${ft(r.face)} ft)` : 'small', `rough: ±25% (index ${r.si}; BIG ≥ ${th.big.si_min}, XXL ≥ ${th.xxl.si_min})`),
      kv('Wind', isNum(r.wind) ? `${compass(r.windDir)} ${kk(r.wind)}` : '–', isNum(r.gust) ? `gusts ${kk(r.gust)} · ${r.windSector ?? ''}` : (r.windSector ?? '')),
      kv('Confidence', `${x.lead} d out · ${x.agree}/${x.nModels} agree`, x.lowSkill ? 'low skill beyond ~7 days' : x.scoreSd != null ? `model spread ±${x.scoreSd} pts on score ${x.score}` : `score ${x.score ?? '–'}`),
    );
  }
  grid.append(
    kv(`Tide (m above ${d.tide.datum})`, tides || '–', r ? tidePhrase(r.tideP, r.tideRising) + ' at that hour' : '', true),
    kv('Light', `Sunrise ${hm(s.sunrise)} · sunset ${hm(s.sunset)}`, `golden hour ${golden}${r?.light ? ` · ${r.light.kind} (sun ${r.light.bearing}°, ${r.light.elevation}° up)` : ''}`, true),
  );
  body.append(grid, el('p', { class: 'note', text: `Fort: ${d.fort.hours}. ${d.fort.note}` }));
}

// ---------------------------------------------------------------- right now
function renderLive() {
  const d = S.d, L = d.live;
  const body = clear($('livebody'));
  $('livetime').textContent = `as of ${dt(L.t)}`;
  const state = L.on ? 'ON: teams likely out' : !L.daylight ? 'Dark: nobody out' : isNum(L.towin) && L.towin >= d.thresholds.towinPossible ? 'Possible' : 'Not on';
  body.append(el('div', { class: 'status', 'data-on': L.on ? '1' : '0' }, el('i'), `Surfers-out signal ${isNum(L.towin) ? L.towin : 0}% · ${state}`));
  const g = el('div', { class: 'livegrid', style: 'margin-top:8px' });
  if (d.buoy.ok && L.obs) {
    const o = L.obs;
    const pct = isNum(o.ratio) ? Math.round((o.ratio - 1) * 100) : null;
    g.append(
      kv(`Buoy observed · ${hm(o.t)}`, mft(o.hs), `${d.buoy.station}${d.buoy.distKm ? ` · ${d.buoy.distKm} km away` : ''} · ${ago(o.t, d.generatedAt)} · wave height only`),
      kv('Models, same hour', mft(o.modelHs), pct == null ? '' : pct === 0 ? 'buoy matches the models' : `buoy reads ${Math.abs(pct)}% ${pct < 0 ? 'lower' : 'higher'}`),
      kv('Sea now · buoy-corrected', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)} · period and direction from the models`),
      kv('Sea state tier', L.tier ?? '–', isNum(L.face) && L.face >= 3 ? `est. faces ~${L.face} m (${ft(L.face)} ft)` : 'small'));
  } else {
    g.append(
      kv('Model nowcast (not observed)', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)} · est. faces ~${L.face ?? '–'} m`),
      kv('Sea state tier', L.tier ?? '–', 'from the models, current hour'));
  }
  g.append(kv('Wind now', isNum(L.wind) ? `${compass(L.windDir)} ${kk(L.wind)}` : '–', isNum(L.gust) ? `gusts ${kk(L.gust)} · ${L.windSector ?? ''}` : ''), kv('Tide now', isNum(L.tideLevel) ? `${L.tideLevel.toFixed(1)} m ${L.tideRising ? '↑ rising' : '↓ falling'}` : '–', `above ${d.tide.datum}`));
  body.append(g);
  if (!d.buoy.ok) {
    body.append(el('p', { class: 'note' }, 'No live buoy: no keyless feed currently carries a wave buoy off Nazaré (tried ', d.buoy.attempts.map((a) => a.label).join('; ') || 'none', '). The signal above runs on the models’ current hour plus forecast wind. ',
      el('a', { href: 'https://www.hidrografico.pt/boias', target: '_blank', rel: 'noopener', text: 'Instituto Hidrográfico buoy page' }), '.'));
  }
}

// ---------------------------------------------------------------- charts
function rangeDomain() {
  const d = S.d;
  const mid = (ds) => d.sun[ds]?.midnight;
  const end = d.grid.t0 + d.grid.n * 3600;
  if (S.range === 'day' && mid(S.day) != null) return [mid(S.day), mid(S.day) + 86400];
  if (S.range === 'block') { const b = blockOf(S.block); if (b && mid(b.start) != null) return [mid(b.start), mid(b.end) + 86400]; }
  if (S.range === 'trip' && mid(d.trip.arrive) != null) return [mid(d.trip.arrive), end];
  return [Math.max(d.grid.t0, mid(d.today) - 86400), end];
}

function path(xs, ys) {
  let p = '', pen = false;
  for (let i = 0; i < xs.length; i++) {
    if (!isNum(ys[i])) { pen = false; continue; }
    p += `${pen ? 'L' : 'M'}${xs[i].toFixed(1)},${ys[i].toFixed(1)}`;
    pen = true;
  }
  return p;
}
const niceMax = (v, steps) => steps.find((s) => s >= v) ?? Math.ceil(v);
// tide time labels only when each ~6 h tide half-cycle is wide enough to hold one
const dayPxLabel = (spanDays, PW) => PW / spanDays / 4 >= 34;

function renderCharts() {
  const d = S.d, g = d.grid;
  document.querySelectorAll('.btn.seg[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === S.range)));
  const stack = clear($('stack'));
  const W = Math.max(280, $('chartwrap').clientWidth);
  const big = W >= 640;
  const ML = 30, MR = 8;
  const [T0, T1] = rangeDomain();
  const PW = W - ML - MR;
  const x = (t) => ML + ((t - T0) / (T1 - T0)) * PW;
  const i0 = Math.max(0, Math.ceil((T0 - g.t0) / 3600)), i1 = Math.min(g.n - 1, Math.floor((T1 - g.t0) / 3600));
  const I = []; for (let i = i0; i <= i1; i++) I.push(i);
  const X = I.map((i) => x(tAt(i)));
  const spanDays = (T1 - T0) / 86400;
  const sunDays = Object.entries(d.sun).filter(([, s]) => s.midnight + 86400 > T0 && s.midnight < T1);
  const now = d.generatedAt;
  const cx = (t) => Math.min(ML + PW, Math.max(ML, x(t)));
  S.geom = { ML, PW, T0, T1, i0, i1 };

  // shared background: night, golden hour, selected day, midnights, "now"
  const backdrop = (svg, top, bot) => {
    const h = bot - top;
    const rect = (a, b, fill) => { if (b > T0 && a < T1) svg.append(sv('rect', { x: cx(a), y: top, width: Math.max(0, cx(b) - cx(a)), height: h, style: `fill:${fill}` })); };
    for (const [date, s] of sunDays) {
      rect(s.midnight, s.sunrise, 'var(--night)');
      rect(s.sunset, s.midnight + 86400, 'var(--night)');
      rect(s.sunrise, s.goldenAmEnd, 'var(--golden)');
      rect(s.goldenPmStart, s.sunset, 'var(--golden)');
      if (date === S.day && spanDays > 1.5) svg.append(sv('rect', { x: cx(s.midnight), y: top, width: cx(s.midnight + 86400) - cx(s.midnight), height: h, style: 'fill:none;stroke:var(--ink-2);stroke-width:1' }));
      if (s.midnight > T0 && s.midnight < T1) svg.append(sv('line', { x1: x(s.midnight), x2: x(s.midnight), y1: top, y2: bot, style: 'stroke:var(--grid);stroke-width:1' }));
    }
    if (now > T0 && now < T1) svg.append(sv('line', { x1: x(now), x2: x(now), y1: top, y2: bot, style: 'stroke:var(--ink-2);stroke-width:1' }));
  };

  const panel = ({ title, note, h, domain, ticks, tickFmt = (v) => String(v), draw }) => {
    const H = Math.round(h * (W >= 820 ? 1.45 : big ? 1.25 : 1));
    const top = 15, bot = H - 3;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': title });
    const y = (v) => bot - ((v - domain[0]) / (domain[1] - domain[0])) * (bot - top);
    backdrop(svg, top, bot);
    for (const t of ticks) {
      svg.append(sv('line', { x1: ML, x2: ML + PW, y1: y(t), y2: y(t), style: 'stroke:var(--grid);stroke-width:1' }));
      svg.append(sv('text', { x: ML - 4, y: y(t) + 3.5, 'text-anchor': 'end', class: 'tick' }, tickFmt(t)));
    }
    svg.append(sv('text', { x: ML + 2, y: 10, class: 'ptitle' }, title));
    if (note) svg.append(sv('text', { x: ML + PW, y: 10, 'text-anchor': 'end', class: 'ref' }, note));
    draw(svg, y, { top, bot });
    stack.append(svg);
    return svg;
  };
  const line = (svg, ys, color, width = 2, extra = '') => svg.append(sv('path', { d: path(X, ys), style: `fill:none;stroke:${color};stroke-width:${width};stroke-linejoin:round;stroke-linecap:round;${extra}` }));
  const refLine = (svg, yv) => svg.append(sv('line', { x1: ML, x2: ML + PW, y1: yv, y2: yv, style: 'stroke:var(--ink-2);stroke-width:1.5;stroke-dasharray:6 4' }));

  // 0. tow-in strip
  {
    const H = 44, top = 15, sh = 14;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': 'Tow-in likelihood by hour' });
    backdrop(svg, top, top + sh);
    svg.append(sv('text', { x: ML + 2, y: 10, class: 'ptitle' }, 'Tow-in likelihood · best window'));
    const bw = Math.max(1, PW / ((T1 - T0) / 3600));
    for (const i of I) {
      const v = d.consensus.towin[i];
      if (!isNum(v) || v < 10) continue;
      const fill = v >= d.thresholds.towinLikely ? 'var(--t3)' : v >= d.thresholds.towinPossible ? 'var(--t2)' : 'var(--t1)';
      svg.append(sv('rect', { x: x(tAt(i)), y: top, width: Math.max(1, bw - (bw > 5 ? 1 : 0)), height: sh, rx: bw > 6 ? 2 : 0, style: `fill:${fill}` }));
    }
    for (const day of d.days) if (day.window && day.window.end > T0 && day.window.start < T1) svg.append(sv('line', { x1: cx(day.window.start), x2: Math.max(cx(day.window.start) + 3, cx(day.window.end)), y1: top + sh + 3.5, y2: top + sh + 3.5, style: 'stroke:var(--ink);stroke-width:2.5;stroke-linecap:round' }));
    // markers on their own row so they never collide with the title or the strip
    const marks = [];
    const tripStart = d.sun[d.trip.arrive]?.midnight;
    if (now > T0 && now < T1) marks.push([x(now), 'now']);
    if (tripStart > T0 && tripStart < T1) marks.push([x(tripStart), 'trip starts']);
    let lastEnd = -1e9;
    for (const [mx, label] of marks.sort((a, b) => a[0] - b[0])) {
      const tx = Math.max(mx + 3, lastEnd + 8);
      if (tx > W - 50) continue;
      svg.append(sv('line', { x1: mx, x2: mx, y1: top + sh, y2: H - 2, style: 'stroke:var(--ink-2);stroke-width:1' }));
      svg.append(sv('text', { x: tx, y: H - 2, class: 'ref' }, label));
      lastEnd = tx + label.length * 5.4;
    }
    stack.append(svg);
  }

  // 1. wave height: models, spread band, buoy
  const hsVals = I.flatMap((i) => [d.consensus.hsMax[i], ...d.models.map((m) => m.hs[i])]).filter(isNum);
  const hsMax = niceMax(Math.max(4, ...hsVals, ...d.buoy.history.map((o) => o.hs).filter(isNum)), [4, 6, 8, 10, 12, 16, 20]);
  panel({
    title: 'Wave height (m)', note: `╌ BIG needs ≥ ${d.thresholds.big.hs_min_m} m · XXL ≥ ${d.thresholds.xxl.hs_min_m} m`, h: 128, domain: [0, hsMax], ticks: [0, hsMax / 2, hsMax],
    draw: (svg, y) => {
      let up = '', dn = '';
      for (let k = 0; k < I.length; k++) {
        const i = I[k];
        if (d.consensus.n[i] < 2 || !isNum(d.consensus.hsMin[i])) { if (up) { svg.append(sv('path', { d: `M${up}L${dn}Z`, style: 'fill:var(--band)' })); up = dn = ''; } continue; }
        up += `${up ? 'L' : ''}${X[k].toFixed(1)},${y(d.consensus.hsMax[i]).toFixed(1)}`;
        dn = `${X[k].toFixed(1)},${y(d.consensus.hsMin[i]).toFixed(1)}${dn ? 'L' : ''}${dn}`;
      }
      if (up) svg.append(sv('path', { d: `M${up}L${dn}Z`, style: 'fill:var(--band)' }));
      if (d.thresholds.big.hs_min_m < hsMax) refLine(svg, y(d.thresholds.big.hs_min_m));
      if (d.thresholds.xxl.hs_min_m < hsMax) refLine(svg, y(d.thresholds.xxl.hs_min_m));
      for (const m of d.models) line(svg, I.map((i) => (isNum(m.hs[i]) ? y(m.hs[i]) : null)), `var(${modelColor[m.id]})`);
      for (const o of d.buoy.history) if (isNum(o.hs) && o.t >= T0 && o.t <= T1) svg.append(sv('circle', { cx: x(o.t), cy: y(o.hs), r: 4, style: 'fill:var(--ink);stroke:var(--card);stroke-width:2' }));
    },
  });

  // 2. peak period
  const tpVals = I.flatMap((i) => d.models.map((m) => m.tp[i])).filter(isNum);
  const tpMax = niceMax(Math.max(18, ...tpVals), [18, 20, 22, 24, 26]);
  panel({
    title: 'Peak period (s)', note: `╌ canyon works ≥ ${d.thresholds.periodFull} s`, h: 96, domain: [6, tpMax], ticks: [6, 12, tpMax],
    draw: (svg, y) => {
      refLine(svg, y(d.thresholds.periodFull));
      for (const m of d.models) line(svg, I.map((i) => (isNum(m.tp[i]) ? y(Math.max(6, m.tp[i])) : null)), `var(${modelColor[m.id]})`);
      for (const o of d.buoy.history) if (isNum(o.tp) && o.t >= T0 && o.t <= T1) svg.append(sv('circle', { cx: x(o.t), cy: y(Math.max(6, Math.min(tpMax, o.tp))), r: 4, style: 'fill:var(--ink);stroke:var(--card);stroke-width:2' }));
    },
  });

  // 3. direction, with the canyon-focus band
  const dirDom = [225, 360];
  const dirY = (v) => (v < 135 ? 360 : Math.min(360, Math.max(225, v)));
  panel({
    title: 'Direction (from)', note: `▒ canyon focus ${d.thresholds.dirOptimal[0]}–${d.thresholds.dirOptimal[1]}°`, h: 86, domain: dirDom, ticks: [270, 315, 360], tickFmt: (v) => ({ 270: 'W', 315: 'NW', 360: 'N' }[v]),
    draw: (svg, y) => {
      const [a, b] = d.thresholds.dirOptimal;
      svg.append(sv('rect', { x: ML, y: y(b), width: PW, height: y(a) - y(b), style: 'fill:var(--focus)' }));
      for (const m of d.models) line(svg, I.map((i) => (isNum(m.dir[i]) ? y(dirY(m.dir[i])) : null)), `var(${modelColor[m.id]})`);
    },
  });

  // 4. wind
  const wVals = I.flatMap((i) => [d.wind.speed[i], d.wind.gust[i]]).filter(isNum);
  const wMax = niceMax(Math.max(40, ...wVals), [40, 60, 80, 100, 120, 160]);
  panel({
    title: 'Wind (km/h)', note: PW < 480 ? 'shade = gusts · arrows = toward' : 'line = speed · shade = gusts · arrows = blowing toward', h: 108, domain: [0, wMax], ticks: [0, wMax / 2, wMax],
    draw: (svg, y, { top, bot }) => {
      const gy = I.map((i) => (isNum(d.wind.gust[i]) ? y(d.wind.gust[i]) : null));
      const sy = I.map((i) => (isNum(d.wind.speed[i]) ? y(d.wind.speed[i]) : null));
      const ok = I.map((_, k) => isNum(gy[k]) && isNum(sy[k]));
      let a = '', b = '';
      for (let k = 0; k < I.length; k++) {
        if (!ok[k]) { if (a) { svg.append(sv('path', { d: `M${a}L${b}Z`, style: 'fill:var(--wind);opacity:0.16' })); a = b = ''; } continue; }
        a += `${a ? 'L' : ''}${X[k].toFixed(1)},${gy[k].toFixed(1)}`;
        b = `${X[k].toFixed(1)},${sy[k].toFixed(1)}${b ? 'L' : ''}${b}`;
      }
      if (a) svg.append(sv('path', { d: `M${a}L${b}Z`, style: 'fill:var(--wind);opacity:0.16' }));
      line(svg, gy, 'var(--wind)', 1, 'opacity:0.55');
      line(svg, sy, 'var(--wind)');
      // arrows point the way the wind blows; drawn along the top edge
      const every = Math.max(1, Math.ceil(((T1 - T0) / 3600) / (PW / 22)));
      for (let k = 0; k < I.length; k++) {
        const i = I[k];
        if ((i - i0) % every || !isNum(d.wind.dir[i])) continue;
        const off = d.wind.sector[i] === 'offshore' || d.wind.sector[i] === 'calm';
        svg.append(sv('path', { d: 'M0,-5L3.2,4L0,2L-3.2,4Z', transform: `translate(${X[k].toFixed(1)},${top + 9}) rotate(${(d.wind.dir[i] + 180) % 360})`, style: `fill:${off ? 'var(--ink)' : 'var(--ink-3)'}` }));
      }
    },
  });

  // 5. tide
  const tl = d.tide;
  const tHi = Math.max(...tl.levels);
  panel({
    title: `Tide (m above ${tl.datum})`, h: 96, domain: [-0.9, tHi + 0.9], ticks: tHi + 0.9 >= 4 ? [0, 2, 4] : [0, 2],
    draw: (svg, y, { bot }) => {
      const a = Math.max(0, Math.floor((T0 - tl.t0) / tl.step)), b = Math.min(tl.levels.length - 1, Math.ceil((T1 - tl.t0) / tl.step));
      let p = '';
      for (let k = a; k <= b; k++) p += `${p ? 'L' : 'M'}${cx(tl.t0 + k * tl.step).toFixed(1)},${y(tl.levels[k]).toFixed(1)}`;
      if (!p) return;
      svg.append(sv('path', { d: `${p}L${cx(tl.t0 + b * tl.step).toFixed(1)},${bot}L${cx(tl.t0 + a * tl.step).toFixed(1)},${bot}Z`, style: 'fill:var(--tide);opacity:0.12' }));
      svg.append(sv('path', { d: p, style: 'fill:none;stroke:var(--tide);stroke-width:2;stroke-linejoin:round' }));
      if (spanDays <= 4.5) for (const e of tl.extremes) if (e.t > T0 + 1800 && e.t < T1 - 1800) {
        svg.append(sv('circle', { cx: x(e.t), cy: y(e.h), r: 3, style: 'fill:var(--tide);stroke:var(--card);stroke-width:2' }));
        const lab = spanDays <= 1.5 ? `${hm(e.t)} ${e.h.toFixed(1)}` : dayPxLabel(spanDays, PW) ? hm(e.t) : '';
        if (lab) svg.append(sv('text', { x: Math.min(ML + PW - 26, Math.max(ML + 26, x(e.t))), y: e.type === 'high' ? y(e.h) - 6 : y(e.h) + 13, 'text-anchor': 'middle', class: 'ann' }, lab));
      }
    },
  });

  // x axis
  {
    const svg = sv('svg', { viewBox: `0 0 ${W} 18`, height: 18, 'aria-hidden': 'true' });
    if (spanDays <= 1.5) {
      for (let t = T0; t <= T1; t += 3 * 3600) svg.append(sv('text', { x: x(t), y: 12, 'text-anchor': t === T0 ? 'start' : t >= T1 ? 'end' : 'middle', class: 'xlab' }, PW < 480 ? (t >= T1 ? '24h' : hm(t).slice(0, 2)) : t >= T1 ? '24:00' : hm(t)));
    } else {
      const dayPx = PW / spanDays;
      const step = Math.max(1, Math.ceil(34 / dayPx));
      let lastMon = null;
      sunDays.forEach(([date, s], k) => {
        if (k % step || s.midnight + 43200 < T0 || s.midnight + 43200 > T1) return;
        const newMon = mon(date) !== lastMon;
        const lab = dayPx * step >= 58 ? `${wd(date)} ${dnum(date)}${newMon && dayPx * step >= 80 ? ` ${mon(date)}` : ''}` : newMon ? `${dnum(date)} ${mon(date)}` : dnum(date);
        lastMon = mon(date);
        svg.append(sv('text', { x: x(s.midnight + 43200), y: 12, 'text-anchor': 'middle', class: 'xlab' }, lab));
      });
    }
    stack.append(svg);
  }

  // legend
  const leg = clear($('legend'));
  for (const m of d.models) leg.append(el('span', { class: 'key' }, el('i', { class: 'sw line', style: `border-color:var(${modelColor[m.id]})` }), `${m.label}${m.tpEst ? ' (period est.)' : ''}`));
  if (d.buoy.history.length) leg.append(el('span', { class: 'key' }, el('i', { class: 'sw dot' }), 'buoy observed'));
  leg.append(
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--band);border:1px solid var(--line)' }), 'model spread'),
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--night);border:1px solid var(--line)' }), 'night'),
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--golden)' }), 'golden hour'),
    el('span', { class: 'key' }, el('i', { class: 'sw line', style: 'border-color:var(--ink)' }), 'best window'),
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--t1)' }), el('i', { class: 'sw', style: 'background:var(--t2)' }), el('i', { class: 'sw', style: 'background:var(--t3)' }), 'tow-in: faint / possible / likely'),
  );
  renderReadout();
  renderTable();
  placeCross();
}

function defaultIndex() {
  const d = S.d;
  const x = dayOf(S.day);
  const { i0, i1 } = S.geom;
  let i = x?.ref ? idx(x.ref.t) : idx(d.generatedAt);
  if (i < i0 || i > i1) i = Math.min(i1, Math.max(i0, idx(d.generatedAt)));
  return i;
}

function renderReadout() {
  const d = S.d;
  const i = S.hover ?? defaultIndex();
  const t = tAt(i);
  const box = clear($('readout'));
  const lead = Math.round((t - d.generatedAt) / 3600);
  box.append(el('div', { class: 'when' }, dt(t), el('span', { text: `${S.hover == null ? 'selected day' : lead >= 0 ? `+${lead} h` : `${lead} h`} · est. faces ${isNum(d.consensus.face[i]) && d.consensus.face[i] >= 3 ? `~${Math.round(d.consensus.face[i])} m (${ft(d.consensus.face[i])} ft)` : 'small'}` })));
  for (const m of d.models) {
    const v = isNum(m.hs[i]) ? `${mft(m.hs[i])} ${isNum(m.tp[i]) ? Math.round(m.tp[i]) : '–'} s ${compass(m.dir[i])}` : 'beyond horizon';
    box.append(el('div', { class: 'r' }, el('span', { class: 'k' }, el('i', { class: 'sw line', style: `border-color:var(${modelColor[m.id]})` }), m.label.split(' ')[0]), el('span', { class: 'v', text: v })));
  }
  const w = d.wind;
  box.append(
    el('div', { class: 'r' }, el('span', { class: 'k' }, el('i', { class: 'sw line', style: 'border-color:var(--wind)' }), 'Wind'), el('span', { class: 'v', text: isNum(w.speed[i]) ? `${compass(w.dir[i])} ${kk(w.speed[i])}${isNum(w.gust[i]) ? ` g${Math.round(w.gust[i])}` : ''}` : '–' })),
    el('div', { class: 'r' }, el('span', { class: 'k' }, el('i', { class: 'sw line', style: 'border-color:var(--tide)' }), 'Tide'), el('span', { class: 'v', text: isNum(d.tide.hourly[i]) ? `${d.tide.hourly[i].toFixed(1)} m` : '–' })),
    el('div', { class: 'r' }, el('span', { class: 'k' }, el('i', { class: 'sw', style: 'background:var(--t2)' }), 'Tow-in'), el('span', { class: 'v', text: isNum(d.consensus.towin[i]) ? `${d.consensus.towin[i]}%${w.sector[i] ? ` · ${w.sector[i]}` : ''}` : '–' })),
  );
}

function placeCross() {
  const cross = $('cross');
  const { ML, PW, T0, T1, i0, i1 } = S.geom;
  const i = S.hover ?? defaultIndex();
  if (i < i0 || i > i1) { cross.hidden = true; return; }
  cross.hidden = false;
  cross.style.left = `${ML + ((tAt(i) - T0) / (T1 - T0)) * PW}px`;
  cross.style.opacity = S.hover == null ? '0.35' : '0.8';
}

function onPointer(ev) {
  const { ML, PW, T0, T1, i0, i1 } = S.geom;
  const box = $('chartwrap').getBoundingClientRect();
  const t = T0 + ((ev.clientX - box.left - ML) / PW) * (T1 - T0);
  S.hover = Math.min(i1, Math.max(i0, idx(t)));
  renderReadout();
  placeCross();
}

function renderTable() {
  const d = S.d;
  const view = $('tableview');
  $('tabletoggle').setAttribute('aria-pressed', String(S.table));
  view.hidden = !S.table;
  if (!S.table) return;
  const tb = clear($('hourtable'));
  const x = dayOf(S.day);
  const start = d.sun[S.day]?.midnight;
  if (start == null) return;
  tb.append(el('tr', {}, ['Time', ...d.models.map((m) => `${m.label.split(' ')[0]} m`), 'ft', 'Tp s', 'Dir', 'Wind km/h', 'kt', 'Gust', 'From', `Tide m`, 'Tow-in'].map((h) => el('th', { text: h }))));
  for (let h = 0; h < 24; h++) {
    const t = start + h * 3600, i = idx(t);
    if (i < 0 || i >= d.grid.n) continue;
    const s = d.sun[S.day];
    const night = t + 1800 < s.sunrise || t + 1800 > s.sunset;
    const best = x?.window && t + 3600 > x.window.start && t < x.window.end;
    const num = (v, dp = 1) => (isNum(v) ? v.toFixed(dp) : '–');
    tb.append(el('tr', { class: `${night ? 'night' : ''}${best ? ' best' : ''}` },
      el('td', { text: hm(t) + (best ? ' ◂' : '') }), ...d.models.map((m) => el('td', { text: num(m.hs[i]) })), el('td', { text: isNum(d.consensus.hs[i]) ? String(ft(d.consensus.hs[i])) : '–' }),
      el('td', { text: num(d.consensus.tp[i], 0) }), el('td', { text: compass(d.consensus.dir[i]) }),
      el('td', { text: num(d.wind.speed[i], 0) }), el('td', { text: isNum(d.wind.speed[i]) ? String(kt(d.wind.speed[i])) : '–' }), el('td', { text: num(d.wind.gust[i], 0) }), el('td', { text: compass(d.wind.dir[i]) }),
      el('td', { text: num(d.tide.hourly[i]) }), el('td', { text: isNum(d.consensus.towin[i]) ? `${d.consensus.towin[i]}%` : '–' })));
  }
}

// ---------------------------------------------------------------- links + footer
function renderLinks() {
  const d = S.d;
  const body = clear($('linksbody'));
  const a = (href, label, small) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label, small ? el('small', { text: small }) : null);
  body.append(el('div', { class: 'sub-h', text: 'Webcams' }), el('div', { class: 'linkgrid' }, d.links.webcams.map((w) => a(w.url, w.label))));
  body.append(el('div', { class: 'sub-h', text: 'Instagram' }), el('div', { class: 'linkgrid' }, d.links.instagram.map((x) => a(`https://www.instagram.com/${encodeURIComponent(x.handle)}/`, `@${x.handle}`, x.note))));
  body.append(el('div', { class: 'sub-h', text: 'Alerts and warnings' }), el('div', { class: 'linkgrid' }, d.links.info.map((w) => a(w.url, w.label))));
}

function renderFooter() {
  const d = S.d;
  const rows = [];
  const row = (ok, name, detail) => rows.push(el('div', {}, el('span', { class: 'st', 'data-ok': ok ? '1' : '0', text: ok ? 'OK' : 'DOWN' }), el('span', { class: 'nm', text: name }), el('span', { class: 'dt', text: detail })));
  const fetched = d.sources.marine.fetchedAt;
  for (const m of d.models) row(true, `Waves · ${m.label}`, `${m.runInit ? `run ${new Date(m.runInit * 1000).toISOString().slice(5, 13).replace('T', ' ')}Z · ` : ''}fetched ${dt(fetched)} · reaches ${m.lastValid ? dlabel(dateOf(m.lastValid)) : '?'} · grid ${m.gridLat.toFixed(2)}, ${m.gridLon.toFixed(2)}${m.tpEst ? ' · peak period estimated from mean period' : ''}`);
  for (const t of d.sources.marine.tried.filter((x) => !x.ok)) row(false, `Waves · ${t.label}`, t.error ?? 'no data');
  row(d.sources.wind.ok, 'Wind · Open-Meteo', d.sources.wind.ok ? `fetched ${dt(d.sources.wind.fetchedAt)} · reaches ${d.sources.wind.lastValid ? dlabel(dateOf(d.sources.wind.lastValid)) : '?'} · ${d.sources.wind.cell} cell` : (d.sources.wind.error ?? 'no data'));
  row(d.buoy.ok, 'Live buoy', d.buoy.ok ? `${d.buoy.station} · last obs ${dt(d.sources.buoy.latest)} · checked ${dt(d.sources.buoy.fetchedAt)}` : `no live feed · checked ${d.sources.buoy.fetchedAt ? dt(d.sources.buoy.fetchedAt) : '–'} · ${d.buoy.attempts.map((x) => `${x.label}: ${x.error}`).join('; ')}`);
  row(true, 'Tide', `harmonic prediction, computed ${dt(d.sources.tide.computedAt)} · ${d.sources.tide.station}`);
  row(true, 'Sun', `SunCalc at the Fort, computed ${dt(d.sources.sun.computedAt)}`);
  clear($('fresh')).append(...rows);
  $('footnote').textContent = 'Wave and wind forecasts: Open-Meteo (ECMWF, NOAA, Météo-France). Tide constants: TICON-4, CC-BY-NC. Rebuilt hourly by GitHub Actions; this page re-reads the data every 10 minutes. Thresholds and their sources are in config.yaml and RESEARCH.md in the repository. Not a safety tool.';
}

// ---------------------------------------------------------------- wiring
document.querySelectorAll('.btn.seg[data-range]').forEach((b) => b.addEventListener('click', () => { S.range = b.dataset.range; S.hover = null; renderCharts(); }));
$('tabletoggle').addEventListener('click', () => { S.table = !S.table; renderTable(); });
$('theme').addEventListener('click', () => {
  const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
  const next = dark ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
  if (S.d) renderHeader();
});
const wrap = $('chartwrap');
let downX = null;
wrap.addEventListener('pointerdown', (e) => { downX = e.clientX; onPointer(e); });
wrap.addEventListener('pointermove', (e) => { if (S.d && (e.pointerType === 'mouse' || e.buttons || e.pressure > 0)) onPointer(e); });
wrap.addEventListener('pointerup', (e) => {
  // a tap (not a drag) on a multi-day view picks that day
  if (downX != null && Math.abs(e.clientX - downX) < 6 && S.range !== 'day' && S.hover != null) {
    const date = dateOf(tAt(S.hover));
    if (dayOf(date) && date !== S.day) { S.day = date; renderBlocks(); renderVerdict(); renderCharts(); }
  }
  downX = null;
});
wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { S.hover = null; renderReadout(); placeCross(); } });
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => S.d && renderCharts(), 120); });
load(true);
setInterval(() => load(false), 10 * 60 * 1000);
