// Alert decisions (pure) and the ntfy sender. Dedupe lives in state.sent (key -> epoch) plus a forecast
// baseline that only moves when a change alert is actually delivered.
import { describeDay } from './score.mjs';
import { fmtDay, lisbonParts, isNum, compass, ft, kt } from './util.mjs';

const TIER_RANK = { 'NO-GO': 0, BIG: 1, XXL: 2 };
const shortDay = (d) => fmtDay(d);
const blockKey = (b) => `${b.start}|${b.end}`;
const blockLabel = (b) => `${shortDay(b.start)} → ${shortDay(b.end)}`;

function verdictLine(d) {
  if (!d || !d.tier) return 'No forecast for today.';
  const win = d.window ? `Best at the Fort ${d.window.label}.` : 'No tow session expected.';
  return `${d.tier} · tow-in ${d.towin ?? 0}% · ${describeDay(d)}. ${win}`;
}

const SNAPSHOT_VERSION = 2;

/**
 * What a change alert compares. `exp` is the lead-discounted score the block ranking uses (the forecast pulled
 * toward climatology by lead time and model disagreement), so a day 13 days out flickering between 0 and 50
 * barely moves it, while the same swing 3 days out moves it a lot.
 */
function snapshot(dash) {
  const top = dash.blocks.all[0];
  const exp = {};
  for (const b of dash.blocks.all) for (const x of b.days) exp[x.date] = x.exp;
  const days = {};
  for (const d of dash.days) if (d.inTrip && d.tier) days[d.date] = { tier: d.tier, score: d.score, exp: exp[d.date] ?? null, lead: d.lead };
  return { v: SNAPSHOT_VERSION, t: dash.generatedAt, call: dash.blocks.call?.level ?? 'hold', topBlock: top ? blockKey(top) : null, topScore: top?.score ?? null, days };
}

