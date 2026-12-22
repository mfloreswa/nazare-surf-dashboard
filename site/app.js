// Nazaré dashboard front end. Reads data/latest.json (built by GitHub Actions) and renders it.
// Two views: the overview (default: the answer, one day, three charts, plain words, few boxes) and "all data"
// (every model, chart and number). Internally the modes are still called "simple" and "detailed".
// No dependencies; charts are hand-drawn SVG on one shared hourly timeline. All times are Europe/Lisbon.

const TZ = 'Europe/Lisbon';
const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- plain-language explanations (hover or tap)
const TIPS = {
  howto: 'Each card is one possible 3–4 day stay. Pick the stay with the highest score, unless the label says HOLD: then nothing is worth planning around yet.',
  call: 'BOOK: a strong big-wave day is forecast and the forecasts agree. LEAN: promising, not firm. HOLD: nothing worth planning around yet.',
  score: 'How good this stay looks, 0–100. It is mostly the best day of the stay, with a little credit for the next two. About 10 is an average, unknown stretch; 40 or more is rare and worth booking.',
  band: 'The likely range for that score. A wide bar means the dates are far away or the forecasts disagree.',
  scoreband: 'How good each stay looks, 0–100. It is mostly the best day of the stay. About 10 is an average, unknown stretch; 40 or more is rare and worth booking. The bar under the number is the likely range: a wide bar means the dates are far away or the forecasts disagree.',
  tier: 'NO-GO: waves too small for the jet-ski teams. BIG: tow-in size, roughly 10–18 m (35–60 ft) breaking waves. XXL: exceptional, 18 m (60 ft) and up.',
  dayscore: 'How good that single day looks, 0–100: big waves, light wind and daylight together. Above 60 is a very good day.',
  lowskill: 'More than a week ahead, wave forecasts are often wrong. Read these days as a hint, not a plan.',
  nofc: 'No forecast reaches this day yet, so it is scored as an average day for the season.',
  window: 'The hours when surfers are most likely to be out: big enough waves, light wind and daylight at the same time.',
  towin: 'The chance that jet-ski teams are towing surfers into waves. It needs big waves, light or offshore wind, and daylight. 60% or more means likely.',
  waves: 'Wave height out at sea, before the underwater canyon magnifies it, and the seconds between waves. Longer gaps mean more powerful waves: 14 s or more is when Nazaré wakes up.',
  faces: 'A rough guess at the biggest breaking waves at the beach, measured bottom to top. The canyon makes them several times taller than the open-sea height. Could be 25% off either way.',
  wind: 'Offshore wind (blowing from the land, roughly from the east) holds the waves up and keeps them clean. Onshore wind (from the sea) makes a mess: above about 25 km/h nobody surfs.',
  confidence: 'How far ahead this day is, and how many of the three independent forecasts agree on its rating.',
  tide: 'High and low water. The wave tends to work best around mid tide on the way up. The effect is small.',
  light: 'Golden hour is the warm, low light just after sunrise and before sunset. From the Fort in December the sun is behind or beside you all day.',
  strip: 'Hour by hour: the stronger the pink, the more likely a session. The bar underneath marks the best hours of each day.',
  cheight: 'Forecast wave height out at sea. The grey band shows how far the forecasts disagree. Dots are real measurements from the buoy off Nazaré. The dashed lines are the minimum height for a BIG and an XXL day.',
  cperiod: 'Seconds between the biggest waves. Under 12 s the canyon barely magnifies them; 16 s and up is when it gets huge.',
  cdir: 'Where the waves come from. The canyon focuses waves arriving from the west-northwest to northwest: the shaded band.',
  cwind: 'The line is average wind speed; the shading reaches up to the gusts. Arrows show where the wind is blowing to: bright arrows are offshore, which is good.',
  ctide: 'Sea level through the day, in metres above the lowest normal tide.',
  models: 'Three independent wave forecasts: ECMWF (European), GFS (American) and MFWAM (French). When they agree, trust the forecast more.',
  avg: 'The middle value of the three independent wave forecasts.',
  spread: 'The gap between the lowest and highest forecast. Narrow means they agree.',
  buoy: 'A measuring buoy anchored 15 km off Nazaré. It reports wave height only, about 1–3 hours late.',
  golden: 'Warm, low light just after sunrise and just before sunset: the best light for photos.',
  signal: 'The same likelihood score for this very hour, using the buoy off Nazaré and the current wind.',
  corrected: 'The forecast for this hour, nudged up or down by how far off it was at the buoy’s latest reading.',
  est: 'This forecast does not publish the time between the biggest waves, so it is estimated from its average.',
  fresh: 'When each data source was last read. The page is rebuilt every few hours.',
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
const kk = (v) => (isNum(v) ? `${Math.round(v)} km/h (${kt(Math.round(v))} kt)` : '–');
const PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (d) => (isNum(d) ? PTS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16] : '–');
const dirTxt = (d) => (isNum(d) ? `${compass(d)} ${Math.round(d)}°` : '–');
const faceTxt = (f) => (isNum(f) && f >= 3 ? `~${Math.round(f)} m (${ft(f)} ft)` : 'small');
// what the wind is doing, in words a non-surfer can act on
const WIND_WORDS = { calm: 'calm: clean waves', offshore: 'offshore: clean waves', onshore: 'onshore: messy', 'cross-north': 'side wind from the north', 'cross-south': 'side wind from the south' };
const windWord = (s) => WIND_WORDS[s] ?? '';
const WIND_SHORT = { calm: 'calm', offshore: 'offshore', onshore: 'onshore', 'cross-north': 'side wind', 'cross-south': 'side wind' };
function ago(t, now) {
  const m = Math.round((now - t) / 60);
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

// ---------------------------------------------------------------- state
const S = { d: null, day: null, block: null, range: 'all', hover: null, table: false, mode: document.documentElement.dataset.mode === 'detailed' ? 'detailed' : 'simple' };
const simple = () => S.mode === 'simple';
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
    if (first) $('asof').textContent = `Could not load data (${e.message}). The scheduled job may not have run yet.`;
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
    // while there is something to book, open on its best day; under HOLD, open on the next day of the trip
    const actionable = d.blocks.call.level !== 'hold';
    const nextTripDay = d.days.find((x) => x.inTrip && x.date >= d.today && x.tier)?.date;
    S.day = today?.inTrip ? d.today : actionable && bestDay?.tier ? bestDay.date : (nextTripDay ?? d.today);
  }
  renderAll();
}

