// Nazaré dashboard front end. Reads data/latest.json (built by GitHub Actions) and renders it.
// Two views. The overview (default) takes one decision at a time: should I book and which stay, with every
// day of the window as evidence; then which hours on the chosen day, with that day hour by hour.
// "All data" shows every model, chart and number. Internally the modes are called "simple" and "detailed".
// No dependencies; charts are hand-drawn SVG. All times are Europe/Lisbon.

const TZ = 'Europe/Lisbon';
const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- plain-language explanations (hover or tap)
const TIPS = {
  call: 'BOOK: a strong big-wave day is forecast and the forecasts agree. LEAN: promising, not firm. HOLD: nothing worth planning around yet.',
  outlook: 'Each day has a bar and a wave. The bar is the chance that jet-ski teams are towing surfers into waves that day: it needs big waves, light or offshore wind, and daylight. The wave shows how big the breaking waves should be. Tap a day to see its hours.',
  score: 'How good this stay looks, 0 to 100. It is mostly the best day of the stay, with a little credit for the next two.',
  band: 'The likely range for that score. A wide bar means the dates are far away or the forecasts disagree.',
  scoreband: 'How good each stay looks, 0 to 100. It is mostly the best day of the stay, marked down the further away it is and the more the forecasts disagree. The grey bar is the likely range: a wide bar means the dates are far away or the forecasts disagree.',
  tier: 'NO-GO: waves too small for the jet-ski teams. BIG: tow-in size, roughly 10 to 18 m (35 to 60 ft) breaking waves. XXL: exceptional, 18 m (60 ft) and up.',
  dayscore: 'How good that single day looks, 0 to 100: big waves, light wind and daylight together. Above 60 is a very good day.',
  lowskill: 'More than a week ahead, wave forecasts are often wrong. Read these days as a hint, not a plan.',
  nofc: 'No forecast reaches this day yet, so it is scored as an average day for the season.',
  window: 'The hours when surfers are most likely to be out: big enough waves, light wind and daylight at the same time.',
  towin: 'The chance that jet-ski teams are towing surfers into waves. It needs big waves, light or offshore wind, and daylight. 60% or more means likely.',
  waves: 'Wave height out at sea, before the underwater canyon magnifies it, and the seconds between waves. Longer gaps mean more powerful waves: 14 s or more is when Nazaré wakes up.',
  faces: 'A rough guess at the biggest breaking waves at the beach, measured bottom to top. The canyon makes them several times taller than the open-sea height. Could be 25% off either way.',
  wind: 'Offshore wind (blowing from the land, roughly from the east) holds the waves up and keeps them clean. Onshore wind (from the sea) makes a mess: above about 25 km/h nobody surfs.',
  confidence: 'How far ahead this day is, and how many of the independent forecasts agree on its rating.',
  tide: 'High and low water. The wave tends to work best around mid tide on the way up. The effect is small.',
  light: 'Golden hour is the warm, low light just after sunrise and before sunset. From the Fort in December the sun is behind or beside you all day.',
  fort: 'The Fort of São Miguel Arcanjo, with the red lighthouse, on the headland above Praia do Norte. It is where everyone watches from.',
  strip: 'Hour by hour: the stronger the pink, the more likely a session. The bar underneath marks the best hours of each day.',
  cheight: 'Forecast wave height out at sea. The grey band shows how far the forecasts disagree. Dots are real measurements from the buoy off Nazaré. The dashed lines are the minimum height for a BIG and an XXL day.',
  cperiod: 'Seconds between the biggest waves. Under 12 s the canyon barely magnifies them; 16 s and up is when it gets huge.',
  cdir: 'Where the waves come from. The canyon focuses waves arriving from the west-northwest to northwest: the shaded band.',
  cwind: 'The line is average wind speed; the shading reaches up to the gusts. Arrows show where the wind is blowing to: bright arrows are offshore, which is good.',
  ctide: 'Sea level through the day, in metres above the lowest normal tide.',
  models: 'Three independent wave forecasts: ECMWF (European), GFS (American) and MFWAM (French). When they agree, trust the forecast more.',
  spread: 'The gap between the lowest and highest forecast. Narrow means they agree.',
  buoy: 'A measuring buoy anchored 15 km off Nazaré. It reports hourly: wave height, tallest wave, period and direction.',
  golden: 'Warm, low light just after sunrise and just before sunset: the best light for photos.',
  signal: 'The same likelihood score for this very hour, using the buoy off Nazaré and the current wind.',
  corrected: 'The forecast for this hour, nudged up or down by how far off it was at the buoy’s latest reading.',
  est: 'This forecast does not publish the time between the biggest waves, so it is estimated from its average.',
  fresh: 'When each data source was last read. Forecasts are fetched when you open the page; the buoy every few hours.',
};

// ---------------------------------------------------------------- tiny DOM helpers (textContent only)
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'tip') { e.dataset.tip = TIPS[v] ?? v; if (!e.matches('button, a')) e.tabIndex = 0; }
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
// the small "i" that explains a term on hover, tap or focus
const info = (key) => el('button', { class: 'info', type: 'button', tip: key, 'aria-label': 'What does this mean?' }, 'i');
// one-colour line icons
const ICONS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6',
  moon: 'M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2Z',
  prev: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
};
function icon(name) {
  const svg = sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', style: 'fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round' });
  svg.append(sv('path', { d: ICONS[name] }));
  return svg;
}