/** Decide which alerts are due. Returns the alerts and a function that folds delivery results into state. */
export function decideAlerts({ dash, state, cfg, now, test = false }) {
  const A = cfg.alerts;
  const sent = { ...(state.sent ?? {}) };
  const local = lisbonParts(now);
  const today = dash.days.find((d) => d.date === local.date);
  const top = dash.blocks.all[0];
  const alerts = [];
  const due = (key) => !(key in sent);

  if (test) {
    alerts.push({
      key: `test|${now}`, kind: 'test', priority: 3, tags: ['white_check_mark', 'ocean'],
      title: 'Nazaré dashboard: test notification',
      message: `Pipeline OK. Today: ${verdictLine(today)}${top ? ` Top block: ${blockLabel(top)} (score ${top.score}, band ${top.lo}–${top.hi}).` : ''}`,
    });
  }

  // 1. BIG+ swell forecast 24-72 h out
  for (const d of dash.days) {
    if (!d.tier || TIER_RANK[d.tier] < TIER_RANK[A.swell_ahead.min_tier] || !d.ref) continue;
    if (A.swell_ahead.trip_days_only && !d.inTrip) continue;
    const ahead = (d.ref.t - now) / 3600;
    if (ahead < A.swell_ahead.min_hours || ahead > A.swell_ahead.max_hours) continue;
    const key = `swell|${d.date}|${d.tier}`;
    if (!due(key)) continue;
    alerts.push({
      key, kind: 'swell', priority: d.tier === 'XXL' ? 5 : 4, tags: ['ocean', d.tier === 'XXL' ? 'rotating_light' : 'surfer'],
      title: `${d.tier} swell ${shortDay(d.date)} (${Math.round(ahead)} h out)`,
      message: `${describeDay(d)}. Est. faces ~${d.ref.face} m (${ft(d.ref.face)} ft). Tow-in ${d.towin ?? 0}%. ${d.window ? `Fort ${d.window.label}.` : 'Conditions look unsurfable.'} ${d.agree}/${d.nModels} models agree.${d.storm ? ' Storm-scale sea: check wind and warnings.' : ''}`,
    });
  }

  // 2. Conditions confirmed on now
  const L = dash.live;
  if (L?.on && L.daylight && (!A.live_now.trip_days_only || today?.inTrip)) {
    const key = `live|${local.date}`;
    const lastLive = Object.entries(sent).filter(([k]) => k.startsWith('live|')).map(([, v]) => v).sort().pop() ?? 0;
    if (due(key) && now - lastLive >= A.live_now.once_per_hours * 3600) {
      alerts.push({
        key, kind: 'live', priority: 5, tags: ['surfer', 'rotating_light'],
        title: `ON NOW at Praia do Norte (tow-in ${L.towin}%)`,
        message: `Sea now ~${L.hs} m (${ft(L.hs)} ft) @ ${L.tp} s ${compass(L.dir)}${L.basis === 'buoy' ? `, models corrected by the buoy (${dash.buoy.station} read ${L.obs.hs} m vs ${L.obs.modelHs} m forecast)` : ' (model nowcast, no live buoy)'}. Wind ${compass(L.windDir)} ${L.wind} km/h (${kt(L.wind)} kt). ${today?.window ? `Best window ${today.window.label}.` : ''} Check the webcam.`,
      });
    }
  }

  // 3. Morning brief
  if (local.hour >= A.morning_brief.hour_local && local.hour < A.morning_brief.until_hour_local) {
    const key = `brief|${local.date}`;
    if (due(key)) {
      const next = dash.days.filter((d) => d.date > local.date && d.tier && d.tier !== 'NO-GO').slice(0, 3).map((d) => `${shortDay(d.date)} ${d.tier}`).join(', ');
      alerts.push({
        key, kind: 'brief', priority: 3, tags: ['sunrise'],
        title: `Nazaré ${shortDay(local.date)}: ${today?.tier ?? 'n/a'}${today?.window ? ` · Fort ${today.window.label}` : ''}`,
        message: `${verdictLine(today)}${top ? ` Top block: ${blockLabel(top)}, score ${top.score} (band ${top.lo}–${top.hi}).` : ''}${next ? ` Ahead: ${next}.` : ''}`,
      });
    }
  }

  // 4. Forecast changed meaningfully vs the last alerted forecast
  const snap = snapshot(dash);
  let baseline = state.baseline ?? null;
  let changeAlert = null;
  if (!baseline || baseline.v !== SNAPSHOT_VERSION) {
    baseline = snap; // first run, or a baseline in an older format: remember, say nothing
  } else {
    const changes = [];
    const actionable = (lvl) => lvl === 'lean' || lvl === 'book';
    const CALL = { book: 'BOOK', lean: 'LEAN', hold: 'HOLD' };
    // (a) the booking call changed level: always worth a message, up or down
    if (snap.call !== baseline.call) {
      changes.push(`Call ${CALL[baseline.call] ?? baseline.call} → ${CALL[snap.call] ?? snap.call}${top ? `: ${blockLabel(top)}, score ${top.score} (band ${top.lo}–${top.hi})` : ''}`);
    } else if (actionable(snap.call) && snap.topBlock && baseline.topBlock && snap.topBlock !== baseline.topBlock) {
      // (b) same call, different top block: only while there is a block worth booking. Under HOLD the top
      //     block is ranked on climatology and reshuffles as days enter the horizon, which is not news.
      const old = dash.blocks.all.find((b) => blockKey(b) === baseline.topBlock);
      if (!old || top.score >= old.score + A.change.top_block_margin) {
        changes.push(`Top block is now ${blockLabel(top)} (score ${top.score}, band ${top.lo}–${top.hi})${old ? `, was ${blockLabel(old)} (now ${old.score})` : ''}`);
      }
    }
    // (c) a trip day moved: on the lead-discounted score, or a tier flip inside the skilful range
    const prior = cfg.blocks.prior.day_score;
    const near = cfg.blocks.skill.low_skill_after_days;
    for (const [date, cur] of Object.entries(snap.days)) {
      const was = baseline.days?.[date];
      const wasExp = isNum(was?.exp) ? was.exp : prior; // a day new to the horizon starts from climatology
      const moved = isNum(cur.exp) && Math.abs(cur.exp - wasExp) >= A.change.day_score_delta;
      const flipped = was && was.tier !== cur.tier && cur.lead <= near;
      if (flipped) changes.push(`${shortDay(date)} (${cur.lead} d out): ${was.tier} → ${cur.tier}`);
      else if (moved) changes.push(`${shortDay(date)} (${cur.lead} d out): ${cur.tier}, expected score ${Math.round(wasExp)} → ${Math.round(cur.exp)}`);
    }
    const lastChange = state.lastChangeAlert ?? 0;
    if (changes.length && now - lastChange >= A.change.min_hours_between * 3600) {
      changeAlert = {
        key: `change|${now}`, kind: 'change', priority: 4, tags: ['chart_with_upwards_trend'],
        title: `Nazaré forecast changed (${changes.length})`,
        message: changes.slice(0, 6).join('. ') + '.',
      };
      alerts.push(changeAlert);
    } else if (!changes.length) {
      // quietly learn days that have just entered the horizon, so they are compared from here on
      baseline = { ...baseline, days: { ...snap.days, ...baseline.days } };
    }
  }

  /** Fold delivery results into the next state. Only delivered alerts are marked as sent. */
  const commit = (delivered) => {
    const ok = new Set(delivered);
    for (const a of alerts) if (ok.has(a.key) && a.kind !== 'test') sent[a.key] = now;
    const cutoff = now - A.keep_days * 86400;
    for (const [k, v] of Object.entries(sent)) if (v < cutoff) delete sent[k];
    const next = { ...state, sent, baseline, lastRun: now };
    if (changeAlert && ok.has(changeAlert.key)) { next.baseline = snap; next.lastChangeAlert = now; }
    return next;
  };

  return { alerts, commit };
}

