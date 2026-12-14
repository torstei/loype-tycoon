import { sunTimes } from "./clock";

/** Hakadal, for how high the sun climbs. */
const LATITUDE = (60.1 * Math.PI) / 180;
const DEG = Math.PI / 180;

export interface Sun {
  /** Height above the horizon, in radians; below zero at night. */
  altitude: number;
  /** Compass direction of the sun, in radians clockwise from north. */
  azimuth: number;
}

/** The sun's declination on a game day, counted from 1 December. */
function declination(day: number): number {
  const dayOfYear = 335 + day;
  return -23.44 * DEG * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
}

/**
 * Where the sun stands at an hour of a game day. Its path is the real one for Hakadal's latitude,
 * timed so it rises and sets when the game's clock says it does.
 */
export function sunAt(day: number, hourOfDay: number): Sun {
  const dec = declination(day);
  const { sunrise, sunset } = sunTimes(day);
  const noon = (sunrise + sunset) / 2;
  const cosH0 = Math.max(-1, Math.min(1, -Math.tan(LATITUDE) * Math.tan(dec)));
  const hourAngle = ((hourOfDay - noon) / ((sunset - sunrise) / 2)) * Math.acos(cosH0);
  const sinAlt = Math.sin(LATITUDE) * Math.sin(dec) + Math.cos(LATITUDE) * Math.cos(dec) * Math.cos(hourAngle);
  const altitude = Math.asin(sinAlt);
  const cosAz = (Math.sin(dec) - sinAlt * Math.sin(LATITUDE)) / (Math.cos(altitude) * Math.cos(LATITUDE));
  const az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  return { altitude, azimuth: hourAngle > 0 ? 2 * Math.PI - az : az };
}

/** Steps the sun moves in before the shadows are drawn again. */
const AZIMUTH_STEP = 3 * DEG;
const ALTITUDE_STEP = 0.75 * DEG;

/** The sun rounded to the steps shadows are drawn for, and a key naming that drawing. */
export function sunStep(sun: Sun): { sun: Sun; key: string } {
  const a = Math.round(sun.azimuth / AZIMUTH_STEP);
  const h = Math.round(Math.max(0, sun.altitude) / ALTITUDE_STEP);
  return { sun: { azimuth: a * AZIMUTH_STEP, altitude: h * ALTITUDE_STEP }, key: `${a}:${h}` };
}