// ---------------------------------------------------------------- formatting
const fT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fDT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fISO = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const fLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const hm = (t) => fT.format(new Date(t * 1000));
const dt = (t) => fDT.format(new Date(t * 1000)).replace(',', '');
const dateOf = (t) => fISO.format(new Date(t * 1000));
const noon = (ds) => new Date(ds + 'T12:00:00Z');
const dlabel = (ds) => fDay.format(noon(ds)).replace(',', '');
const dlong = (ds) => fLong.format(noon(ds)).replace(',', '');
const wd = (ds) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(noon(ds));
const dnum = (ds) => String(noon(ds).getUTCDate());
const mon = (ds) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(noon(ds));
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const ft = (m) => Math.round(m * 3.28084);
const kt = (k) => Math.round(k * 0.539957);
const mft = (m, dp = 1) => (isNum(m) ? `${m.toFixed(dp)} m (${ft(m)} ft)` : '–');
const kk = (v) => (isNum(v) ? `${Math.round(v)} km/h (${kt(Math.round(v))} kt)` : '–');
const PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (d) => (isNum(d) ? PTS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16] : '–');
const dirTxt = (d) => (isNum(d) ? `${compass(d)} ${Math.round(d)}°` : '–');
const faceTxt = (f) => (isNum(f) && f >= 3 ? `~${Math.round(f)} m (${ft(f)} ft)` : 'small');
// what the wind is doing, in words a non-surfer can act on
const WIND_WORDS = { calm: 'calm: clean waves', offshore: 'offshore: clean waves', onshore: 'onshore: messy', 'cross-north': 'side wind from the north', 'cross-south': 'side wind from the south' };
const windWord = (s) => WIND_WORDS[s] ?? '';
const WIND_SHORT = { calm: 'calm', offshore: 'offshore', onshore: 'onshore', 'cross-north': 'side wind', 'cross-south': 'side wind' };
// stylized waves. Heights are drawn against one fixed scale so days can be compared by eye.
const FACE_SCALE_M = 24;
const faceOf = (x) => (isNum(x?.ref?.face) ? x.ref.face : 0);
const faceWords = (f) => (f >= 3 ? `waves about ${Math.round(f)} m (${ft(f)} ft)` : 'small waves');
// a low breaker leaning right, for the day-by-day row: left foot, crest, lip, right foot
const hump = (x0, w, base, h) => {
  const X = (u) => (x0 + u * w).toFixed(1), Y = (v) => (base - v * h).toFixed(1);
  return `M${X(0)},${Y(0)}C${X(0.34)},${Y(0)} ${X(0.42)},${Y(1)} ${X(0.6)},${Y(1)}C${X(0.71)},${Y(1)} ${X(0.77)},${Y(0.64)} ${X(0.75)},${Y(0.46)}C${X(0.83)},${Y(0.2)} ${X(0.92)},${Y(0)} ${X(1)},${Y(0)}Z`;
};
// a curling breaker h tall and about twice as wide, for the to-scale drawing
const breaker = (x0, base, h) => {
  const X = (u) => (x0 + u * h).toFixed(1), Y = (v) => (base - v * h).toFixed(1);
  return `M${X(0)},${Y(0)}C${X(0.55)},${Y(0.02)} ${X(0.95)},${Y(1)} ${X(1.35)},${Y(1)}C${X(1.58)},${Y(1)} ${X(1.74)},${Y(0.82)} ${X(1.72)},${Y(0.62)}C${X(1.66)},${Y(0.74)} ${X(1.52)},${Y(0.78)} ${X(1.44)},${Y(0.66)}C${X(1.36)},${Y(0.5)} ${X(1.5)},${Y(0.12)} ${X(1.95)},${Y(0)}Z`;
};
const tierWords = (tier) => (tier === 'XXL' ? 'an XXL day' : tier === 'BIG' ? 'a big-wave day' : tier === 'NO-GO' ? 'below big-wave size' : 'no forecast yet');
const span = (a, b) => (mon(a) === mon(b) ? `${dnum(a)}–${dnum(b)} ${mon(b)}` : `${dnum(a)} ${mon(a)} – ${dnum(b)} ${mon(b)}`);
function ago(t, now) {
  const m = Math.round((now - t) / 60);
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

// ---------------------------------------------------------------- state
const S = { d: null, day: null, block: null, stayPicked: false, range: 'all', hover: null, dayHover: null, table: false, mode: document.documentElement.dataset.mode === 'detailed' ? 'detailed' : 'simple' };
const simple = () => S.mode === 'simple';
const MODEL_VARS = { ecmwf_wam025: '--s1', ncep_gfswave025: '--s2', meteofrance_wave: '--s3' };
let modelColor = {};

const idx = (t) => Math.round((t - S.d.grid.t0) / 3600);
const tAt = (i) => S.d.grid.t0 + i * 3600;
const dayOf = (date) => S.d.days.find((x) => x.date === date);
const blockOf = (rank) => S.d.blocks.all.find((b) => b.rank === rank);
const upcoming = () => S.d.days.filter((x) => x.date >= S.d.today);

async function load(first) {
  let d;
  try {
    const res = await fetch(`data/latest.json?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    d = await res.json();
  } catch (e) {
    if (first) $('asof').textContent = `Could not load data (${e.message}). The scheduled job may not have run yet.`;
    return;
  }
  // a forecast this page fetched itself is newer than the last scheduled build: keep it
  if (first || d.generatedAt > S.d.generatedAt) show(d);
}

// Ask the forecast services directly, so the page is current whenever it is open, however late the scheduled build is.
const LIVE_EVERY = 15 * 60;
let liveBusy = false, liveTried = 0;
async function goLive() {
  const now = Date.now() / 1000;
  if (!S.d || liveBusy || document.hidden || now - S.d.generatedAt < LIVE_EVERY || now - liveTried < 120) return;
  liveBusy = true; liveTried = now;
  renderHeader();
  try {
    const [{ refresh: fetchLive }, input] = await Promise.all([
      import('./live.js'),
      fetch(`data/live.json?t=${Math.floor(now / 60)}`, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
    ]);
    const d = await Promise.race([
      fetchLive(input, { minModels: S.d.models.length || 1 }),
      new Promise((_, no) => { setTimeout(() => no(new Error('no answer in 45 s')), 45000); }),
    ]);
    liveBusy = false;
    show(d);
  } catch (e) {
    console.warn('live refresh failed, keeping the last build:', e.message);
    liveBusy = false;
    renderHeader();
  }
}

function show(d) {
  const old = S.d ? blockOf(S.block) : null;
  S.d = d;
  const th = d.thresholds;
  const free = ['--s1', '--s2', '--s3'].filter((v) => !d.models.some((m) => MODEL_VARS[m.id] === v));
  modelColor = Object.fromEntries(d.models.map((m) => [m.id, MODEL_VARS[m.id] ?? free.shift() ?? '--ink-2']));
  if (isNum(th.bookMin) && isNum(th.typicalDay)) TIPS.score = `How good this stay looks, 0 to 100. It is mostly the best day of the stay, with a little credit for the next two. About ${th.typicalDay} is an average, unknown stretch; ${th.bookMin} or more is rare and worth booking.`;
  // stays are re-ranked with every update: follow the picked one by its dates
  const same = S.touched && old && d.blocks.all.find((b) => b.start === old.start && b.len === old.len);
  if (same) S.block = same.rank;
  if (!S.touched || !dayOf(S.day) || S.day < d.today || (old && !same)) {
    S.block = d.blocks.top[0] ?? null;
    const today = dayOf(d.today);
    const best = blockOf(S.block);
    const bestDay = best && dayOf(best.bestDay);
    // while there is something to book, open on its best day; under HOLD, open on the next day of the trip
    const actionable = d.blocks.call.level !== 'hold';
    S.stayPicked = actionable;
    const nextTripDay = d.days.find((x) => x.inTrip && x.date >= d.today && x.tier)?.date;
    S.day = today?.inTrip ? d.today : actionable && bestDay?.tier ? bestDay.date : (nextTripDay ?? d.today);
  }
  renderAll();
}

function renderAll() {
  renderHeader();
  if (simple()) renderOverview();
  else { renderBlocks(); renderVerdict(); renderLive(); renderCharts(); renderLinks(); }
  renderFooter();
}
// a new day or stay was picked: redraw what depends on it
function refresh() {
  if (simple()) renderOverview();
  else { renderBlocks(); renderVerdict(); renderCharts(); }
}
function selectDay(date, { range } = {}) {
  if (!dayOf(date)) return;
  S.touched = true;
  S.day = date;
  if (range) S.range = range;
  S.hover = null; S.dayHover = null;
  refresh();
}
function selectBlock(rank) {
  const b = blockOf(rank);
  if (!b) return;
  S.touched = true;
  S.block = rank;
  S.stayPicked = true;
  const best = dayOf(b.bestDay);
  S.day = best?.tier ? b.bestDay : (b.days.find((x) => x.has)?.date ?? b.start);
  S.range = 'block';
  S.hover = null; S.dayHover = null;
  refresh();
}

// ---------------------------------------------------------------- header
function renderHeader() {
  const d = S.d;
  const now = Date.now() / 1000;
  $('asof').textContent = `Updated ${dt(d.generatedAt)} Lisbon time (${ago(d.generatedAt, now)})${liveBusy ? ', fetching the latest' : ''}`;
  const banner = $('banner');
  const msgs = [];
  if (now - d.generatedAt > 6 * 3600) msgs.push(`Data is ${ago(d.generatedAt, now).replace(' ago', '')} old: the scheduled update is overdue.`);
  if (!d.models.length) msgs.push('No wave forecast is available right now.');
  if (d.sources.marine.stale) msgs.push('Wave forecasts: the last update failed, showing the previous one.');
  if (d.sources.wind.stale || !d.sources.wind.ok) msgs.push('Wind: source unavailable, so the ratings ignore wind until it returns.');
  banner.hidden = !msgs.length;
  banner.textContent = msgs.join(' ');
  const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
  clear($('theme')).append(icon(dark ? 'sun' : 'moon'));
  document.querySelectorAll('.modeswitch .btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
}

function stayReason(b) {
  const best = dayOf(b.bestDay);
  if (b.noForecastDays === b.len) return 'Too far out to forecast';
  if (b.bigDays) return `${best?.tier === 'XXL' ? 'XXL day' : 'Big-wave day'} on ${dlabel(b.bestDay)}`;
  if (b.noForecastDays) return 'Partly too far out to forecast';
  if (b.lowSkillDays) return 'Over a week away: unreliable';
  return 'No big-wave day forecast';
}

// what to do on a given day, in words: the hours, and why
function dayPlan(x, plain) {
  const d = S.d, th = d.thresholds, s = x.sun, r = x.ref;
  const golden = `${hm(s.sunrise)}–${hm(s.goldenAmEnd)} and ${hm(s.goldenPmStart)}–${hm(s.sunset)}`;
  let value, why;
  if (!x.tier) {
    value = 'No forecast yet';
    why = `This day is ${x.lead} days away, further than any forecast reaches. Waves and wind will appear as it gets closer.`;
  } else if (x.window) {
    value = x.window.label;
    if (x.tier === 'NO-GO') why = `Below big-wave size, so a full session is unlikely. If anyone is out, it will be around ${hm(x.window.peakHour)}.`;
    else if (plain) why = `${x.tier === 'XXL' ? 'An XXL day: exceptional size.' : 'A big-wave day.'} Surfers are most likely out around ${hm(x.window.peakHour)}.`;
    else why = `Peak near ${hm(x.window.peakHour)}${r ? `, ${tidePhrase(r.tideP, r.tideRising)}` : ''}${r?.light ? `, ${r.light.kind}` : ''}.`;
  } else {
    value = 'No session expected';
    why = x.tier === 'NO-GO'
      ? (r ? `Waves too small for the jet-ski teams (${r.hs} m, ${r.tp} s apart).` : 'Waves too small for the jet-ski teams.')
      : r && r.windFactor <= 0.35 ? `Big enough, but the wind ruins it: ${compass(r.windDir)} ${kk(r.wind)}.`
      : r && isNum(r.vis) && r.vis < 5000 ? 'Big enough, but visibility is poor.' : 'Waves, wind and daylight do not line up.';
    if (!plain) why += ` Best light for photos: ${golden}.`;
  }
  if (x.tier && x.lowSkill) why += ' More than a week away, so expect this to change.';
  const level = !isNum(x.towin) ? 'unlikely' : x.towin >= th.towinLikely ? 'likely' : x.towin >= th.towinPossible ? 'possible' : 'unlikely';
  const marginal = !!x.window && (x.tier === 'NO-GO' || (isNum(x.towin) && x.towin < th.towinPossible));
  return { value, why, level, marginal, golden };
}
const stormText = (th) => `Forecasts reach ${th.stormHs} m or more. Waves this big usually arrive with their own gale: sessions are doubtful and the road to the Fort can close. Check the IPMA warnings.`;

// ================================================================================================
// OVERVIEW
// ================================================================================================
function renderOverview() {
  const root = $('overview');
  const key = document.activeElement instanceof Element && root.contains(document.activeElement) ? document.activeElement.closest('[data-key]')?.dataset.key : null;
  renderBook(); renderDay(); renderNow();
  if (key) root.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
}

// 1. the answer, every day of the window on one scale, and the stays to choose from
function renderBook() {
  const d = S.d, c = d.blocks.call, th = d.thresholds;
  const text = c.text.replace(/\s*→\s*/g, ' to ').replace(/'/g, '’');
  const cut = text.indexOf('. ');
  $('book-h').textContent = cut > 0 ? text.slice(0, cut + 1) : text;
  $('book-why').textContent = cut > 0 ? text.slice(cut + 2) : '';
  const lens = d.trip.block_lengths_days ?? [];
  $('book-scope').textContent = `Your window: ${dnum(d.trip.arrive)} ${mon(d.trip.arrive)} to ${dnum(d.trip.leave)} ${mon(d.trip.leave)}${lens.length ? `, for a stay of ${lens.join(' or ')} days` : ''}.`;

  const box = clear($('outlook'));
  const days = upcoming();
  const pre = days.filter((x) => !x.inTrip && x.date < d.trip.arrive);
  const rest = days.filter((x) => !pre.includes(x));
  const stay = S.stayPicked ? blockOf(S.block) : null;
  const likely = th.towinLikely;
  const yTop = (p) => `calc(var(--lab) + var(--val) + var(--H) * ${(1 - p / 100).toFixed(3)})`;
  box.append(
    el('span', { class: 'oy', style: `top:${yTop(100)}`, text: '100%' }),
    el('span', { class: 'oy mid', style: `top:${yTop(likely)}`, text: `${likely}%` }),
    el('span', { class: 'oy', style: `top:${yTop(0)}`, text: '0%' }),
    el('span', { class: 'oline', style: `top:${yTop(likely)}` }));
  let lastMonth = null;
  const faceTop = Math.max(FACE_SCALE_M, ...days.map(faceOf));
  const group = (list, label) => {
    if (!list.length) return;
    const g = el('div', { class: 'og', style: `--n:${list.length}` }, el('span', { class: 'og-label' }, list.length >= 3 ? label : ''));
    for (const x of list) {
      const v = isNum(x.towin) ? Math.round(x.towin) : 0;
      const sel = S.day === x.date;
      const inStay = !!stay && x.date >= stay.start && x.date <= stay.end;
      const month = mon(x.date) !== lastMonth ? mon(x.date) : '';
      lastMonth = mon(x.date);
      g.append(el('button', {
        class: 'od', type: 'button', role: 'option', 'data-key': `day:${x.date}`, 'aria-selected': String(sel), tabindex: sel || (!days.some((y) => y.date === S.day) && x === days[0]) ? '0' : '-1',
        'data-tier': x.tier ?? '', 'data-low': x.lowSkill ? '1' : '0', 'data-has': x.tier ? '1' : '0', 'data-show': v >= 30 ? '1' : '0',
        'data-stay': inStay ? '1' : '0', 'data-stay-edge': inStay ? `${x.date === stay.start ? 'start' : ''} ${x.date === stay.end ? 'end' : ''}`.trim() : null,
        style: `--v:${v}`,
        'aria-label': `${dlabel(x.date)}: ${x.tier ? `${v}% chance surfers are out, ${faceWords(faceOf(x))}, ${tierWords(x.tier)}` : 'no forecast yet'}${x.tier && x.lowSkill ? ', more than a week away' : ''}${inStay ? ', in the stay you picked' : ''}`,
        onclick: () => selectDay(x.date),
      },
        el('span', { class: 'ov', text: x.tier ? `${v}%` : '' }),
        el('span', { class: 'ob' }, el('i')),
        el('span', { class: 'owz' }),
        el('span', { class: 'ow' }, el('span', { class: 'w1', text: wd(x.date)[0] }), el('span', { class: 'w3', text: wd(x.date) })),
        el('span', { class: 'on', text: dnum(x.date) }),
        el('span', { class: 'os' }),
        el('span', { class: 'om', text: month })));
    }
    // one small wave per day, on a shared scale; each overlaps its neighbours a little, like a set rolling in
    const seas = sv('svg', { class: 'seas', viewBox: `0 0 ${list.length * 100} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    list.forEach((x, i) => {
      if (!x.tier) return;
      const h = Math.max(5, (faceOf(x) / faceTop) * 96);
      seas.append(sv('path', { d: hump(i * 100 - 18, 136, 100, h), 'data-tier': x.tier, 'data-low': x.lowSkill ? '1' : '0' }));
    });
    g.append(seas);
    box.append(g);
  };
  group(pre, [el('span', { class: 'w1', text: 'Before' }), el('span', { class: 'w3', text: 'Before your trip' })]);
  group(rest, 'Your trip');

  const x = dayOf(S.day);
  const cap = clear($('daycap'));
  if (x) cap.append(el('b', { text: dlabel(x.date) }), x.tier ? `: ${faceWords(faceOf(x))}, ${tierWords(x.tier)}; ${Math.round(x.towin ?? 0)}% chance surfers are out. ` : ': no forecast reaches this day yet. ', el('a', { href: '#day', text: x.tier ? 'See the hours' : 'See the day' }));
  const notes = [`The dashed line is ${likely}%: from there a session is likely.`];
  if (days.some((y) => y.tier === 'BIG' || y.tier === 'XXL')) notes.push('Pink marks a big-wave day.');
  if (days.some((y) => y.tier && y.lowSkill)) notes.push(`Faded days are more than ${th.lowSkillDays} days away and less reliable.`);
  if (days.some((y) => !y.tier)) notes.push('A dotted baseline means no forecast reaches that day yet.');
  if (stay) notes.push(`The line under the dates marks the stay you picked, ${span(stay.start, stay.end)}.`);
  $('outlook-note').textContent = notes.join(' ');

  const list = clear($('stays'));
  list.dataset.level = c.level;
  for (const rank of d.blocks.top) {
    const b = blockOf(rank);
    list.append(el('button', {
      class: 'stay', type: 'button', 'data-key': `stay:${rank}`, 'aria-pressed': String(S.stayPicked && S.block === rank), 'data-big': b.bigDays ? '1' : '0', onclick: () => selectBlock(rank),
      'aria-label': `${dlabel(b.start)} to ${dlabel(b.end)}, ${b.len} days. Score ${Math.round(b.score)} of 100, likely range ${Math.round(b.lo)} to ${Math.round(b.hi)}. ${stayReason(b)}.`,
    },
      el('span', { class: 'sd' }, span(b.start, b.end), el('span', { class: 'sl', text: `${b.len} days` })),
      el('span', { class: 'ss', text: String(Math.round(b.score)) }),
      el('span', { class: 'sr', text: stayReason(b) }),
      el('span', { class: 'scale' },
        el('span', { class: 'rng', style: `left:${b.lo}%;width:${Math.max(3, b.hi - b.lo)}%` }),
        isNum(th.bookMin) ? el('span', { class: 'notch', style: `left:${th.bookMin}%` }) : null,
        el('span', { class: 'pt', style: `left:${b.score}%` }))));
  }
  const axis = clear($('stays-axis'));
  axis.style.gridTemplateColumns = `${isNum(th.bookMin) ? th.bookMin : 50}% minmax(0, 1fr) auto`;
  axis.append(el('span', { text: '0' }), el('span', { text: isNum(th.bookMin) ? `${th.bookMin}: worth booking` : '' }), el('span', { text: '100' }));
  $('stays-note').textContent = `Score out of 100: mostly the stay’s best day, marked down the further away it is.${isNum(th.typicalDay) ? ` About ${th.typicalDay} is typical for the season.` : ''} The grey bar is the likely range.`;
}

// 2. the chosen day: when to be at the Fort, the hours behind that, and the facts
function renderDay() {
  const d = S.d, th = d.thresholds;
  const x = dayOf(S.day);
  if (!x) return;
  $('day-h').textContent = dlong(x.date);
  const away = x.lead === 0 ? 'Today' : x.lead === 1 ? 'Tomorrow' : x.lead > 0 ? `${x.lead} days away` : 'Already past';
  $('day-scope').textContent = `${away}${x.inTrip ? '' : x.date < d.trip.arrive ? ', before your trip' : ', after your trip'}`;
  const days = upcoming();
  const k = days.findIndex((y) => y.date === x.date);
  $('prevday').disabled = k <= 0;
  $('nextday').disabled = k < 0 || k >= days.length - 1;

  const P = dayPlan(x, true);
  const plan = clear($('plan'));
  plan.append(
    el('p', { class: 'when-l' }, P.marginal ? 'Best bet, if you go anyway' : 'When to be at the Fort', info('window')),
    el('p', { class: 'when-v', text: P.value }),
    el('p', { class: 'why', text: P.why }));
  if (x.tier) plan.append(el('div', { class: 'meter' },
    el('div', { class: 'row' }, el('span', {}, 'Chance surfers are out', info('towin')), el('b', { text: isNum(x.towin) ? `${x.towin}%, ${P.level}` : '–' })),
    el('div', { class: 'track', 'data-level': P.level, role: 'img', 'aria-label': `Chance surfers are out: ${x.towin ?? 0} percent` }, el('i', { style: `width:${x.towin ?? 0}%` }))));
  if (x.storm) plan.append(el('p', { class: 'flag' }, el('b', { text: 'Storm-size sea. ' }), stormText(th)));

  $('hours').hidden = !x.tier;
  $('day').classList.toggle('nohours', !x.tier);
  renderWaveFig(x);
  if (x.tier) renderDayChart();

  const r = x.ref, s = x.sun;
  const facts = clear($('facts'));
  const fact = (label, tipKey, main, sub) => facts.append(el('dt', { text: label, tip: tipKey }), main ? el('dd', {}, el('b', { text: main }), sub ? el('small', { text: sub }) : null) : el('dd', { class: 'plain', text: sub }));
  if (r) {
    fact('Waves', 'waves', `${mft(r.hs)}, ${r.tp} s apart`, `out at sea, from the ${compass(r.dir)}`);
    fact('Wind', 'wind', isNum(r.wind) ? `${compass(r.windDir)} ${kk(r.wind)}` : '–', windWord(r.windSector));
    fact('Forecasts', 'confidence', `${x.agree} of ${x.nModels} agree`, x.lowSkill ? 'more than a week away: unreliable' : 'this close, forecasts are usually right');
  }
  fact('Daylight', 'light', `${hm(s.sunrise)}–${hm(s.sunset)}`, `golden hour ${P.golden}`);
  fact('Tides', 'tide', x.tides.length ? x.tides.map((e, n) => `${n ? (e.type === 'high' ? 'high' : 'low') : (e.type === 'high' ? 'High' : 'Low')} ${hm(e.t)}`).join(', ') : '–', '');
  fact('The Fort', 'fort', '', d.fort.short ?? `Open ${d.fort.hours}.`);
  $('facts-note').textContent = `${r ? `Waves and wind are for ${hm(r.t)}, ${x.window ? 'the best hour' : 'the biggest daylight hour'}. ` : ''}Hover or tap a label to see what it means.`;
}

// the picked day's biggest breaking waves as a picture: one wave drawn to scale beside a person
function renderWaveFig(x) {
  const th = S.d.thresholds, r = x.ref;
  const box = $('wavebox');
  box.hidden = !x.tier || !r;
  if (box.hidden) return;
  const face = faceOf(x);
  $('wave-v').textContent = face >= 3 ? `About ${Math.round(face)} m (${ft(face)} ft)` : 'Small: under 3 m (10 ft)';
  const bigFace = th.faceK * th.big.si_min, xxlFace = th.faceK * th.xxl.si_min;
  const top = Math.max(FACE_SCALE_M, Math.ceil((face * 1.06) / 6) * 6);
  const W = 352, H = 174, base = 148, x0 = 8, ppm = 128 / top;
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  for (const [m, label] of [[xxlFace, `XXL from ${Math.round(xxlFace)} m`], [bigFace, `big from ${Math.round(bigFace)} m`]]) {
    const y = base - m * ppm;
    svg.append(sv('line', { x1: 2, x2: W - 2, y1: y, y2: y, style: 'stroke:var(--axis);stroke-width:1;stroke-dasharray:4 4' }), sv('text', { x: W - 2, y: y - 5, 'text-anchor': 'end', class: 'wf-lab' }, label));
  }
  const h = Math.max(1.2, face) * ppm;
  const fill = x.tier === 'XXL' ? 'var(--t3)' : x.tier === 'BIG' ? 'var(--t2)' : 'var(--sea)';
  const X = (u) => (x0 + u * h).toFixed(1), Y = (v) => (base - v * h).toFixed(1);
  // the next wave of the set behind, the breaker in front, foam on its lip
  const bx = x0 + h * 1.3, bw = Math.min(h * 1.9, W - 6 - bx);
  if (bw > 12) svg.append(sv('path', { d: hump(bx, bw, base, h * 0.5), style: `fill:${fill};opacity:0.35` }));
  svg.append(sv('path', { d: breaker(x0, base, h), style: `fill:${fill}` }));
  if (h > 16) {
    svg.append(sv('path', { d: `M${X(1.02)},${Y(0.87)}C${X(1.14)},${Y(0.97)} ${X(1.25)},${Y(1)} ${X(1.35)},${Y(1)}C${X(1.58)},${Y(1)} ${X(1.74)},${Y(0.82)} ${X(1.72)},${Y(0.62)}`, style: `fill:none;stroke:var(--ink);stroke-width:${Math.max(1.5, h * 0.035).toFixed(1)};stroke-linecap:round;opacity:0.9` }));
    for (const [u, v, k] of [[1.8, 0.5, 0.032], [1.88, 0.36, 0.024], [1.82, 0.24, 0.018]]) svg.append(sv('circle', { cx: X(u), cy: Y(v), r: Math.max(1, h * k).toFixed(1), style: 'fill:var(--ink);opacity:0.85' }));
  }
  svg.append(sv('line', { x1: 2, x2: W - 2, y1: base, y2: base, style: 'stroke:var(--ink-2);stroke-width:1.5;stroke-linecap:round' }));
  // a person 1.8 m tall, to the same scale
  const ph = 1.8 * ppm, px = Math.min(W - 44, Math.max(x0 + h * 1.95 + 22, 130));
  svg.append(
    sv('rect', { x: px - 1.8, y: base - ph + 3.4, width: 3.6, height: ph - 3.4, rx: 1.6, style: 'fill:var(--ink)' }),
    sv('circle', { cx: px, cy: base - ph + 1.8, r: 1.9, style: 'fill:var(--ink)' }),
    sv('text', { x: px, y: base + 18, 'text-anchor': 'middle', class: 'wf-lab' }, 'a person, 1.8 m'));
  const fig = clear($('wavefig'));
  fig.setAttribute('aria-label', `A wave ${face >= 3 ? `about ${Math.round(face)} m` : 'under 3 m'} high, drawn to scale beside a person 1.8 m tall. Big-wave size starts near ${Math.round(bigFace)} m and XXL near ${Math.round(xxlFace)} m.`);
  fig.append(svg);
  $('wave-note').textContent = `To scale, for ${hm(r.t)}. A rough estimate: it could be a quarter off either way.`;
}

// the chosen day hour by hour, first light to dusk: chance, wave height and wind on one time scale
function renderDayChart() {
  const d = S.d, g = d.grid, th = d.thresholds;
  const x = dayOf(S.day);
  const wrap = clear($('daychart'));
  if (!x?.tier) return;
  const s = x.sun;
  const W = Math.max(280, Math.round(wrap.clientWidth));
  const ML = 34, MR = 12, PW = W - ML - MR;
  const hr = (t) => (t - s.midnight) / 3600;
  const T0 = s.midnight + Math.max(0, Math.floor(hr(s.sunrise)) - 1) * 3600;
  const T1 = s.midnight + Math.min(24, Math.ceil(hr(s.sunset)) + 1) * 3600;
  const X = (t) => ML + ((t - T0) / (T1 - T0)) * PW;
  const i0 = Math.max(0, idx(T0)), i1 = Math.min(g.n - 1, idx(T1));
  const I = []; for (let i = i0; i <= i1; i++) I.push(i);
  const xs = I.map((i) => X(tAt(i)));
  // top and bottom of each plot; taller where there is room
  const tall = W >= 560 ? 1.45 : 1;
  let rowTop = 44;
  const row = (h) => { const r = [rowTop, rowTop + Math.round(h * tall)]; rowTop = r[1] + 42; return r; };
  const rows = { chance: row(42), waves: row(94), wind: row(68) };
  const H = rows.wind[1] + 26;
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, 'aria-hidden': 'true' });
  const clampX = (v) => Math.min(ML + PW, Math.max(ML, v));

  // night, in every row
  for (const [top, bot] of Object.values(rows)) {
    for (const [a, b] of [[T0, s.sunrise], [s.sunset, T1]]) {
      const xa = clampX(X(a)), xb = clampX(X(b));
      if (xb > xa) svg.append(sv('rect', { x: xa, y: top, width: xb - xa, height: bot - top, style: 'fill:var(--night);opacity:0.7' }));
    }
  }
  // the hours to be there: one band through all three rows, named at the top
  const win = x.window;
  const strong = !!win && x.tier !== 'NO-GO' && isNum(x.towin) && x.towin >= th.towinPossible;
  if (win) {
    const xa = clampX(X(win.start)), xb = clampX(X(win.end));
    svg.append(sv('rect', { x: xa, y: 24, width: Math.max(2, xb - xa), height: rows.wind[1] - 24, rx: 4, style: `fill:${strong ? 'var(--mark)' : 'var(--ink-3)'};opacity:0.16` }));
    const label = `${strong ? 'Be at the Fort' : 'Best bet'} ${win.label}`;
    const half = label.length * 3.4;
    svg.append(sv('text', { x: Math.min(ML + PW - half, Math.max(ML + half, (xa + xb) / 2)), y: 15, 'text-anchor': 'middle', class: 'dc-mark' }, label));
  }
  const frame = (name, title, domain, ticks) => {
    const [top, bot] = rows[name];
    const y = (v) => bot - ((Math.min(domain[1], Math.max(domain[0], v)) - domain[0]) / (domain[1] - domain[0])) * (bot - top);
    svg.append(sv('text', { x: ML, y: top - 9, class: 'dc-title' }, title));
    for (const [v, dashed] of ticks) {
      svg.append(sv('line', { x1: ML, x2: ML + PW, y1: y(v), y2: y(v), style: dashed ? 'stroke:var(--ink-2);stroke-width:1.25;stroke-dasharray:5 4' : 'stroke:var(--grid);stroke-width:1' }));
      svg.append(sv('text', { x: ML - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'dc-tick' }, String(v)));
    }
    return y;
  };
  const line = (ys, style) => { let p = '', pen = false; ys.forEach((v, k) => { if (!isNum(v)) { pen = false; return; } p += `${pen ? 'L' : 'M'}${xs[k].toFixed(1)},${v.toFixed(1)}`; pen = true; }); if (p) svg.append(sv('path', { d: p, style: `fill:none;stroke-linejoin:round;stroke-linecap:round;${style}` })); };
  const ribbon = (upper, lower, style) => {
    let a = '', b = '';
    const flush = () => { if (a) svg.append(sv('path', { d: `M${a}L${b}Z`, style })); a = b = ''; };
    for (let k = 0; k < I.length; k++) {
      if (!isNum(upper[k]) || !isNum(lower[k])) { flush(); continue; }
      a += `${a ? 'L' : ''}${xs[k].toFixed(1)},${upper[k].toFixed(1)}`;
      b = `${xs[k].toFixed(1)},${lower[k].toFixed(1)}${b ? 'L' : ''}${b}`;
    }
    flush();
  };
  const bw = PW / ((T1 - T0) / 3600);
  // an hourly value stands for the hour that follows it, the same rule the best-hours window uses
  const hourBox = (i, pad) => [clampX(X(tAt(i)) + pad), clampX(X(tAt(i) + 3600) - pad)];

  // chance, by hour
  const yc = frame('chance', 'Chance surfers are out (%)', [0, 100], [[0], [100]]);
  for (const i of I) {
    const v = d.consensus.towin[i];
    if (!isNum(v) || v <= 0 || tAt(i) >= T1) continue;
    const [xa, xb] = hourBox(i, 1.5);
    if (xb - xa < 1) continue;
    const fill = v >= th.towinLikely ? 'var(--t3)' : v >= th.towinPossible ? 'var(--t2)' : 'var(--ink-3)';
    svg.append(sv('rect', { x: xa, y: Math.min(yc(v), rows.chance[1] - 2), width: xb - xa, height: Math.max(2, rows.chance[1] - yc(v)), rx: 2, style: `fill:${fill}` }));
  }

  // wave height, with the smallest size that makes a big-wave day
  const hsVals = I.flatMap((i) => [d.consensus.hs[i], d.consensus.hsMax[i]]).filter(isNum);
  const hsTop = niceMax(Math.max(4, ...hsVals), [4, 6, 8, 10, 12, 16, 20]);
  const marks = [[th.big.hs_min_m, true], [th.xxl.hs_min_m, true]].filter(([v]) => v < hsTop);
  const yw = frame('waves', 'Wave height out at sea (m)', [0, hsTop], [[0], ...marks, [hsTop]]);
  const spread = I.some((i) => d.consensus.n[i] >= 2 && isNum(d.consensus.hsMin[i]) && d.consensus.hsMax[i] - d.consensus.hsMin[i] > 0.05);
  ribbon(I.map((i) => (d.consensus.n[i] >= 2 && isNum(d.consensus.hsMax[i]) ? yw(d.consensus.hsMax[i]) : null)), I.map((i) => (d.consensus.n[i] >= 2 && isNum(d.consensus.hsMin[i]) ? yw(d.consensus.hsMin[i]) : null)), 'fill:var(--band)');
  const hsY = I.map((i) => (isNum(d.consensus.hs[i]) ? yw(d.consensus.hs[i]) : null));
  ribbon(hsY, hsY.map((v) => (v == null ? null : rows.waves[1])), 'fill:var(--sea);opacity:0.22');
  line(hsY, 'stroke:var(--ink);stroke-width:2.25');
  const obs = d.buoy.history.filter((o) => isNum(o.hs) && o.t >= T0 && o.t <= T1);
  for (const o of obs) svg.append(sv('circle', { cx: X(o.t), cy: yw(o.hs), r: 3.5, style: 'fill:var(--ink);stroke:var(--card);stroke-width:2' }));

  // wind: speed, and the gusts above it
  const wVals = I.flatMap((i) => [d.wind.speed[i], d.wind.gust[i]]).filter(isNum);
  const wTop = niceMax(Math.max(40, ...wVals), [40, 60, 80, 100, 120, 160]);
  const yv = frame('wind', 'Wind (km/h)', [0, wTop], [[0], [wTop / 2], [wTop]]);
  const sy = I.map((i) => (isNum(d.wind.speed[i]) ? yv(d.wind.speed[i]) : null));
  ribbon(I.map((i) => (isNum(d.wind.gust[i]) ? yv(d.wind.gust[i]) : null)), sy, 'fill:var(--wind);opacity:0.22');
  line(sy, 'stroke:var(--wind);stroke-width:2');

  // time axis
  for (let t = T0; t <= T1; t += 3600) {
    if (Math.round(hr(t)) % 3) continue;
    svg.append(sv('text', { x: X(t), y: H - 6, 'text-anchor': t === T0 ? 'start' : t === T1 ? 'end' : 'middle', class: 'dc-x' }, hm(t)));
  }
  // the hour being read: a soft column through the three rows
  const cross = sv('g', { style: 'fill:var(--ink)' });
  for (const [top, bot] of Object.values(rows)) cross.append(sv('rect', { x: 0, y: top, width: bw, height: bot - top }));
  svg.append(cross);
  wrap.append(svg);
  const last = Math.max(i0, Math.min(i1, idx(T1 - 3600)));
  S.dc = { ML, PW, T0, T1, i0, i1: last, cross, X };

  const key = ['Shaded hours are before sunrise and after sunset.'];
  if (marks.length) key.push(`Dashed: the smallest waves that make a big-wave day (${th.big.hs_min_m} m)${marks.length > 1 ? ` and an XXL day (${th.xxl.hs_min_m} m)` : ''}.`);
  if (spread) key.push('The grey band is how far the forecasts disagree.');
  if (obs.length) key.push('Dots are buoy measurements.');
  key.push('The lighter band over the wind line reaches up to the gusts.');
  $('daychart-note').textContent = key.join(' ');
  renderDayRead();
}