function renderAll() {
  const easy = simple();
  $('h-blocks').textContent = easy ? 'Should I book Nazaré yet?' : 'Which days to book';
  $('h-verdict').textContent = easy ? 'Pick a day' : 'The day you picked';
  $('h-charts').textContent = easy ? 'Forecast' : 'Hour by hour';
  $('h-links').textContent = easy ? 'Watch live' : 'See it for yourself';
  document.querySelector('.btn.seg[data-range="block"]').textContent = easy ? 'This stay' : 'Block';
  document.querySelector('.btn.seg[data-range="day"]').textContent = easy ? 'This day' : 'Day';
  document.querySelector('.btn.seg[data-range="all"]').textContent = easy ? 'All days' : 'All';
  if (easy && S.range === 'trip') S.range = 'all';
  renderHeader(); renderBlocks(); renderVerdict(); renderLive(); renderCharts(); renderLinks(); renderFooter();
}

// ---------------------------------------------------------------- header
function renderHeader() {
  const d = S.d;
  const now = Date.now() / 1000;
  $('asof').textContent = `Updated ${dt(d.generatedAt)} Lisbon time (${ago(d.generatedAt, now)})`;
  const banner = $('banner');
  const msgs = [];
  if (now - d.generatedAt > 6 * 3600) msgs.push(`Data is ${ago(d.generatedAt, now).replace(' ago', '')} old: the scheduled update is overdue.`);
  if (!d.models.length) msgs.push('No wave forecast is available right now.');
  if (d.sources.marine.stale) msgs.push('Wave forecasts: the last update failed, showing the previous one.');
  if (d.sources.wind.stale || !d.sources.wind.ok) msgs.push('Wind: source unavailable, so the ratings ignore wind until it returns.');
  banner.hidden = !msgs.length;
  banner.textContent = msgs.join(' ');
  const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
  $('theme').textContent = dark ? '☀' : '☾';
  document.querySelectorAll('.modeswitch .btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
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

function stayReason(b) {
  const best = dayOf(b.bestDay);
  if (b.noForecastDays === b.len) return 'Too far out to forecast';
  if (b.bigDays) return `${best?.tier ?? 'BIG'} day on ${dlabel(b.bestDay)}`;
  if (b.noForecastDays) return 'Partly too far out to forecast';
  if (b.lowSkillDays) return 'Over a week away: unreliable';
  return 'No big day forecast';
}

function renderDayStrip(strip) {
  const d = S.d;
  const easy = simple();
  clear(strip);
  const days = d.days.filter((x) => x.date >= d.today);
  let seenTrip = false;
  for (const x of days) {
    const firstTrip = x.inTrip && !seenTrip && days[0] !== x;
    if (x.inTrip) seenTrip = true;
    const tierTxt = !x.tier ? '?' : x.tier === 'NO-GO' ? (easy ? '' : '–') : x.tier;
    strip.append(el('button', {
      class: `chip${firstTrip ? ' sep' : ''}`, type: 'button', role: 'option', 'aria-selected': String(S.day === x.date),
      'data-tier': x.tier ?? '', 'data-trip': x.inTrip ? '1' : '0', 'data-low': x.lowSkill ? '1' : '0',
      'aria-label': `${dlabel(x.date)}: ${x.tier ?? 'no forecast yet'}${x.score != null ? `, score ${Math.round(x.score)}` : ''}${x.lowSkill ? ', more than a week out' : ''}`,
      onclick: () => selectDay(x.date, { range: 'day' }),
    }, el('span', { class: 'wd', text: wd(x.date) }), el('span', { class: 'dn', text: dnum(x.date) }), el('span', { class: 'tr', text: tierTxt }), el('span', { class: 'sc adv', text: x.score != null ? String(Math.round(x.score)) : '·' })));
  }
  const sel = strip.querySelector('[aria-selected="true"]');
  if (sel) strip.scrollLeft = Math.max(0, sel.offsetLeft - strip.clientWidth / 2 + 24);
  return days;
}

function renderBlocksOverview() {
  const d = S.d, c = d.blocks.call;
  const box = clear($('ovblocks'));
  const text = c.text.replace(/^(Book|Lean|Hold):\s*/, '');
  const cut = text.indexOf('. ');
  box.append(
    el('div', {}, el('span', { class: 'hero-tag', 'data-level': c.level, text: { book: 'BOOK', lean: 'LEAN', hold: 'HOLD' }[c.level] ?? '' }), info('call')),
    el('p', { class: 'hero-h', text: cut > 0 ? text.slice(0, cut + 1) : text }),
    cut > 0 ? el('p', { class: 'hero-p', text: text.slice(cut + 2) }) : null,
    el('div', { class: 'list-h' }, el('span', { text: 'Best stays so far' }), el('span', {}, 'Score out of 100', info('scoreband'))),
  );
  d.blocks.top.forEach((rank, i) => {
    const b = blockOf(rank);
    const dates = mon(b.start) === mon(b.end) ? `${dnum(b.start)}–${dnum(b.end)} ${mon(b.end)}` : `${dnum(b.start)} ${mon(b.start)} – ${dnum(b.end)} ${mon(b.end)}`;
    box.append(el('button', { class: 'stay', type: 'button', 'aria-pressed': String(S.block === rank && S.range === 'block'), onclick: () => selectBlock(rank), 'aria-label': `Stay ${i + 1}: ${dlabel(b.start)} to ${dlabel(b.end)}, score ${Math.round(b.score)} of 100, likely range ${Math.round(b.lo)} to ${Math.round(b.hi)}. ${stayReason(b)}` },
      el('span', { class: 'n', text: String(i + 1) }),
      el('span', { class: 'main' }, el('b', {}, dates, el('i', { text: `${b.len} days` })), el('small', { text: stayReason(b) })),
      el('span', { class: 'sc' }, el('b', {}, String(Math.round(b.score)), el('small', { text: '/100' })), el('span', { class: 'bandbar' }, el('i', { style: `left:${b.lo}%;width:${Math.max(3, b.hi - b.lo)}%` }), el('b', { style: `left:${b.score}%` })))));
  });
  const days = renderDayStrip($('ovstrip'));
  const notes = [];
  if (days.some((x) => x.tier === 'BIG' || x.tier === 'XXL')) notes.push('Pink: big-wave day');
  if (days.some((x) => x.lowSkill)) notes.push('Faded: over a week away, less reliable');
  $('ovcaption').textContent = notes.join(' · ');
}

function renderBlocks() {
  if (simple()) return renderBlocksOverview();
  const d = S.d;
  const call = $('call');
  call.dataset.level = d.blocks.call.level;
  clear(call).append(el('b', { tip: 'call', text: { book: 'BOOK', lean: 'LEAN', hold: 'HOLD' }[d.blocks.call.level] ?? '' }), ' · ', d.blocks.call.text.replace(/^(Book|Lean|Hold):\s*/, ''));

  const cards = clear($('blockcards'));
  d.blocks.top.forEach((rank, i) => {
    const b = blockOf(rank);
    const flags = [];
    if (b.noForecastDays) flags.push(`${b.noForecastDays}/${b.len} days beyond forecast`);
    else if (b.lowSkillDays) flags.push(`${b.lowSkillDays}/${b.len} days >7 d out`);
    if (b.bigDays) flags.push(`${b.bigDays} BIG+ day${b.bigDays > 1 ? 's' : ''}`);
    cards.append(el('button', { class: 'bcard', type: 'button', 'aria-pressed': String(S.block === rank), onclick: () => selectBlock(rank), 'aria-label': `Stay ${i + 1}: ${dlabel(b.start)} to ${dlabel(b.end)}, score ${b.score} of 100, likely range ${b.lo} to ${b.hi}. ${stayReason(b)}` },
      el('span', { class: 'rk', text: `#${i + 1} · ${b.len} days` }),
      el('span', { class: 'dates', text: `${dnum(b.start)} ${mon(b.start)} → ${dnum(b.end)} ${mon(b.end)}` }),
      el('span', { class: 'score', tip: 'score' }, String(Math.round(b.score)), el('small', { text: '/100' })),
      el('span', { class: 'bandbar', tip: 'band' }, el('i', { style: `left:${b.lo}%;width:${Math.max(2, b.hi - b.lo)}%` }), el('b', { style: `left:${b.score}%` })),
      el('span', { class: 'band', text: `band ${Math.round(b.lo)}–${Math.round(b.hi)}` }),
      el('span', { class: 'minidays' }, b.days.map((x) => el('span', { 'data-tier': x.tier ?? '', 'data-has': x.has ? '1' : '0', title: `${dlabel(x.date)}: ${x.has ? x.tier : 'no forecast yet'}` }))),
      el('span', { class: 'flags', text: flags.join(' · ') || 'inside 7 days' }),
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
function kv(label, value, sub, { wide = false, tip = null, cls = '' } = {}) {
  return el('div', { class: `kv${wide ? ' wide' : ''}${cls ? ` ${cls}` : ''}` }, el('div', { class: 'lbl', text: label, tip }), el('div', { class: 'val', text: value }), sub ? el('div', { class: 'sub', text: sub }) : null);
}

function renderVerdict() {
  const d = S.d;
  const x = dayOf(S.day);
  const body = clear($('verdictbody'));
  if (!x) return;
  const th = d.thresholds;
  $('verdictday').textContent = `${dlabel(x.date)} · ${x.lead === 0 ? 'today' : x.lead > 0 ? `${x.lead} day${x.lead === 1 ? '' : 's'} away` : `${-x.lead} d ago`}${x.inTrip ? '' : ' · outside your trip'}`;
  const s = x.sun;
  const golden = `${hm(s.sunrise)}–${hm(s.goldenAmEnd)} and ${hm(s.goldenPmStart)}–${hm(s.sunset)}`;
  const r = x.ref;

  let winVal, winWhy;
  if (!x.tier) {
    winVal = 'No forecast yet';
    winWhy = `This day is ${x.lead} days away, further than any forecast reaches. Waves and wind will appear as it gets closer.`;
  } else if (x.window) {
    winVal = x.window.label;
    if (x.tier === 'NO-GO') winWhy = `Below big-wave size, so a full session is unlikely. If anyone is out, it will be around ${hm(x.window.peakHour)}.`;
    else winWhy = simple() ? `Surfers are most likely out around ${hm(x.window.peakHour)}.` : `Peak near ${hm(x.window.peakHour)}${r ? ` · ${tidePhrase(r.tideP, r.tideRising)}` : ''}${r?.light ? ` · ${r.light.kind}` : ''}`;
  } else {
    winVal = 'No session expected';
    const why = x.tier === 'NO-GO'
      ? (r ? `Waves too small for the jet-ski teams (${r.hs} m, ${r.tp} s apart).` : 'Waves too small for the jet-ski teams.')
      : r && r.windFactor <= 0.35 ? `Big enough, but the wind ruins it: ${compass(r.windDir)} ${kk(r.wind)}.`
      : r && isNum(r.vis) && r.vis < 5000 ? 'Big enough, but visibility is poor.' : 'Waves, wind and daylight do not line up.';
    winWhy = `${why} Best light for photos: ${golden}.`;
  }
  if (x.tier && x.lowSkill) winWhy += ' More than a week away, so expect this to change.';
  const level = !isNum(x.towin) ? 'unlikely' : x.towin >= th.towinLikely ? 'likely' : x.towin >= th.towinPossible ? 'possible' : 'unlikely';
  const marginal = x.window && (x.tier === 'NO-GO' || (isNum(x.towin) && x.towin < th.towinPossible));

  if (simple()) {
    const away = x.lead === 0 ? 'today' : x.lead === 1 ? 'tomorrow' : x.lead > 0 ? `${x.lead} days away` : 'past';
    const fact = (label, tipKey, main, sub) => el('div', {}, el('dt', {}, label, tipKey ? info(tipKey) : null), el('dd', {}, el('b', { text: main }), sub ? el('small', { text: sub }) : null));
    body.append(
      el('div', { class: 'dayhead' }, el('h3', {}, dlabel(x.date), el('span', { text: `${away}${x.inTrip ? '' : ' · before your trip'}` })),
        el('span', { style: 'display:inline-flex;align-items:center' }, el('span', { class: 'tierpill', 'data-tier': x.tier ?? '', text: x.tier ?? 'No forecast' }), info('tier'))),
      el('div', { class: 'when-l' }, marginal ? 'Best bet, if you go anyway' : 'Be at the Fort', info('window')),
      el('div', { class: 'when-v', text: winVal }),
      el('p', { class: 'why', text: winWhy }),
    );
    if (x.tier) body.append(el('div', { class: 'chance' },
      el('div', { class: 'row' }, el('span', {}, `Chance surfers are out: ${level}`, info('towin')), el('b', { text: isNum(x.towin) ? `${x.towin}%` : '–' })),
      el('div', { class: 'track', 'data-level': level, role: 'img', 'aria-label': `Chance surfers are out: ${x.towin ?? 0} percent` }, el('i', { style: `width:${x.towin ?? 0}%` }))));
    if (x.storm) body.append(el('div', { class: 'flag', text: `Storm-size sea (forecasts reach ${th.stormHs} m or more). Waves this big usually arrive with their own gale: sessions are doubtful and the road to the Fort can close. Check the IPMA warnings.` }));
    const facts = el('dl', { class: 'facts' });
    if (r) {
      facts.append(
        fact('Waves', 'waves', `${mft(r.hs)} · ${r.tp} s apart`, `from the ${compass(r.dir)} · breaking waves about ${faceTxt(r.face).replace('~', '')}`),
        fact('Wind', 'wind', isNum(r.wind) ? `${compass(r.windDir)} ${kk(r.wind)}` : '–', windWord(r.windSector)),
        fact('Confidence', 'confidence', `${x.agree} of ${x.nModels} forecasts agree`, x.lowSkill ? 'more than a week away: unreliable' : `${away}: forecasts this close are usually right`));
    }
    facts.append(
      fact('Daylight', 'light', `${hm(s.sunrise)}–${hm(s.sunset)}`, `golden hour ${golden}`),
      fact('Tides', 'tide', x.tides.map((e) => `${e.type === 'high' ? 'High' : 'Low'} ${hm(e.t)}`).join(' · ') || '–', ''));
    body.append(facts, el('p', { class: 'fortnote', text: d.fort.short ?? `Fort: ${d.fort.hours}.` }));
    return;
  }

  body.append(
    el('div', { class: 'vtop' },
      el('div', { class: 'tier', 'data-tier': x.tier ?? '', tip: 'tier' }, x.tier ?? '?', el('small', { text: x.tier ? `${x.agree} of ${x.nModels} forecasts` : 'no data' })),
      el('div', { class: 'window' }, el('div', { class: 'lbl', tip: 'window', text: marginal ? 'Best bet, if you go anyway' : 'Be at the Fort' }), el('div', { class: 'val', text: winVal }), el('div', { class: 'why', text: winWhy }))),
    el('div', { class: 'meter' },
      el('div', { class: 'row' }, el('span', { tip: 'towin', text: `Chance surfers are out · ${level}` }), el('b', { text: isNum(x.towin) ? `${x.towin}%` : '–' })),
      el('div', { class: 'track', 'data-level': level, role: 'img', 'aria-label': `Tow-in likelihood ${x.towin ?? 0} percent` }, el('i', { style: `width:${x.towin ?? 0}%` }))),
  );
  if (x.storm) body.append(el('div', { class: 'flag', text: `Storm-size sea (forecasts reach ${th.stormHs} m or more). Waves this big usually arrive with their own gale: sessions are doubtful and the road to the Fort can close. Check the IPMA warnings.` }));

  const tidesFull = x.tides.map((e) => `${e.type === 'high' ? 'H' : 'L'} ${hm(e.t)} ${e.h.toFixed(1)}`).join(' · ');
  const grid = el('div', { class: 'kvs' });
  if (r) {
    grid.append(
      kv(x.window ? 'Swell at peak' : 'Swell (biggest daylight hour)', `${mft(r.hs)} @ ${r.tp} s`, `${dirTxt(r.dir)} · models ${r.hsMin}–${r.hsMax} m`, { tip: 'waves' }),
      kv('Est. largest faces', faceTxt(r.face), `rough: ±25% (index ${r.si}; BIG ≥ ${th.big.si_min}, XXL ≥ ${th.xxl.si_min})`, { tip: 'faces' }),
      kv('Wind', isNum(r.wind) ? `${compass(r.windDir)} ${kk(r.wind)}` : '–', isNum(r.gust) ? `gusts ${kk(r.gust)} · ${r.windSector ?? ''}` : (r.windSector ?? ''), { tip: 'wind' }),
      kv('Confidence', `${x.lead} d out · ${x.agree}/${x.nModels} agree`, x.lowSkill ? 'low skill beyond ~7 days' : x.scoreSd != null ? `model spread ±${x.scoreSd} pts on score ${x.score}` : `score ${x.score ?? '–'}`, { tip: 'confidence' }));
  }
  grid.append(
    kv(`Tide (m above ${d.tide.datum})`, tidesFull || '–', r ? tidePhrase(r.tideP, r.tideRising) + ' at that hour' : '', { wide: true, tip: 'tide' }),
    kv('Light', `Sunrise ${hm(s.sunrise)} · sunset ${hm(s.sunset)}`, `golden hour ${golden}${r?.light ? ` · ${r.light.kind} (sun ${r.light.bearing}°, ${r.light.elevation}° up)` : ''}`, { wide: true, tip: 'light' }));
  body.append(grid, el('p', { class: 'note', text: `Fort: ${d.fort.hours}. ${d.fort.note}` }));
}

// ---------------------------------------------------------------- right now
function renderLive() {
  const d = S.d, L = d.live;
  const body = clear($('livebody'));
  $('livetime').textContent = `as of ${dt(L.t)}`;
  const o = d.buoy.ok ? L.obs : null;
  const possible = isNum(L.towin) && L.towin >= d.thresholds.towinPossible;
  if (simple()) {
    const headline = L.on ? 'Surfers are probably out right now.' : !L.daylight ? 'Nobody is out: it is dark.' : possible ? 'A few surfers might be out.' : 'Nobody is likely to be out.';
    const fact = (label, tipKey, main, sub) => el('div', {}, el('dt', {}, label, tipKey ? info(tipKey) : null), el('dd', {}, el('b', { text: main }), sub ? el('small', { text: sub }) : null));
    body.append(
      el('div', { class: 'nowline', 'data-on': L.on ? '1' : '0' }, el('i', { class: 'dot' }), headline),
      el('dl', { class: 'facts' },
        fact('Waves', o ? 'buoy' : 'waves', `${mft(L.hs)} · ${L.tp} s apart`, o ? `the buoy off Nazaré measured ${o.hs} m at ${hm(o.t)}` : 'from the forecasts: the buoy is not reporting'),
        fact('Wind', 'wind', isNum(L.wind) ? `${compass(L.windDir)} ${kk(L.wind)}` : '–', windWord(L.windSector))));
    return;
  }
  const state = L.on ? 'ON: teams likely out' : !L.daylight ? 'Dark: nobody out' : possible ? 'Possible' : 'Not on';
  body.append(el('div', { class: 'status', 'data-on': L.on ? '1' : '0' }, el('i'), el('span', { tip: 'signal', text: `Surfers-out signal ${isNum(L.towin) ? L.towin : 0}% · ${state}` })));
  const g = el('div', { class: 'livegrid', style: 'margin-top:8px' });
  if (o) {
    const pct = isNum(o.ratio) ? Math.round((o.ratio - 1) * 100) : null;
    g.append(
      kv(`Buoy observed · ${hm(o.t)}`, mft(o.hs), `${d.buoy.station}${d.buoy.distKm ? ` · ${d.buoy.distKm} km away` : ''} · ${ago(o.t, d.generatedAt)} · wave height only`, { tip: 'buoy' }),
      kv('Models, same hour', mft(o.modelHs), pct == null ? '' : pct === 0 ? 'buoy matches the models' : `buoy reads ${Math.abs(pct)}% ${pct < 0 ? 'lower' : 'higher'}`, { tip: 'models' }),
      kv('Sea now · buoy-corrected', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)} · period and direction from the models`, { tip: 'corrected' }),
      kv('Sea state tier', L.tier ?? '–', `est. faces ${faceTxt(L.face)}`, { tip: 'tier' }));
  } else {
    g.append(
      kv('Model nowcast (not observed)', `${mft(L.hs)} @ ${L.tp} s`, `${dirTxt(L.dir)} · est. faces ${faceTxt(L.face)}`, { tip: 'waves' }),
      kv('Sea state tier', L.tier ?? '–', 'from the models, current hour', { tip: 'tier' }));
  }
  g.append(
    kv('Wind now', isNum(L.wind) ? `${compass(L.windDir)} ${kk(L.wind)}` : '–', isNum(L.gust) ? `gusts ${kk(L.gust)} · ${L.windSector ?? ''}` : '', { tip: 'wind' }),
    kv('Tide now', isNum(L.tideLevel) ? `${L.tideLevel.toFixed(1)} m ${L.tideRising ? '↑ rising' : '↓ falling'}` : '–', `above ${d.tide.datum}`, { tip: 'tide' }));
  body.append(g);
  if (!d.buoy.ok) {
    body.append(el('p', { class: 'note' }, `No live buoy (tried ${d.buoy.attempts.map((a) => a.label).join('; ') || 'none'}). The signal runs on the models’ current hour plus forecast wind. `,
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
  const easy = simple();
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
  // in the overview, night and golden-hour bands are drawn only when a day is wide enough to read them
  const shade = !easy || spanDays <= 4.5;
  const backdrop = (svg, top, bot) => {
    const h = bot - top;
    const rect = (a, b, fill) => { if (b > T0 && a < T1) svg.append(sv('rect', { x: cx(a), y: top, width: Math.max(0, cx(b) - cx(a)), height: h, style: `fill:${fill}` })); };
    for (const [date, s] of sunDays) {
      if (shade) {
        rect(s.midnight, s.sunrise, 'var(--night)');
        rect(s.sunset, s.midnight + 86400, 'var(--night)');
        rect(s.sunrise, s.goldenAmEnd, 'var(--golden)');
        rect(s.goldenPmStart, s.sunset, 'var(--golden)');
      }
      if (date === S.day && spanDays > 1.5) svg.append(sv('rect', { x: cx(s.midnight), y: top, width: cx(s.midnight + 86400) - cx(s.midnight), height: h, style: easy ? 'fill:var(--band)' : 'fill:none;stroke:var(--ink-2);stroke-width:1' }));
      if (s.midnight > T0 && s.midnight < T1) svg.append(sv('line', { x1: x(s.midnight), x2: x(s.midnight), y1: top, y2: bot, style: 'stroke:var(--grid);stroke-width:1' }));
    }
    if (now > T0 && now < T1) svg.append(sv('line', { x1: x(now), x2: x(now), y1: top, y2: bot, style: 'stroke:var(--ink-2);stroke-width:1' }));
  };

  // every panel gets an HTML header (title with an explanation, optional note) above its SVG
  const key = (swatch, label) => el('span', { class: 'key' }, swatch, label);
  const sw = (style, cls = 'sw') => el('i', { class: cls, style });
  const frame = (title, tipKey, note, svg) => stack.append(el('div', { class: 'cp' }, el('div', { class: 'cp-head' }, el('span', { class: 'cp-title' }, title, info(tipKey)), note ? el('span', { class: 'cp-note' }, note) : null), svg));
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
    frame('Chance surfers are out', 'strip', easy ? [key(sw('background:var(--t2)'), 'possible'), key(sw('background:var(--t3)'), 'likely'), key(sw('border-color:var(--ink)', 'sw line'), 'best hours')] : 'tow-in likelihood · bar = best window', svg);
  }

  // 1. wave height: the average with its spread (simple), or every model (detailed), plus the buoy
  const hsVals = I.flatMap((i) => [d.consensus.hsMax[i], ...d.models.map((m) => m.hs[i])]).filter(isNum);
  const hsMax = niceMax(Math.max(4, ...hsVals, ...d.buoy.history.filter((o) => o.t >= T0 && o.t <= T1).map((o) => o.hs).filter(isNum)), [4, 6, 8, 10, 12, 16, 20]);
  panel({
    title: 'Wave height (m)', tip: 'cheight', h: easy ? 150 : 128, domain: [0, hsMax], ticks: [0, hsMax / 2, hsMax],
    note: easy
      ? [key(sw('border-color:var(--s1)', 'sw line'), 'forecast'), d.buoy.history.some((o) => o.t >= T0 && o.t <= T1) ? key(sw('', 'sw dot'), 'measured') : null, key(sw('border-color:var(--ink-2);border-top-style:dashed', 'sw line'), 'minimum for BIG and XXL')]
      : `dashed: BIG needs ${d.thresholds.big.hs_min_m} m, XXL ${d.thresholds.xxl.hs_min_m} m`,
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
      if (easy) line(svg, I.map((i) => (isNum(d.consensus.hs[i]) ? y(d.consensus.hs[i]) : null)), 'var(--s1)', 2.5);
      else for (const m of d.models) line(svg, I.map((i) => (isNum(m.hs[i]) ? y(m.hs[i]) : null)), `var(${modelColor[m.id]})`);
      for (const o of d.buoy.history) if (isNum(o.hs) && o.t >= T0 && o.t <= T1) svg.append(sv('circle', { cx: x(o.t), cy: y(o.hs), r: 4, style: 'fill:var(--ink);stroke:var(--card);stroke-width:2' }));
    },
  });

  if (!easy) {
    // 2. peak period
    const tpVals = I.flatMap((i) => d.models.map((m) => m.tp[i])).filter(isNum);
    const tpMax = niceMax(Math.max(18, ...tpVals), [18, 20, 22, 24, 26]);
    panel({
      title: 'Seconds between waves', tip: 'cperiod', note: `peak period · dashed: canyon works from ${d.thresholds.periodFull} s`, h: 96, domain: [6, tpMax], ticks: [6, 12, tpMax],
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
  }

  // 4. wind
  const wVals = I.flatMap((i) => [d.wind.speed[i], d.wind.gust[i]]).filter(isNum);
  const wMax = niceMax(Math.max(40, ...wVals), [40, 60, 80, 100, 120, 160]);
  panel({
    title: 'Wind (km/h)', tip: easy ? 'wind' : 'cwind', h: 108, domain: [0, wMax], ticks: [0, wMax / 2, wMax],
    note: easy
      ? [key(sw('border-color:var(--wind)', 'sw line'), 'speed'), key(sw('background:var(--wind);opacity:0.3'), 'gusts'), key(sw('background:var(--good)'), 'good: calm or offshore')]
      : PW < 480 ? 'shade = gusts · arrows = blowing to' : 'line = speed · shade = gusts · arrows = blowing to · bright = offshore',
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
      if (easy) {
        // one question answered at a glance: when is the wind good? (calm, or blowing from the land)
        const bw = PW / ((T1 - T0) / 3600);
        for (let k = 0; k < I.length; k++) {
          const sec = d.wind.sector[I[k]];
          const wdt = Math.min(bw + 0.5, ML + PW - X[k]);
          if ((sec === 'offshore' || sec === 'calm') && d.wind.factor[I[k]] >= 0.7 && wdt > 0) svg.append(sv('rect', { x: X[k], y: bot - 4, width: wdt, height: 4, style: 'fill:var(--good)' }));
        }
        return;
      }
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

  if (!easy) {
    // 5. tide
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

  // the overview labels each chart in its own header; the full view keeps one legend row
  $('chartcaption').textContent = `Drag across the charts to read any hour.${shade ? ' Dark bands are night; gold bands are golden hour.' : ' Tap a day to look at it closely.'}`;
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
  if (simple()) {
    const b = (text) => el('b', { text });
    box.append(el('div', { class: 'readline' }, b(dt(t)), ': waves ', b(isNum(d.consensus.hs[i]) ? `${mft(d.consensus.hs[i])}, ${isNum(d.consensus.tp[i]) ? Math.round(d.consensus.tp[i]) : '–'} s apart` : 'not forecast yet'),
      ' · wind ', b(`${windTxt}${WIND_SHORT[w.sector[i]] ? `, ${WIND_SHORT[w.sector[i]]}` : ''}`), ' · surfers out ', b(towTxt)));
    return;
  }
  box.append(el('div', { class: 'when' }, dt(t), el('span', { text: `${S.hover == null ? 'selected day' : lead >= 0 ? `+${lead} h` : `${lead} h`} · est. faces ${faceTxt(d.consensus.face[i])}` })));
  for (const m of d.models) {
    const v = isNum(m.hs[i]) ? `${mft(m.hs[i])} ${isNum(m.tp[i]) ? Math.round(m.tp[i]) : '–'} s ${compass(m.dir[i])}` : 'beyond horizon';
    box.append(row([sw(`border-color:var(${modelColor[m.id]})`), m.label.split(' ')[0]], 'models', v));
  }
  box.append(
    row([sw('border-color:var(--wind)'), 'Wind'], 'wind', `${windTxt}${isNum(w.gust[i]) ? ` g${Math.round(w.gust[i])}` : ''}`),
    row([sw('border-color:var(--tide)'), 'Tide'], 'tide', isNum(d.tide.hourly[i]) ? `${d.tide.hourly[i].toFixed(1)} m` : '–'),
    row([sw('background:var(--t2)', 'sw'), 'Tow-in'], 'towin', `${towTxt}${w.sector[i] ? ` · ${w.sector[i]}` : ''}`),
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
  const show = S.table && !simple();
  $('tabletoggle').setAttribute('aria-pressed', String(S.table));
  view.hidden = !show;
  if (!show) return;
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
  const a = (href, label, note) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', tip: note || null }, label);
  const cam = (w) => a(w.url, w.label.replace('MEO Beachcam · ', 'Webcam: ').replace('YouTube live · ', 'YouTube live: '));
  const ig = d.links.instagram.map((x) => a(`https://www.instagram.com/${encodeURIComponent(x.handle)}/`, `@${x.handle}`, x.note));
  const other = d.links.info.map((w) => a(w.url, w.label));
  if (simple()) {
    body.append(
      el('div', { class: 'cams' }, d.links.webcams.slice(0, 4).map(cam)),
      el('details', { class: 'more' }, el('summary', { text: 'More: Instagram accounts, contest alerts, weather warnings' }),
        el('div', { class: 'sub-h', text: 'People who post from the cliff' }), el('div', { class: 'pills' }, ig),
        el('div', { class: 'sub-h', text: 'Alerts, warnings and other cams' }), el('div', { class: 'pills' }, [...other, ...d.links.webcams.slice(4).map(cam)])));
    return;
  }
  body.append(el('div', { class: 'sub-h', text: 'Webcams' }), el('div', { class: 'pills' }, d.links.webcams.map(cam)));
  body.append(el('div', { class: 'sub-h', text: 'Instagram' }), el('div', { class: 'pills' }, ig));
  body.append(el('div', { class: 'sub-h', text: 'Contest alerts and warnings' }), el('div', { class: 'pills' }, other));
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
  for (const m of d.models) row(true, `Waves · ${m.label}`, `${m.runInit ? `run ${new Date(m.runInit * 1000).toISOString().slice(5, 13).replace('T', ' ')}Z · ` : ''}fetched ${dt(fetched)} · reaches ${m.lastValid ? dlabel(dateOf(m.lastValid)) : '?'} · grid ${m.gridLat.toFixed(2)}, ${m.gridLon.toFixed(2)}${m.tpEst ? ' · peak period estimated from mean period' : ''}`);
  for (const t of d.sources.marine.tried.filter((x) => !x.ok)) row(false, `Waves · ${t.label}`, t.error ?? 'no data');
  row(d.sources.wind.ok, 'Wind · Open-Meteo', d.sources.wind.ok ? `fetched ${dt(d.sources.wind.fetchedAt)} · reaches ${d.sources.wind.lastValid ? dlabel(dateOf(d.sources.wind.lastValid)) : '?'} · ${d.sources.wind.cell} cell` : (d.sources.wind.error ?? 'no data'));
  row(d.buoy.ok, 'Live buoy', d.buoy.ok ? `${d.buoy.station} · last reading ${dt(d.sources.buoy.latest)} · checked ${dt(d.sources.buoy.fetchedAt)}` : `no live feed · checked ${d.sources.buoy.fetchedAt ? dt(d.sources.buoy.fetchedAt) : '–'} · ${d.buoy.attempts.map((x) => `${x.label}: ${x.error}`).join('; ')}`);
  row(true, 'Tide', `harmonic prediction, computed ${dt(d.sources.tide.computedAt)} · ${d.sources.tide.station}`);
  row(true, 'Sun', `SunCalc at the Fort, computed ${dt(d.sources.sun.computedAt)}`);
  clear($('fresh')).append(...rows);
  clear($('freshsum')).append(
    el('span', { class: 'st', 'data-ok': down.length ? '0' : '1', text: down.length ? 'CHECK' : 'OK' }),
    el('span', { tip: 'fresh', text: down.length ? `${total - down.length} of ${total} sources working. Down: ${down.join(', ')}.` : `All ${total} data sources working.` }),
    ` Last update ${dt(d.generatedAt)} Lisbon.`);
  $('freshdetails').open = !simple() || down.length > 0;
  $('footnote').textContent = 'Wave and wind forecasts: Open-Meteo (ECMWF, NOAA, Météo-France). Tide constants: TICON-4, CC-BY-NC. Rebuilt every few hours by GitHub Actions; this page re-reads the data every 10 minutes. Thresholds and their sources are in config.yaml and RESEARCH.md in the repository. Not a safety tool.';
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
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const n = tipTarget(e);
  // on touch, a label explains itself when tapped; taps on buttons and links keep doing their own job
  if (n && (n.classList.contains('info') || !n.closest('button, a'))) { if (tipFor === n) hideTip(); else showTip(n); } else hideTip();
});
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });

// ---------------------------------------------------------------- wiring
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
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => S.d && renderCharts(), 120); });
load(true);
setInterval(() => load(false), 10 * 60 * 1000);
