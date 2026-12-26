// Runs in the visitor's browser (bundled to site/live.js): fetch the newest waves and wind straight from
// Open-Meteo and score them with the same code and config the scheduled build uses.
// The buoy feed only answers its own viewer page, so its reading comes from the last scheduled build.
import { fetchMarine, fetchWind } from './lib/fetch.mjs';
import { sunTimes } from './lib/sun.mjs';
import { buildDashboard } from './lib/score.mjs';

/** `input` is site/data/live.json. Throws unless both sources answer with at least `minModels` wave models. */
export async function refresh(input, { minModels = 1, now = Math.floor(Date.now() / 1000) } = {}) {
  const { cfg, tide, buoy, buoyHistory } = input;
  const quiet = () => {};
  const [marine, wind] = await Promise.all([fetchMarine(cfg, quiet), fetchWind(cfg, quiet)]);
  if (!marine.ok || marine.models.length < minModels) throw new Error(`waves: ${marine.models.length} of ${minModels} forecasts answered`);
  if (!wind.ok) throw new Error(`wind: ${wind.error}`);
  return score({ cfg, tide, buoy, buoyHistory, marine, wind, now });
}

export function score({ cfg, tide, buoy, buoyHistory, marine, wind, now }) {
  const last = buoy?.obs?.[buoy.obs.length - 1];
  const tooOld = buoy?.ok && (now - last.t) / 3600 > cfg.sources.buoy.max_age_hours;
  const b = tooOld ? { ok: false, fetchedAt: buoy.fetchedAt, attempts: buoy.attempts, error: 'latest reading is too old to use' } : buoy;
  const { lat, lon } = cfg.location.fort;
  const dash = buildDashboard({ raw: { marine, wind, buoy: b }, cfg, now, tide, sunFor: (d) => sunTimes(d, lat, lon), buoyHistory });
  dash.fetchedLive = true;
  return dash;
}