function dayDefaultHour() {
  const x = dayOf(S.day);
  const { i0, i1 } = S.dc;
  const i = x?.ref ? idx(x.ref.t) : idx(x.sun.midnight + 12 * 3600);
  return Math.min(i1, Math.max(i0, i));
}
function renderDayRead() {
  const d = S.d, w = d.wind;
  if (!S.dc) return;
  const i = S.dayHover ?? dayDefaultHour();
  const b = (text) => el('b', { text });
  const sea = isNum(d.consensus.hs[i]) ? `${mft(d.consensus.hs[i])}, ${isNum(d.consensus.tp[i]) ? Math.round(d.consensus.tp[i]) : '–'} s apart` : 'not forecast yet';
  const wind = isNum(w.speed[i]) ? `${compass(w.dir[i])} ${kk(w.speed[i])}${WIND_SHORT[w.sector[i]] ? `, ${WIND_SHORT[w.sector[i]]}` : ''}` : '–';
  clear($('dayread')).append('At ', b(hm(tAt(i))), ': waves ', b(sea), '; wind ', b(wind), '; chance surfers are out ', b(isNum(d.consensus.towin[i]) ? `${d.consensus.towin[i]}%` : '–'), '.');
  const { cross, X } = S.dc;
  cross.setAttribute('transform', `translate(${X(tAt(i)).toFixed(1)},0)`);
  cross.style.opacity = S.dayHover == null ? '0.07' : '0.14';
}
function dayPointer(ev) {
  if (!S.dc) return;
  const { ML, PW, T0, T1, i0, i1 } = S.dc;
  const box = $('daychart').getBoundingClientRect();
  const t = T0 + ((ev.clientX - box.left - ML) / PW) * (T1 - T0);
  S.dayHover = Math.min(i1, Math.max(i0, Math.floor((t - S.d.grid.t0) / 3600)));
  renderDayRead();
}

