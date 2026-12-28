/** What the squadrons of the Ready Room lend to a flight of players: a callsign, their liveries. Nothing anywhere else. */
import { callsignsFor, freeName, wingLiveries } from '../../ready-room/wing.js';
import { groups } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { act } from '../panels/run.js';
import { button } from '../kit.js';

/**
 * The callsigns of the squadrons that fly this aircraft, for a flight that has none of them yet: one touch, and the flight takes it. The
 * name of the flight is what the briefing, the packages and the list of seats of DCS show.
 * @param {import('../app.js').App} app
 * @param {import('../../core/views.js').GroupView} group
 */
export function callsignRow(app, { id, name, players, units: [{ type }] }) {
  const callsigns = players ? callsignsFor(app.wing, type) : [];
  if (!callsigns.length || callsigns.some(callsign => name.toLowerCase().startsWith(`${callsign.toLowerCase()} `))) return null;
  const taken = groups(app.store.state).map(group => group.name);
  return el('div', { class: 'mg-field' }, el('span', { class: 'mg-label' }, t('wing.callsign')), el('div', { class: 'mg-row mg-row-close' },
    ...callsigns.map(callsign => freeName(callsign, taken)).map(wanted => button({ label: wanted, name: `wing.${wanted}`,
      onClick: () => act(app, 'set_group', { groupId: id, name: wanted }, 'op.rename') }))));
}

/**
 * The liveries of the wing for a flight of players, the usual one first, as the mission writes them.
 * @param {import('../app.js').App} app
 * @param {import('../../core/views.js').GroupView} group
 * @param {{ id: string, name: string }[]} known   those of DCS: the wing may call one by its folder or by its name
 * @returns {{ id: string, name: string }[]}
 */
export const liveriesOfWing = ({ wing }, { players, units: [{ type }] }, known) => (players ? wingLiveries(wing, type) : []).map(name =>
  known.find(one => [one.id, one.name].some(text => text.toLowerCase() === name.toLowerCase())) ?? { id: name, name });
