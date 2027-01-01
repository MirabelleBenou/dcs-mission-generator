/** What the tests of « Carry troops » share: the mission with one, and stories that a real Lua plays second by second. */
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { tables } from '../core/helpers.js';
import { EXAMPLES, inRealLua, playing, storeWithTriggers, withTroops } from './helpers.js';

export const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
export const [FIRST, SECOND, LIFT, CRATE] = [15, 16, 17, 18];
export const ref = (id) => ({ kind: 'group', id });

/** The mission with the sentence, and the numbers that a story needs. */
export async function carrying(values = {}, kit = null) {
  const { store, does, refuses } = kit ?? withTroops(await storeWithTriggers([])),
    { sentenceId } = does('add_trigger', { recipe: 'troopsCarried', values: { ...EXAMPLES.troopsCarried, ...values } });
  const now = () => sentencesOf(store.state, tables).find(({ id }) => id === sentenceId);
  const { made } = now();
  const [one, two] = made.unitIds;
  return { store, does, refuses, sentenceId, now, made, one, two, PICK: made.fromZoneId, DROP: made.zoneId };
}

const SEEN = /^a_(activate|deactivate|inc_flag|set_internal|out_text)/;
/** What happened, short: when, what, to whom. The messages to one crew are left out, unless they are asked for. */
export const told = (log, { crews = false } = {}) =>
  log
    .filter(([, name]) => SEEN.test(name) && (crews || name !== 'a_out_text_delay_u'))
    .map(([at, name, ...args]) => [at, name.replace(/^a_/, ''), ...args.slice(0, 2)]);
export const onGround = (at, zone) => ({ at, zone, down: true }),
  away = (at) => ({ at, zone: 0, down: false });

/** Plays one story: the places of each aircraft by time, and who is destroyed when. */
export function playTold({ store }, world, how) {
  const [log] = inRealLua([playing(store.state, world)]);
  return told(log, how);
}
export const MG = 'MG_1';
export const seat = (...all) => Object.fromEntries(all);
