/** How a planned session is said. */
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { knowsTheatre, theatreName } from '../rp.js';
import { spoken } from '../words.js';

/** « mercredi 6 janvier », « 1er janvier », ‘6 January’. */
function dayOf(date, options) {
  const french = language() === 'fr', day = date.toLocaleDateString(french ? 'fr' : 'en-GB', { day: 'numeric', month: 'long', ...options });
  return french ? day.replace(/(^| )1 /, '$11er ') : day;
}

/** « mercredi 6 janvier, 21 h », in the time of this device: a meeting, never the hour of the mission. @param {{ debut: string }} event */
export function whenText({ debut }) {
  const start = new Date(debut);
  return `${dayOf(start, { weekday: 'long' })}, ${spoken().time(start.getHours() * 3600 + start.getMinutes() * 60)}`;
}

/** « 2 janvier », for a deposit; '' for a day that cannot be read. @param {string} at */
export function dayText(at) {
  const day = new Date(at);
  return Number.isNaN(day.getTime()) ? '' : dayOf(day);
}

/** The map of a session, as the page calls it; a map that it does not know, as the Ready Room does. */
export const mapText = ({ theatre, mapName }) => (knowsTheatre(theatre) ? theatreName(theatre) : mapName ?? theatre);

/** « **Pour mercredi 6 janvier, 21 h** Fulda, deuxième soir » */
export const eventText = event => [el('b', {}, t('event.for', { when: whenText(event) })), ' ', event.titre];

/** « « Fulda », du 2 janvier »: what was handed in. @param {{ name: string, at: string }} deposit */
export function depositText({ name, at }) {
  const day = dayText(at), title = name || t('mission.unnamed');
  return day ? t('handIn.replaced', { name: title, day }) : t('handIn.replaced.noDay', { name: title });
}