/** Publish to ntfy. The topic is a secret: it is never logged. */
export async function sendNtfy(alerts, { topic, server, click, log = console.log }) {
  const delivered = [];
  if (!alerts.length) return delivered;
  topic = (topic ?? '').trim();
  if (!topic) {
    log(`ntfy: NTFY_TOPIC is not set, ${alerts.length} alert(s) not sent: ${alerts.map((a) => a.kind).join(', ')}`);
    return delivered;
  }
  // ntfy topics may only contain letters, digits, "-" and "_" (max 64). Rather than drop every alert when the
  // secret has other characters, publish to the same string with those characters removed.
  const cleaned = topic.replace(/[^-_A-Za-z0-9]/g, '').slice(0, 64);
  if (cleaned !== topic) {
    if (cleaned.length < 12) {
      log('ntfy: NTFY_TOPIC is not a valid ntfy topic (letters, digits, "-" and "_" only, max 64) and is too short once cleaned. Nothing sent.');
      return delivered;
    }
    log(`ntfy: NTFY_TOPIC contains ${topic.length - topic.replace(/[^-_A-Za-z0-9]/g, '').length} character(s) ntfy does not accept${topic.length > 64 ? ' and is longer than 64' : ''}. Publishing to the cleaned topic: the secret with every character other than letters, digits, "-" and "_" removed${cleaned.length === 64 ? ', first 64 kept' : ''}.`);
    topic = cleaned;
  }
  for (const a of alerts) {
    try {
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, title: a.title, message: a.message, priority: a.priority, tags: a.tags, click }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) { delivered.push(a.key); log(`ntfy: sent ${a.kind} "${a.title}" (HTTP ${res.status})`); }
      else {
        const body = await res.json().catch(() => ({}));
        log(`ntfy: ${a.kind} rejected, HTTP ${res.status}, code ${body.code ?? '?'}: ${String(body.error ?? '').replaceAll(topic, '<topic>')}`);
      }
    } catch (e) {
      log(`ntfy: ${a.kind} failed, ${e.name}: ${e.message}`);
    }
  }
  return delivered;
}
