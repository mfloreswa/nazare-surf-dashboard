// Sunrise, sunset and golden hour for the Fort, computed with SunCalc.
import SunCalc from 'suncalc';
import { lisbonMidnight } from './util.mjs';

const sec = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? Math.round(d.getTime() / 1000) : null);

/** Sun events (epoch seconds) for one Lisbon calendar date. */
export function sunTimes(dateStr, lat, lon) {
  const noon = new Date((lisbonMidnight(dateStr) + 12 * 3600) * 1000);
  const t = SunCalc.getTimes(noon, lat, lon);
  return {
    dawn: sec(t.dawn),               // civil dawn: first usable light
    sunrise: sec(t.sunrise),
    goldenAmEnd: sec(t.goldenHourEnd), // morning golden hour runs sunrise -> here
    solarNoon: sec(t.solarNoon),
    goldenPmStart: sec(t.goldenHour),  // evening golden hour runs here -> sunset
    sunset: sec(t.sunset),
    dusk: sec(t.dusk),
  };
}

/** Sun compass bearing (deg, clockwise from north) and elevation (deg) at an instant. */
export function sunPosition(t, lat, lon) {
  const p = SunCalc.getPosition(new Date(t * 1000), lat, lon);
  return { bearing: ((p.azimuth * 180) / Math.PI + 180 + 360) % 360, elevation: (p.altitude * 180) / Math.PI };
}

/** How the scene is lit when looking along `viewBearing`: sun behind you = front-lit subject. */
export function lightAngle(t, lat, lon, viewBearing) {
  const { bearing, elevation } = sunPosition(t, lat, lon);
  let rel = Math.abs(((bearing - viewBearing + 540) % 360) - 180); // 0 = sun dead ahead, 180 = behind you
  const side = ((bearing - viewBearing + 360) % 360) < 180 ? 'right' : 'left';
  const kind = rel >= 135 ? 'front-lit' : rel >= 60 ? `side-lit from the ${side}` : 'back-lit';
  return { bearing: Math.round(bearing), elevation: Math.round(elevation), kind };
}