// 3. right now, and where to see it
function renderNow() {
  const d = S.d, L = d.live;
  const o = d.buoy.ok ? L.obs : null;
  const possible = isNum(L.towin) && L.towin >= d.thresholds.towinPossible;
  $('now-time').textContent = `As of ${dt(L.t)}, Lisbon time`;
  $('now-line').textContent = L.on ? 'Surfers are probably out.' : !L.daylight ? 'Nobody is out: it is dark.' : possible ? 'A few surfers might be out.' : 'Nobody is likely to be out.';
  const wind = isNum(L.wind) ? ` Wind ${compass(L.windDir)} ${kk(L.wind)}${windWord(L.windSector) ? `, ${windWord(L.windSector)}` : ''}.` : '';
  $('now-sub').textContent = `Waves ${mft(L.hs)}, ${L.tp} s apart${o ? `: the buoy off Nazaré measured ${o.hs} m at ${hm(o.t)}` : ', taken from the forecasts because the buoy is not reporting'}.${wind}`;

  const cams = d.links.webcams;
  const camLabel = (w) => w.label.replace('MEO Beachcam · ', 'Webcam: ').replace('YouTube live · ', 'YouTube live: ').replace(' · ', ': ');
  const a = (href, label, note) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer', tip: note || null }, label));
  const main = $('cam-main');
  main.hidden = !cams.length;
  if (cams.length) { main.href = cams[0].url; main.textContent = /fort/i.test(cams[0].label) ? 'Watch the Fort webcam' : 'Watch the live webcam'; }
  clear($('cam-more')).append(...cams.slice(1).map((w) => a(w.url, camLabel(w))));
  clear($('link-more')).append(
    ...d.links.instagram.map((x) => a(`https://www.instagram.com/${encodeURIComponent(x.handle)}/`, `Instagram: @${x.handle}`, x.note)),
    ...d.links.info.map((w) => a(w.url, w.label.replace(' · ', ': '))));
}

