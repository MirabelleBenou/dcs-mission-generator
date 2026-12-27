/** When the sun rises and sets where the mission takes place. */
import { loadTables } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { baseOfPlayers } from '../../../core/weather-base.js';
import { isNight, sunTimes } from '../../../core/sun.js';
import { hasProjection, toLatLon } from '../../../export/projection.js';
import { t } from '../../i18n.js';
import { note } from '../../kit.js';
import { objectiveOf, sideOfPlayers } from '../../titles.js';
import { spoken } from '../../words.js';

/**
 * A line for the day and the hour, or null on a map whose place on the earth or whose clock is not known.
 * @param {import('../../app.js').App} app
 */
export function sunNote(app) {
  const { store: { state }, terrain } = app, { theatre } = state, { utcOffsetH } = loadTables().weather;
  if (!hasProjection(theatre) || !Object.hasOwn(utcOffsetH, theatre)) return null;
  const { place, where } = placeOf(state, baseOfPlayers(state, terrain, sideOfPlayers(app)));
  const { date, startS } = clock(state), times = sunTimes({ date, ...toLatLon(theatre, place), utcOffsetH: utcOffsetH[theatre] });
  if (times.always) return note(t(`sun.always.${times.always}`, { where }));
  const { time } = spoken();
  return note([t('sun.times', { where, rise: time(times.riseS), set: time(times.setS) }), isNight(times, startS) && t('sun.night')]
    .filter(Boolean).join(' '));
}

/** The objective, else the base of the players, else the middle of the map. */
function placeOf(state, base) {
  const objective = objectiveOf(state);
  if (objective) return { place: objective, where: t('sun.objective') };
  return base ? { place: base, where: t('sun.base') } : { place: loadTables().theatres.theatres[state.theatre].view, where: t('sun.map') };
}
