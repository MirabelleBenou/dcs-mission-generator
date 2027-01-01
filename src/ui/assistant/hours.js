/** Hours as a model reads them, « 05:40 », and the day where the mission takes place. No DOM. */
import { loadTables } from '../../core/tables.js';
import { isNight, sunTimes } from '../../core/sun.js';
import { clock } from '../../core/views.js';
import { hasProjection, toLatLon } from '../../export/projection.js';
import { objectiveOf } from '../titles.js';

export const hourOf = (seconds) => [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60]
  .map((part) => String(part).padStart(2, '0')).join(':');
/** The hour at which the mission starts. */
export const startOf = (state) => hourOf(clock(state).startS);

/** When the sun rises and sets, and whether it is night at the start; undefined on a map whose place on the earth is not known. */
export function sunOf(state) {
  const { theatre } = state, { weather: { utcOffsetH }, theatres: { theatres } } = loadTables();
  if (!hasProjection(theatre) || !Object.hasOwn(utcOffsetH, theatre)) return undefined;
  const { date, startS } = clock(state), place = objectiveOf(state) ?? theatres[theatre].view;
  const times = sunTimes({ date, ...toLatLon(theatre, place), utcOffsetH: utcOffsetH[theatre] });
  return { ...(times.always ? { always: times.always } : { rises: hourOf(times.riseS), sets: hourOf(times.setS) }),
    atStart: isNight(times, startS) ? 'night' : 'day' };
}