// ================================================================================================
// ALL DATA
// ================================================================================================
function renderDayStrip(strip) {
  const d = S.d;
  clear(strip);
  const days = upcoming();
  let seenTrip = false;
  for (const x of days) {
    const firstTrip = x.inTrip && !seenTrip && days[0] !== x;
    if (x.inTrip) seenTrip = true;
    const tierTxt = !x.tier ? '?' : x.tier === 'NO-GO' ? '–' : x.tier;
    strip.append(el('button', {
      class: `chip${firstTrip ? ' sep' : ''}`, type: 'button', role: 'option', 'aria-selected': String(S.day === x.date),
      'data-tier': x.tier ?? '', 'data-trip': x.inTrip ? '1' : '0', 'data-low': x.lowSkill ? '1' : '0',
      'aria-label': `${dlabel(x.date)}: ${x.tier ?? 'no forecast yet'}${x.score != null ? `, score ${Math.round(x.score)}` : ''}${x.lowSkill ? ', more than a week out' : ''}`,
      onclick: () => selectDay(x.date, { range: 'day' }),
    }, el('span', { class: 'wd', text: wd(x.date) }), el('span', { class: 'dn', text: dnum(x.date) }), el('span', { class: 'tr', text: tierTxt }), el('span', { class: 'sc', text: x.score != null ? String(Math.round(x.score)) : '·' })));
  }
  const sel = strip.querySelector('[aria-selected="true"]');
  if (sel) strip.scrollLeft = Math.max(0, sel.offsetLeft - strip.clientWidth / 2 + 24);
}

