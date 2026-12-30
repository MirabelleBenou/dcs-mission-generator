/**
 * A mission as it is when somebody has worked on it for an evening: a file of his own under it, sentences, scripts, triggers, drawings, a
 * briefing written by hand, groups renamed and locked. Every word that he wrote about the real mission is a secret of its own.
 */
import assert from 'node:assert/strict';
import { fromJS, get, setIn } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { groups } from '../../../src/core/views.js';
import { storedEntry } from '../../../src/core/zip.js';
import { mgrsOf } from '../../../src/export/projection.js';
import { withFileRules } from '../triggers/helpers.js';
import { THEATRE, tables } from './mission_kit.js';
import { far, terrain } from './theatre.js';

const bytesOf = (text) => new TextEncoder().encode(text);
/** Words that are nowhere else, one for each thing that somebody can write. */
const SECRETS = ['CHOUETTE', 'HIBOU', 'FOUINE', 'BLAIREAU', 'HERISSON', 'LOUTRE', 'MARTRE', 'GENETTE', 'PUTOIS', 'MARMOTTE'];
const [OWL, DRAWN, TOLD, LINE, PAGE, POINT, EVENT, GOAL, RENAMED, F10] = SECRETS;
const EVENT_ID = '0a1b2c3d-1111-4222-8333-00000000beef';
/** Far from everything that is drawn: somebody put it there, and it stays. */
const HIS_PLACE = { x: far.x + 0.5, y: far.y + 0.25 };
/** What he placed himself, that says nothing of the draw. */
export const STAYS = { groups: ['Poste de garde'], zone: 'Zone de retour', script: 'salut.lua', trigger: 'Bienvenue' };

/**
 * @param {object} state a mission that was drawn, with one flight of players at least
 * @returns {Promise<{ state: object, words: string[], places: { x: number, y: number }[] }>} words, places: what its training must not say,
 *   on top of what the draw had made
 */
export async function livedIn(state) {
  const { summary: { objective }, order } = state.meta.generator, enemy = order.side === 'blue' ? 'red' : 'blue';
  const site = groups(state).find((g) => g.meta?.source === 'generated' && g.side === enemy && g.category === 'vehicle');
  const [first] = groups(state).filter((g) => g.players > 0), grid = mgrsOf(THEATRE, objective, 5);
  // the triggers of the file take the place of the sentences of the draw, as when somebody deletes those in the editor of DCS
  const store = createStore(withFileRules(state, rulesAbout(site)), { terrain, tables });
  const does = (op, input) => {
    const done = store.run(op, input);
    assert.ok(done.ok, `${op}: ${JSON.stringify(done.error)}`);
    return done;
  };
  // on the draw: another name, a point more on a route, sentences about it
  does('set_group', { groupId: site.id, name: `${RENAMED} 1`, locked: true });
  does('add_waypoint', { groupId: first.id, point: { pos: { x: objective.x + 4000.5, y: objective.y - 3000.5 }, name: POINT } });
  does('set_payload', { groupId: first.id, fuelShare: 0.7 });
  does('add_trigger', { recipe: 'groupDestroyed', values: { target: { kind: 'group', id: site.id }, text: `${OWL} est tombée.` } });
  does('add_trigger', { recipe: 'messageAtStart', values: { text: `Objectif ${OWL}, en ${grid}.`, side: order.side } });
  // of his own: a post, a zone, a script; and a script that speaks of the enemy
  does('add_group', { side: enemy, country: site.country, pos: HIS_PLACE, name: STAYS.groups[0], units: [{ type: site.units[0].type }] });
  does('add_zone', { name: STAYS.zone, shape: 'circle', pos: { x: HIS_PLACE.x + 500, y: HIS_PLACE.y }, radiusM: 700 });
  does('add_file', { name: STAYS.script, text: 'env.info("salut")' });
  does('add_file', { name: 'veille.lua', text: `local g = Group.getByName("${RENAMED} 1")\nenv.info("${OWL}")` });
  // what he wrote and drew
  const drawnAt = { x: objective.x + 777.25, y: objective.y + 888.75 };
  const items = [{ id: 'i1', type: 'text', text: DRAWN, ...drawnAt }];
  does('set_drawings', { layers: [{ id: 'l1', name: DRAWN, visible: true, items }] });
  does('set_briefing', { title: `Assaut sur ${TOLD}`, situation: `${TOLD} se tient en ${grid}.`, blueTask: TOLD, redTask: TOLD });
  does('set_briefing_line', { key: 'fr.context.when', text: `La veille, ${LINE}.`, from: 'x' });

  const event = { event_id: EVENT_ID, occ_date: '2026-01-02', titre: EVENT, debut: '2026-01-02T20:00:00Z' };
  const f10At = { x: objective.x - 1111.5, y: objective.y + 2222.25 };
  const whole = withF10(withMeta(store.state, { event }), { name: F10, ...f10At });
  const pages = [`KNEEBOARD/IMAGES/${PAGE}.png`, `l10n/DEFAULT/${PAGE}.png`, `l10n/FR/${PAGE}.txt`];
  const files = [...whole.files, ...pages.map((name) => storedEntry(name, bytesOf(`${PAGE} ${grid}`)))];
  const full = await openMiz(await saveMiz(Object.freeze({ ...whole, files: Object.freeze(files) })));
  return { state: full, words: [...SECRETS, EVENT_ID, order.seed, 'veille.lua'], places: [drawnAt, f10At] };
}

/** Triggers of the file: one that is for everybody, then three that speak of the enemy, by its number, its name and its unit. */
const rulesAbout = (site) => [
  { predicate: 'triggerOnce', eventlist: '', comment: STAYS.trigger, rules: [{ predicate: 'c_time_after', seconds: 60 }],
    actions: [{ predicate: 'a_do_script', text: 'env.info("Bienvenue")' }] },
  { predicate: 'triggerOnce', eventlist: 'dead', comment: OWL, rules: [{ predicate: 'c_group_dead', group: site.id }],
    actions: [{ predicate: 'a_do_script', text: 'env.info("fini")' }] },
  { predicate: 'triggerFront', eventlist: '', comment: 'Chaque fois', rules: [{ predicate: 'c_time_after', seconds: 90 }],
    actions: [{ predicate: 'a_do_script', text: `local g = Group.getByName("${site.name}")` }] },
  { predicate: 'triggerOnce', eventlist: '', comment: OWL, rules: [{ predicate: 'c_unit_dead', unit: site.units[0].id }],
    actions: [{ predicate: 'a_do_script', text: 'env.info("fini")' }] },
];

/** A drawing of the map of the game and a goal, as the editor of DCS writes them. */
function withF10(state, { name, x, y }) {
  const { root } = state.docs.mission;
  const layer = { name: 'Common', visible: true, objects: { 1: { name, primitiveType: 'TextBox', text: name, mapX: x, mapY: y } } };
  const drawn = setIn(root, ['drawings', 'layers'], fromJS({ 1: layer }));
  const goals = fromJS({ 1: { comment: GOAL, score: 100, side: 'OFFLINE', predicate: 'score', rules: {} } });
  assert.ok(get(drawn, 'drawings', 'layers'));
  return withRoot(state, 'mission', setIn(drawn, ['goals'], goals));
}
