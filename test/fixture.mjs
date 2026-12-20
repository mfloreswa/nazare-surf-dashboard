// Synthetic source payloads in the same shape fetch.mjs returns, for offline tests and local UI work.
// SIMULATED data: plausible winter swell pulses, not a forecast.
export function makeFixture(now, { buoy = true } = {}) {
  const start = Math.floor(now / 3600) * 3600 - 3 * 86400;
  const hours = (days) => Array.from({ length: days * 24 }, (_, i) => start + i * 3600);
  const pulse = (t, centre, hsPeak, widthH) => hsPeak * Math.exp(-(((t - centre) / 3600 / widthH) ** 2));
  const day = (d) => now + d * 86400;
  // [centre, peak Hs, width h, Tp, dir]
  const pulses = [[day(-0.5), 7.5, 20, 15, 300], [day(4.6), 3.2, 16, 16, 298], [day(7.4), 5.6, 18, 18, 302], [day(12.2), 4.2, 20, 16, 285], [day(15.5), 6.5, 24, 17, 310]];
  const sea = (t, bias, lag) => {
    let hs = 1.6 + 0.3 * Math.sin(t / 40000), tp = 10.5, dir = 315, best = 0;
    for (const [c, h, w, p, d] of pulses) {
      const v = pulse(t, c + lag * 3600, h * bias, w);
      hs += v;
      if (v > best) { best = v; tp = 10.5 + (p - 10.5) * Math.min(1, v / (0.5 * h)); dir = d; }
    }
    return { hs, tp, dir };
  };
  const mk = (id, label, days, bias, lag, vars) => {
    const time = hours(3 + 16);
    const cut = start + (3 + days) * 86400;
    const series = {};
    for (const v of vars) series[v] = [];
    for (const t of time) {
      const s = t < cut ? sea(t, bias, lag) : null;
      const put = (k, val) => { if (k in series) series[k].push(s ? Math.round(val * 100) / 100 : null); };
      put('wave_height', s?.hs); put('wave_direction', s?.dir); put('wave_period', s ? s.tp * 0.85 : 0); put('wave_peak_period', s?.tp);
      put('swell_wave_height', s ? s.hs * 0.93 : 0); put('swell_wave_direction', s?.dir); put('swell_wave_period', s ? s.tp * 0.9 : 0);
    }
    return { id, label, point: { lat: 39.6, lon: -9.4 }, gridLat: 39.5, gridLon: -9.5, time, series, meta: { runInit: Math.floor(now / 21600) * 21600 - 21600 } };
  };
  const models = [
    mk('ecmwf_wam025', 'ECMWF WAM', 15, 1.0, 0, ['wave_height', 'wave_direction', 'wave_period', 'wave_peak_period']),
    (() => { const m = mk('ncep_gfswave025', 'GFS-Wave', 16, 1.1, -3, ['wave_height', 'wave_direction', 'wave_period', 'swell_wave_height', 'swell_wave_direction', 'swell_wave_period']); m.series.wave_period = m.series.wave_period.map((v) => (v == null ? null : Math.round((v / 0.85) * 100) / 100)); m.series.swell_wave_period = m.series.swell_wave_period.map((v) => (v == null ? null : Math.round((v / 0.9) * 100) / 100)); return m; })(),
    mk('meteofrance_wave', 'MFWAM', 10, 0.92, 2, ['wave_height', 'wave_direction', 'wave_period', 'swell_wave_height', 'swell_wave_direction', 'swell_wave_period']),
  ];
  const time = hours(19);
  const wind = { ok: true, fetchedAt: now, gridLat: 39.6, gridLon: -9.1, elevation: 0, cell: 'sea', time, speed: [], gust: [], dir: [], visibility: [], weatherCode: null, precip: null, cloud: null };
  for (const t of time) {
    const d = (t - now) / 86400;
    const storm = Math.exp(-(((d + 0.4) / 0.9) ** 2)) + 0.8 * Math.exp(-(((d - 12.1) / 0.7) ** 2));
    const diurnal = 6 + 5 * Math.sin(((t % 86400) / 86400) * 2 * Math.PI - 2.2);
    const speed = Math.max(2, diurnal + 55 * storm + 3 * Math.sin(t / 30000));
    wind.speed.push(Math.round(speed * 10) / 10);
    wind.gust.push(Math.round(speed * 1.5 * 10) / 10);
    wind.dir.push(Math.round(storm > 0.3 ? 290 : (t % 86400) < 46800 ? 95 : 330));
    wind.visibility.push(d > 4.2 && d < 4.45 ? 800 : 24000);
  }
  const marine = { ok: true, fetchedAt: now, models, tried: models.map((m) => ({ id: m.id, label: m.label, ok: true })) };
  const obsT = Math.floor(now / 3600) * 3600 - 1800;
  const s = sea(obsT, 1.05, 0);
  const buoyOk = { ok: true, fetchedAt: now, source: 'ndbc_latest', label: 'NOAA NDBC relay (nearest reporting wave buoy)', page: 'https://www.ndbc.noaa.gov/', station: 'NDBC 6201077', lat: 41.2, lon: -9.0, distKm: 183, obs: [{ t: obsT, hs: Math.round(s.hs * 10) / 10, hmax: null, tp: Math.round(s.tp), dir: s.dir }], attempts: [{ id: 'ih_monican', label: 'Instituto Hidrográfico · Nazaré (MONICAN)', ok: false, error: 'Nazaré buoy listed but no wave observation' }, { id: 'ndbc_latest', label: 'NOAA NDBC relay', ok: true, error: null }] };
  const buoyDown = { ok: false, fetchedAt: now, error: 'IH: inactive | NDBC: no station reports wave height', attempts: [{ id: 'ih_monican', label: 'Instituto Hidrográfico · Nazaré (MONICAN)', ok: false, error: 'inactive' }] };
  return { fetchedAt: now, marine, wind, buoy: buoy ? buoyOk : buoyDown, simulated: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import('node:fs');
  const now = process.argv[3] ? Math.floor(Date.parse(process.argv[3]) / 1000) : Math.floor(Date.now() / 1000);
  fs.writeFileSync(process.argv[2] ?? 'test/fixture-raw.json', JSON.stringify(makeFixture(now)));
}