function renderBlocks() {
  const d = S.d;
  const call = $('call');
  call.dataset.level = d.blocks.call.level;
  clear(call).append(el('b', { tip: 'call', text: { book: 'BOOK', lean: 'LEAN', hold: 'HOLD' }[d.blocks.call.level] ?? '' }), ': ', d.blocks.call.text.replace(/^(Book|Lean|Hold):\s*/, '').replace(/\s*→\s*/g, ' to '));

  const cards = clear($('blockcards'));
  d.blocks.top.forEach((rank, i) => {
    const b = blockOf(rank);
    const flags = [];
    if (b.noForecastDays) flags.push(`${b.noForecastDays}/${b.len} days beyond forecast`);
    else if (b.lowSkillDays) flags.push(`${b.lowSkillDays}/${b.len} days >7 d out`);
    if (b.bigDays) flags.push(`${b.bigDays} BIG+ day${b.bigDays > 1 ? 's' : ''}`);
    cards.append(el('button', { class: 'bcard', type: 'button', 'aria-pressed': String(S.block === rank), onclick: () => selectBlock(rank), 'aria-label': `Stay ${i + 1}: ${dlabel(b.start)} to ${dlabel(b.end)}, score ${b.score} of 100, likely range ${b.lo} to ${b.hi}. ${stayReason(b)}` },
      el('span', { class: 'rk', text: `No. ${i + 1}, ${b.len} days` }),
      el('span', { class: 'dates', text: span(b.start, b.end) }),
      el('span', { class: 'score', tip: 'score' }, String(Math.round(b.score)), el('small', { text: '/100' })),
      el('span', { class: 'bandbar', tip: 'band' }, el('i', { style: `left:${b.lo}%;width:${Math.max(2, b.hi - b.lo)}%` }), el('b', { style: `left:${b.score}%` })),
      el('span', { class: 'band', text: `range ${Math.round(b.lo)}–${Math.round(b.hi)}` }),
      el('span', { class: 'minidays' }, b.days.map((x) => el('span', { 'data-tier': x.tier ?? '', 'data-has': x.has ? '1' : '0', title: `${dlabel(x.date)}: ${x.has ? x.tier : 'no forecast yet'}` }))),
      el('span', { class: 'flags', text: flags.join(', ') || 'inside 7 days' }),
    ));
  });

  renderDayStrip($('daystrip'));
  clear($('striplegend')).append(
    el('span', { class: 'key', tip: 'tier' }, el('i', { class: 'sw', style: 'background:var(--t2)' }), 'BIG'),
    el('span', { class: 'key', tip: 'tier' }, el('i', { class: 'sw', style: 'background:var(--t3)' }), 'XXL'),
    el('span', { class: 'key', tip: 'tier', text: '– no-go' }),
    el('span', { class: 'key', tip: 'lowskill' }, el('i', { class: 'sw', style: 'background:none;border:1px dashed var(--ink-3)' }), '7+ days out'),
    el('span', { class: 'key', tip: 'nofc', text: '? no forecast yet' }),
    el('span', { class: 'key', tip: 'dayscore', text: 'number = day score' }),
  );
  $('skillnote').textContent = `Forecasts more than about ${d.thresholds.lowSkillDays} days out have low skill: read those days as a hint, not a plan. Scores are pulled toward a climatological prior as lead time grows and as the models disagree; "?" days are beyond every model and score on the prior alone.`;

  const tb = clear($('blocktable'));
  tb.append(el('tr', {}, ['Rank', 'Stay', 'Days', 'Score', 'Range', 'Best day', '>7 d', 'No fcst'].map((h) => el('th', { text: h }))));
  for (const b of d.blocks.all) {
    tb.append(el('tr', { class: 'rowbtn', onclick: () => selectBlock(b.rank) },
      el('td', { text: String(b.rank) }), el('td', { text: `${dlabel(b.start)} to ${dlabel(b.end)}` }), el('td', { text: String(b.len) }),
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
function kv(label, value, sub, { wide = false, tip = null, cls = '' } = {}) {
  return el('div', { class: `kv${wide ? ' wide' : ''}${cls ? ` ${cls}` : ''}` }, el('div', { class: 'lbl', text: label, tip }), el('div', { class: 'val', text: value }), sub ? el('div', { class: 'sub', text: sub }) : null);
}

function renderVerdict() {
  const d = S.d;
  const x = dayOf(S.day);
  const body = clear($('verdictbody'));
  if (!x) return;
  const th = d.thresholds;
  $('verdictday').textContent = `${dlabel(x.date)}, ${x.lead === 0 ? 'today' : x.lead > 0 ? `${x.lead} day${x.lead === 1 ? '' : 's'} away` : `${-x.lead} d ago`}${x.inTrip ? '' : ', outside your trip'}`;
  const s = x.sun, r = x.ref;
  const P = dayPlan(x, false);

  body.append(
    el('div', { class: 'vtop' },
      el('div', { class: 'tier', 'data-tier': x.tier ?? '', tip: 'tier' }, x.tier ?? '?', el('small', { text: x.tier ? `${x.agree} of ${x.nModels} forecasts` : 'no data' })),
      el('div', { class: 'window' }, el('div', { class: 'lbl', tip: 'window', text: P.marginal ? 'Best bet, if you go anyway' : 'Be at the Fort' }), el('div', { class: 'val', text: P.value }), el('div', { class: 'why', text: P.why }))),
    el('div', { class: 'meter' },
      el('div', { class: 'row' }, el('span', { tip: 'towin', text: `Chance surfers are out: ${P.level}` }), el('b', { text: isNum(x.towin) ? `${x.towin}%` : '–' })),
      el('div', { class: 'track', 'data-level': P.level, role: 'img', 'aria-label': `Tow-in likelihood ${x.towin ?? 0} percent` }, el('i', { style: `width:${x.towin ?? 0}%` }))),
  );
  if (x.storm) body.append(el('p', { class: 'flag' }, el('b', { text: 'Storm-size sea. ' }), stormText(th)));

  const tidesFull = x.tides.map((e) => `${e.type === 'high' ? 'H' : 'L'} ${hm(e.t)} ${e.h.toFixed(1)}`).join(', ');
  const grid = el('div', { class: 'kvs' });
  if (r) {
    grid.append(
      kv(x.window ? 'Swell at peak' : 'Swell (biggest daylight hour)', `${mft(r.hs)} @ ${r.tp} s`, `${dirTxt(r.dir)}, models ${r.hsMin}–${r.hsMax} m`, { tip: 'waves' }),
      kv('Est. largest faces', faceTxt(r.face), `rough: ±25% (index ${r.si}; BIG ≥ ${th.big.si_min}, XXL ≥ ${th.xxl.si_min})`, { tip: 'faces' }),
      kv('Wind', isNum(r.wind) ? `${compass(r.windDir)} ${kk(r.wind)}` : '–', isNum(r.gust) ? `gusts ${kk(r.gust)}, ${r.windSector ?? ''}` : (r.windSector ?? ''), { tip: 'wind' }),
      kv('Confidence', `${x.lead} d out, ${x.agree}/${x.nModels} agree`, x.lowSkill ? 'low skill beyond about 7 days' : x.scoreSd != null ? `model spread ±${x.scoreSd} pts on score ${x.score}` : `score ${x.score ?? '–'}`, { tip: 'confidence' }));
  }
  grid.append(
    kv(`Tide (m above ${d.tide.datum})`, tidesFull || '–', r ? tidePhrase(r.tideP, r.tideRising) + ' at that hour' : '', { wide: true, tip: 'tide' }),
    kv('Light', `Sunrise ${hm(s.sunrise)}, sunset ${hm(s.sunset)}`, `golden hour ${P.golden}${r?.light ? `; ${r.light.kind} (sun ${r.light.bearing}°, ${r.light.elevation}° up)` : ''}`, { wide: true, tip: 'light' }));
  body.append(grid, el('p', { class: 'note', text: `Fort: ${d.fort.hours}. ${d.fort.note}` }));
}

// ---------------------------------------------------------------- right now
function renderLive() {
  const d = S.d, L = d.live;
  const body = clear($('livebody'));
  $('livetime').textContent = `as of ${dt(L.t)}`;
  const o = d.buoy.ok ? L.obs : null;
  const possible = isNum(L.towin) && L.towin >= d.thresholds.towinPossible;
  const state = L.on ? 'on, teams likely out' : !L.daylight ? 'dark, nobody out' : possible ? 'possible' : 'not on';
  body.append(el('div', { class: 'status', 'data-on': L.on ? '1' : '0' }, el('i'), el('span', { tip: 'signal', text: `Surfers-out signal ${isNum(L.towin) ? L.towin : 0}%: ${state}` })));
  const g = el('div', { class: 'livegrid', style: 'margin-top:8px' });
  if (o) {
    const pct = isNum(o.ratio) ? Math.round((o.ratio - 1) * 100) : null;
    g.append(
      kv(`Buoy observed at ${hm(o.t)}`, mft(o.hs), `${d.buoy.station}${d.buoy.distKm ? `, ${d.buoy.distKm} km away` : ''}, ${ago(o.t, d.generatedAt)}${isNum(o.tp) ? `; ${o.tp} s apart` : ''}${isNum(o.dir) ? `, from ${compass(o.dir)}` : ''}${isNum(o.hmax) ? `, tallest wave ${mft(o.hmax)}` : ''}`, { tip: 'buoy' }),
      kv('Models, same hour', mft(o.modelHs), pct == null ? '' : pct === 0 ? 'buoy matches the models' : `buoy reads ${Math.abs(pct)}% ${pct < 0 ? 'lower' : 'higher'}`, { tip: 'models' }),
      kv('Sea now, buoy-corrected', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)}; period and direction from the models`, { tip: 'corrected' }),
      kv('Sea state tier', L.tier ?? '–', `est. faces ${faceTxt(L.face)}`, { tip: 'tier' }));
  } else {
    g.append(
      kv('Model nowcast (not observed)', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)}, est. faces ${faceTxt(L.face)}`, { tip: 'waves' }),
      kv('Sea state tier', L.tier ?? '–', 'from the models, current hour', { tip: 'tier' }));
  }
  g.append(
    kv('Wind now', isNum(L.wind) ? `${compass(L.windDir)} ${kk(L.wind)}` : '–', isNum(L.gust) ? `gusts ${kk(L.gust)}, ${L.windSector ?? ''}` : '', { tip: 'wind' }),
    kv('Tide now', isNum(L.tideLevel) ? `${L.tideLevel.toFixed(1)} m, ${L.tideRising ? 'rising' : 'falling'}` : '–', `above ${d.tide.datum}`, { tip: 'tide' }));
  body.append(g);
  if (!d.buoy.ok) {
    body.append(el('p', { class: 'note' }, `No live buoy (tried ${d.buoy.attempts.map((a) => a.label).join('; ') || 'none'}). The signal runs on the models’ current hour plus forecast wind. `,
      el('a', { href: 'https://monican.hidrografico.pt/boias.nazare', target: '_blank', rel: 'noopener', text: 'Instituto Hidrográfico buoy page' }), '.'));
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

  // every panel gets an HTML header (title with an explanation, optional note) above its SVG
  const frame = (title, tipKey, note, svg) => stack.append(el('div', { class: 'cp' }, el('div', { class: 'cp-head' }, el('span', { class: 'cp-title', tip: tipKey, text: title }), note ? el('span', { class: 'cp-note', text: note }) : null), svg));
  const panel = ({ title, tip, note, h, domain, ticks, tickFmt = (v) => String(v), draw }) => {
    const H = Math.round(h * (W >= 820 ? 1.45 : big ? 1.25 : 1));
    const top = 5, bot = H - 3;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': title });
    const y = (v) => bot - ((v - domain[0]) / (domain[1] - domain[0])) * (bot - top);
    backdrop(svg, top, bot);
    for (const t of ticks) {
      svg.append(sv('line', { x1: ML, x2: ML + PW, y1: y(t), y2: y(t), style: 'stroke:var(--grid);stroke-width:1' }));
      svg.append(sv('text', { x: ML - 4, y: y(t) + 3.5, 'text-anchor': 'end', class: 'tick' }, tickFmt(t)));
    }
    draw(svg, y, { top, bot });
    frame(title, tip, note, svg);
  };
  const line = (svg, ys, color, width = 2, extra = '') => svg.append(sv('path', { d: path(X, ys), style: `fill:none;stroke:${color};stroke-width:${width};stroke-linejoin:round;stroke-linecap:round;${extra}` }));
  const refLine = (svg, yv) => svg.append(sv('line', { x1: ML, x2: ML + PW, y1: yv, y2: yv, style: 'stroke:var(--ink-2);stroke-width:1.5;stroke-dasharray:6 4' }));

  // 0. tow-in strip
  {
    const H = 34, top = 3, sh = 14;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': 'Chance surfers are out, by hour' });
    backdrop(svg, top, top + sh);
    const bw = Math.max(1, PW / ((T1 - T0) / 3600));
    for (const i of I) {
      const v = d.consensus.towin[i];
      if (!isNum(v) || v < 10) continue;
      const fill = v >= d.thresholds.towinLikely ? 'var(--t3)' : v >= d.thresholds.towinPossible ? 'var(--t2)' : 'var(--t1)';
      svg.append(sv('rect', { x: x(tAt(i)), y: top, width: Math.max(1, bw - (bw > 5 ? 1 : 0)), height: sh, rx: bw > 6 ? 2 : 0, style: `fill:${fill}` }));
    }
    for (const day of d.days) if (day.window && day.window.end > T0 && day.window.start < T1) svg.append(sv('line', { x1: cx(day.window.start), x2: Math.max(cx(day.window.start) + 3, cx(day.window.end)), y1: top + sh + 3.5, y2: top + sh + 3.5, style: 'stroke:var(--ink);stroke-width:2.5;stroke-linecap:round' }));
    // markers on their own row so they never collide with the strip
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
    frame('Chance surfers are out', 'strip', 'tow-in likelihood; the bar marks the best window', svg);
  }

  // 1. wave height: every model, the spread between them, and the buoy
  const hsVals = I.flatMap((i) => [d.consensus.hsMax[i], ...d.models.map((m) => m.hs[i])]).filter(isNum);
  const hsMax = niceMax(Math.max(4, ...hsVals, ...d.buoy.history.filter((o) => o.t >= T0 && o.t <= T1).map((o) => o.hs).filter(isNum)), [4, 6, 8, 10, 12, 16, 20]);
  panel({
    title: 'Wave height (m)', tip: 'cheight', h: 128, domain: [0, hsMax], ticks: [0, hsMax / 2, hsMax],
    note: `dashed: BIG needs ${d.thresholds.big.hs_min_m} m, XXL ${d.thresholds.xxl.hs_min_m} m`,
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
    title: 'Seconds between waves', tip: 'cperiod', note: `peak period; dashed: the canyon works from ${d.thresholds.periodFull} s`, h: 96, domain: [6, tpMax], ticks: [6, 12, tpMax],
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
    title: 'Wave direction (from)', tip: 'cdir', note: `shaded: canyon focus ${d.thresholds.dirOptimal[0]}–${d.thresholds.dirOptimal[1]}°`, h: 86, domain: dirDom, ticks: [270, 315, 360], tickFmt: (v) => ({ 270: 'W', 315: 'NW', 360: 'N' }[v]),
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
    title: 'Wind (km/h)', tip: 'cwind', h: 108, domain: [0, wMax], ticks: [0, wMax / 2, wMax],
    note: PW < 480 ? 'shade = gusts, arrows = blowing to' : 'line = speed, shade = gusts, arrows = blowing to, bright = offshore',
    draw: (svg, y, { top }) => {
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
  {
    const tl = d.tide;
    const tHi = Math.max(...tl.levels);
    panel({
      title: 'Tide', tip: 'ctide', note: `metres above ${tl.datum}`, h: 96, domain: [-0.9, tHi + 0.9], ticks: tHi + 0.9 >= 4 ? [0, 2, 4] : [0, 2],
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
  }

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

  const leg = clear($('legend'));
  for (const m of d.models) leg.append(el('span', { class: 'key', tip: m.tpEst ? 'est' : 'models' }, el('i', { class: 'sw line', style: `border-color:var(${modelColor[m.id]})` }), `${m.label}${m.tpEst ? ' (period est.)' : ''}`));
  leg.append(el('span', { class: 'key', tip: 'spread' }, el('i', { class: 'sw', style: 'background:var(--band);border:1px solid var(--line)' }), 'model spread'));
  if (d.buoy.history.length) leg.append(el('span', { class: 'key', tip: 'buoy' }, el('i', { class: 'sw dot' }), 'buoy measured'));
  leg.append(
    el('span', { class: 'key' }, el('i', { class: 'sw', style: 'background:var(--night);border:1px solid var(--line)' }), 'night'),
    el('span', { class: 'key', tip: 'golden' }, el('i', { class: 'sw', style: 'background:var(--golden)' }), 'golden hour'),
    el('span', { class: 'key', tip: 'window' }, el('i', { class: 'sw line', style: 'border-color:var(--ink)' }), 'best hours'),
  );
  leg.append(el('span', { class: 'key', tip: 'towin' }, el('i', { class: 'sw', style: 'background:var(--t1)' }), el('i', { class: 'sw', style: 'background:var(--t2)' }), el('i', { class: 'sw', style: 'background:var(--t3)' }), 'tow-in: faint / possible / likely'));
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
  const w = d.wind;
  const row = (key, tipKey, value, cls = '') => el('div', { class: `r${cls}` }, el('span', { class: 'k', tip: tipKey }, key), el('span', { class: 'v', text: value }));
  const sw = (style, cls = 'sw line') => el('i', { class: cls, style });
  const windTxt = isNum(w.speed[i]) ? `${compass(w.dir[i])} ${kk(w.speed[i])}` : '–';
  const towTxt = isNum(d.consensus.towin[i]) ? `${d.consensus.towin[i]}%` : '–';
  box.append(el('div', { class: 'when' }, dt(t), el('span', { text: `${S.hover == null ? 'selected day' : lead >= 0 ? `+${lead} h` : `${lead} h`}, est. faces ${faceTxt(d.consensus.face[i])}` })));
  for (const m of d.models) {
    const v = isNum(m.hs[i]) ? `${mft(m.hs[i])} ${isNum(m.tp[i]) ? Math.round(m.tp[i]) : '–'} s ${compass(m.dir[i])}` : 'beyond horizon';
    box.append(row([sw(`border-color:var(${modelColor[m.id]})`), m.label.split(' ')[0]], 'models', v));
  }
  box.append(
    row([sw('border-color:var(--wind)'), 'Wind'], 'wind', `${windTxt}${isNum(w.gust[i]) ? ` g${Math.round(w.gust[i])}` : ''}`),
    row([sw('border-color:var(--tide)'), 'Tide'], 'tide', isNum(d.tide.hourly[i]) ? `${d.tide.hourly[i].toFixed(1)} m` : '–'),
    row([sw('background:var(--t2)', 'sw'), 'Tow-in'], 'towin', `${towTxt}${w.sector[i] ? `, ${w.sector[i]}` : ''}`),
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
      el('td', { text: hm(t) }), ...d.models.map((m) => el('td', { text: num(m.hs[i]) })), el('td', { text: isNum(d.consensus.hs[i]) ? String(ft(d.consensus.hs[i])) : '–' }),
      el('td', { text: num(d.consensus.tp[i], 0) }), el('td', { text: compass(d.consensus.dir[i]) }),
      el('td', { text: num(d.wind.speed[i], 0) }), el('td', { text: isNum(d.wind.speed[i]) ? String(kt(d.wind.speed[i])) : '–' }), el('td', { text: num(d.wind.gust[i], 0) }), el('td', { text: compass(d.wind.dir[i]) }),
      el('td', { text: num(d.tide.hourly[i]) }), el('td', { text: isNum(d.consensus.towin[i]) ? `${d.consensus.towin[i]}%` : '–' })));
  }
}

// ---------------------------------------------------------------- links + footer
function renderLinks() {
  const d = S.d;
  const body = clear($('linksbody'));
  const a = (href, label, note) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', tip: note || null }, label);
  const cam = (w) => a(w.url, w.label.replace('MEO Beachcam · ', 'Webcam: ').replace('YouTube live · ', 'YouTube live: ').replace(' · ', ': '));
  body.append(el('div', { class: 'sub-h', text: 'Webcams' }), el('div', { class: 'pills' }, d.links.webcams.map(cam)));
  body.append(el('div', { class: 'sub-h', text: 'Instagram' }), el('div', { class: 'pills' }, d.links.instagram.map((x) => a(`https://www.instagram.com/${encodeURIComponent(x.handle)}/`, `@${x.handle}`, x.note))));
  body.append(el('div', { class: 'sub-h', text: 'Contest alerts and warnings' }), el('div', { class: 'pills' }, d.links.info.map((w) => a(w.url, w.label.replace(' · ', ': ')))));
}

function renderFooter() {
  const d = S.d;
  const rows = [];
  const down = [];
  let total = 0;
  const row = (ok, name, detail) => {
    total++;
    if (!ok) down.push(name);
    rows.push(el('div', {}, el('span', { class: 'st', 'data-ok': ok ? '1' : '0', text: ok ? 'OK' : 'DOWN' }), el('span', { class: 'nm', text: name }), el('span', { class: 'dt', text: detail })));
  };
  const fetched = d.sources.marine.fetchedAt;
  for (const m of d.models) row(true, `Waves, ${m.label}`, `${m.runInit ? `run ${new Date(m.runInit * 1000).toISOString().slice(5, 13).replace('T', ' ')}Z; ` : ''}fetched ${dt(fetched)}; reaches ${m.lastValid ? dlabel(dateOf(m.lastValid)) : '?'}; grid ${m.gridLat.toFixed(2)}, ${m.gridLon.toFixed(2)}${m.tpEst ? '; peak period estimated from mean period' : ''}`);
  for (const t of d.sources.marine.tried.filter((x) => !x.ok)) row(false, `Waves, ${t.label}`, t.error ?? 'no data');
  row(d.sources.wind.ok, 'Wind, Open-Meteo', d.sources.wind.ok ? `fetched ${dt(d.sources.wind.fetchedAt)}; reaches ${d.sources.wind.lastValid ? dlabel(dateOf(d.sources.wind.lastValid)) : '?'}; ${d.sources.wind.cell} cell` : (d.sources.wind.error ?? 'no data'));
  row(d.buoy.ok, 'Live buoy', d.buoy.ok ? `${d.buoy.station}; last reading ${dt(d.sources.buoy.latest)}; checked ${dt(d.sources.buoy.fetchedAt)}` : `no live feed; checked ${d.sources.buoy.fetchedAt ? dt(d.sources.buoy.fetchedAt) : '–'}; ${d.buoy.attempts.map((x) => `${x.label}: ${x.error}`).join('; ')}`);
  row(true, 'Tide', `harmonic prediction, computed ${dt(d.sources.tide.computedAt)}; ${d.sources.tide.station}`);
  row(true, 'Sun', `SunCalc at the Fort, computed ${dt(d.sources.sun.computedAt)}`);
  clear($('fresh')).append(...rows);
  clear($('freshsum')).append(
    el('span', { class: 'st', 'data-ok': down.length ? '0' : '1', text: down.length ? 'CHECK' : 'OK' }),
    el('span', { tip: 'fresh', text: down.length ? `${total - down.length} of ${total} sources working. Down: ${down.join(', ')}.` : `All ${total} data sources working.` }),
    ` Last update ${dt(d.generatedAt)} Lisbon time.`);
  $('freshdetails').open = !simple() || down.length > 0;
  $('footnote').textContent = 'Wave and wind forecasts: Open-Meteo (ECMWF, NOAA, Météo-France). Tide constants: TICON-4, CC-BY-NC. Typeface: Figtree, SIL Open Font License. The page fetches the newest forecast when you open it and every 15 minutes while it is open; the buoy reading and the phone alerts come from a GitHub Actions job that runs every few hours. Thresholds and their sources are in config.yaml and RESEARCH.md in the repository. Not a safety tool.';
}

// ---------------------------------------------------------------- explanations: hover with a mouse, tap on a phone, focus with a keyboard
const tipbox = $('tipbox');
let tipFor = null;
function showTip(node) {
  tipFor = node;
  tipbox.textContent = node.dataset.tip;
  tipbox.hidden = false;
  const r = node.getBoundingClientRect();
  const w = tipbox.offsetWidth, h = tipbox.offsetHeight;
  const left = Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  // sit above the label so the value it explains stays visible; drop below only when there is no room
  const above = r.top - h - 8;
  tipbox.style.left = `${left}px`;
  tipbox.style.top = `${above >= 8 ? above : r.bottom + 8}px`;
}
function hideTip() { tipFor = null; tipbox.hidden = true; }
const tipTarget = (e) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);
document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') { const n = tipTarget(e); if (n) showTip(n); } });
document.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && tipTarget(e)) hideTip(); });
document.addEventListener('focusin', (e) => { const n = tipTarget(e); if (n && n.matches(':focus-visible')) showTip(n); });
// focus leaving the explained label closes its tip; focus leaving some other element must not close a tip just opened by a tap
document.addEventListener('focusout', (e) => { if (e.target === tipFor) hideTip(); });
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const n = tipTarget(e);
  // on touch, a label explains itself when tapped; taps on buttons and links keep doing their own job
  if (n && (n.classList.contains('info') || !n.closest('button, a'))) { if (tipFor === n) hideTip(); else showTip(n); } else hideTip();
});
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });

