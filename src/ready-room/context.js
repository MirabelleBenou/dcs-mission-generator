/**
 * What the Ready Room says of a planned session, `dcs-mission-context-v1`, read with care: a field that is not known is passed over, one
 * that is not as it should be is worth nothing said. No name goes further than the screen.
 */
import { isEvent } from '../core/meta.js';

const FORMAT = 'dcs-mission-context-v1';
const LONGEST_TITLE = 120;

/**
 * @typedef {Object} Pilot
 * @property {string} name
 * @property {boolean} isComing    false: « maybe », shown apart and not counted
 * @property {boolean} isMe
 * @property {{ designation: string, callsign: string } | null} squadron   what is not known is ''
 * @property {string[]} types      the DCS types of the aircraft that the pilot ticked
 *
 * @typedef {Object} Context
 * @property {{ event_id: string, occ_date: string, titre: string, debut: string }} event   what goes along with the mission
 * @property {string} title        the same, on one line, as a mission can hold it
 * @property {string} type         'mission', 'entrainement', 'campagne', 'jeulibre', or ''
 * @property {number|null} durationMin
 * @property {string|null} theatre
 * @property {string|null} mapName
 * @property {Pilot[]} pilots
 * @property {{ id: string, name: string, at: string } | null} myWork    the Mission Plan work that the user has handed in already
 * @property {boolean} mayHandIn
 * @property {boolean} takesMissions   does this Ready Room take the .miz itself? None does yet
 */

const text = value => (typeof value === 'string' ? value.trim() : '');
const list = value => (Array.isArray(value) ? value : []);
/** As the contract counts them: a flag or a face is one or two, never half of one. */
const titleOf = value => [...text(value)].slice(0, LONGEST_TITLE).join('');

/** A title that a mission can hold: on one line, without the characters that DCS cannot show. @param {string} title */
export const oneLine = title => title.replace(/[\u0000-\u001f\u007f\ud800-\udfff]+/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * @param {any} value   the answer
 * @param {import('./address.js').Session} session   what was asked
 * @returns {Context | null}  null when it is not a context
 */
export function readContext(value, session) {
  if (value?.format !== FORMAT) return null;
  const event = { ...session, titre: titleOf(value.titre), debut: value.debut };
  if (!isEvent(event)) return null;
  const { duree_min: minutes, mon_travail: work } = value;
  return {
    event,
    title: oneLine(event.titre),
    type: text(value.type),
    durationMin: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    theatre: text(value.theatre) || null,
    mapName: text(value.map_name) || null,
    pilots: list(value.inscrits).map(readPilot).filter(Boolean),
    myWork: text(work?.id) ? { id: work.id, name: text(work.nom), at: text(work.le) } : null,
    mayHandIn: value.peut_deposer === true,
    takesMissions: value.peut_deposer_mission === true,
  };
}

function readPilot(value) {
  const name = text(value?.nom);
  if (!name || !['present', 'maybe'].includes(value.etat)) return null;
  const { escadrille: squadron } = value;
  return {
    name,
    isComing: value.etat === 'present',
    isMe: value.moi === true,
    squadron: squadron && typeof squadron === 'object'
      ? { designation: text(squadron.designation), callsign: text(squadron.callsign) } : null,
    types: list(value.types).map(text).filter(Boolean),
  };
}

const HOUR_MS = 3600 * 1000;
const PAST_H = 12;
const DAYS_AHEAD = 60;

/** The days between which a mission may be for another session. @param {number} now  as `Date.now()` */
export function daysAround(now) {
  const day = ms => new Date(ms).toISOString().slice(0, 10);
  return { from: day(now - 24 * HOUR_MS), to: day(now + DAYS_AHEAD * 24 * HOUR_MS) };
}

/**
 * The sessions to come where the user said « present »: the others take nothing from him.
 * @param {any} value   the answer of the Ready Room
 * @param {number} now
 * @returns {Context['event'][]}
 */
export const readSessions = (value, now) => list(value).filter(one => one?.my_state === 'present')
  .map(one => ({ event_id: text(one.event_id), occ_date: text(one.occ_date), titre: titleOf(one.title),
    debut: one.start_at_utc }))
  .filter(event => isEvent(event) && Date.parse(event.debut) > now - PAST_H * HOUR_MS)
  .sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut));