// ---------------------------------------------------------------- wiring
document.querySelectorAll('[data-tipkey]').forEach((n) => n.append(info(n.dataset.tipkey)));
$('prevday').append(icon('prev'));
$('nextday').append(icon('next'));
const stepDay = (delta) => {
  const days = upcoming();
  const k = days.findIndex((x) => x.date === S.day);
  const next = days[Math.min(days.length - 1, Math.max(0, k + delta))];
  if (next && next.date !== S.day) selectDay(next.date);
};
$('prevday').addEventListener('click', () => S.d && stepDay(-1));
$('nextday').addEventListener('click', () => S.d && stepDay(1));
// the day-by-day chart behaves as one control: arrow keys move through the days
$('outlook').addEventListener('keydown', (e) => {
  if (!S.d) return;
  const days = upcoming();
  const k = days.findIndex((x) => x.date === S.day);
  const to = e.key === 'ArrowRight' ? k + 1 : e.key === 'ArrowLeft' ? k - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? days.length - 1 : null;
  if (to == null) return;
  e.preventDefault();
  const next = days[Math.min(days.length - 1, Math.max(0, to))];
  if (next) { selectDay(next.date); $('outlook').querySelector('[aria-selected="true"]')?.focus(); }
});
// on a phone the columns are narrow, so a finger can also slide along the chart to move through the days
const outlook = $('outlook');
let scrubbing = false;
const dayUnder = (clientX) => {
  let best = null, gap = Infinity;
  for (const c of outlook.querySelectorAll('.od')) {
    const r = c.getBoundingClientRect();
    const dx = Math.abs(clientX - (r.left + r.width / 2));
    if (dx < gap) { gap = dx; best = c; }
  }
  return best?.dataset.key.slice(4);
};
const scrubTo = (e) => { const date = dayUnder(e.clientX); if (date && date !== S.day) selectDay(date); };
outlook.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' || !S.d) return; scrubbing = true; outlook.setPointerCapture(e.pointerId); scrubTo(e); });
outlook.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e); });
for (const type of ['pointerup', 'pointercancel']) outlook.addEventListener(type, () => { scrubbing = false; });
// the hour chart: point, drag, or use the arrow keys
const dayChart = $('daychart');
dayChart.addEventListener('pointerdown', dayPointer);
dayChart.addEventListener('pointermove', (e) => { if (S.d && (e.pointerType === 'mouse' || e.buttons || e.pressure > 0)) dayPointer(e); });
dayChart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && S.dc) { S.dayHover = null; renderDayRead(); } });
dayChart.addEventListener('keydown', (e) => {
  if (!S.dc) return;
  const { i0, i1 } = S.dc;
  const at = S.dayHover ?? dayDefaultHour();
  const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? i0 : e.key === 'End' ? i1 : e.key === 'Escape' ? null : undefined;
  if (to === undefined) return;
  e.preventDefault();
  S.dayHover = to == null ? null : Math.min(i1, Math.max(i0, to));
  renderDayRead();
});

document.querySelectorAll('.btn.seg[data-range]').forEach((b) => b.addEventListener('click', () => { S.range = b.dataset.range; S.hover = null; renderCharts(); }));
document.querySelectorAll('.modeswitch .btn').forEach((b) => b.addEventListener('click', () => {
  S.mode = b.dataset.mode;
  document.documentElement.dataset.mode = S.mode;
  try { localStorage.setItem('mode', S.mode); } catch (e) { /* private mode */ }
  if (S.d) renderAll();
}));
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
wrap.addEventListener('pointerdown', (e) => { if (tipTarget(e)) return; downX = e.clientX; onPointer(e); });
wrap.addEventListener('pointermove', (e) => { if (S.d && (e.pointerType === 'mouse' || e.buttons || e.pressure > 0)) onPointer(e); });
wrap.addEventListener('pointerup', (e) => {
  // a tap (not a drag) on a multi-day view picks that day
  if (downX != null && Math.abs(e.clientX - downX) < 6 && S.range !== 'day' && S.hover != null && !tipTarget(e)) {
    const date = dateOf(tAt(S.hover));
    if (dayOf(date) && date !== S.day) { S.day = date; renderBlocks(); renderVerdict(); renderCharts(); }
  }
  downX = null;
});
wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { S.hover = null; renderReadout(); placeCross(); } });
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!S.d) return; if (simple()) renderDayChart(); else renderCharts(); }, 120); });
load(true).then(goLive);
setInterval(() => load(false).then(goLive), 5 * 60 * 1000);
setInterval(() => S.d && renderHeader(), 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) goLive(); });
