/**
 * The tool that puts a radar aircraft or a tanker: one tap is an end of its circuit, and the aircraft is there; the next one, for whoever
 * wants it, is the other end. It is chosen in the window of the templates. The tool of the flights does the same for such a type.
 */
import { loadTables } from '../../../core/tables.js';
import { circuitOf, supportKind, supportTypes } from '../../../core/support.js';
import { supportInput } from '../../../core/support-place.js';
import { airbaseSides, groupById } from '../../../core/views.js';
import { t } from '../../i18n.js';
import { baseOption } from '../../names.js';
import { button, message, segmented, select } from '../../kit.js';
import { typeName } from '../../names.js';
import { sayRefusal } from '../../refusals.js';
import { usual } from '../../panels/usual.js';
import { distanceText } from '../../units.js';
import { bearing } from '../../words.js';
import { setOption, sideField, tapText } from '../place.js';

const IN_THE_AIR = 'air';
const START = { kind: 'tanker', type: null, base: IN_THE_AIR, placed: null };
const now = ({ session }) => ({ side: usual().side ?? 'blue', ...START, ...session.tool.get().options });
const contextOf = ({ store }) => ({ state: store.state, tables: loadTables(), terrain: store.terrain });

/** The aircraft that was just put, while the other end of its circuit may still be shown; null once it is gone, or for another type. */
function placedOf(app) {
  const { placed, type } = now(app), group = placed !== null && groupById(app.store.state, placed);
  return group && supportKind(app.store.state, group) && (!type || group.units[0].type === type) ? group : null;
}

/** The type in hand, as long as the side can have it for this; else the first of those that suit. */
function typeOf(app, types) {
  const { type } = now(app);
  return (types.find(one => one.type === type) ?? types[0])?.type ?? null;
}

const isOfToday = ({ isUsual, inYear }) => isUsual && inYear;

/** @type {import('../../tools.js').Tool} */
export const supportTool = {
  id: 'support',
  under: 'template',
  in3d: true,
  icon: 'flight',
  wording: ({ placed, kind, type }) => `${placed} ${kind} ${type}`,
  options(app) {
    const { side, kind } = now(app), again = otherEndFields(app);
    if (again) return again;
    const types = supportTypes(contextOf(app), { side, kind });
    const named = ({ type }) => ({ value: type, label: typeName(loadTables(), 'plane', type) });
    const lists = [[t('support.types.usual'), types.filter(isOfToday)], [t('support.types.others'), types.filter(one => !isOfToday(one))]]
      .map(([group, some]) => ({ group, options: some.map(named) })).filter(({ options }) => options.length);
    return [
      sideField(app, side),
      segmented({ label: t('support.group'), hideLabel: true, name: 'tool-kind', value: kind,
        options: ['awacs', 'tanker'].map(value => ({ value, label: t(`support.${value}`) })),
        onChange: value => setOption(app, 'kind', value) }),
      select({ label: t('flight.type'), name: 'tool-type', value: typeOf(app, types), options: lists,
        onChange: value => setOption(app, 'type', value) }),
      startField(app),
      tapText(t('tool.support.first')),
    ];
  },
  tap: (app, point) => tapCircuit(app, point, now(app).kind),
};

/** What is asked while the other end of the circuit may still be shown, or null. The tool of the flights has it too. */
export const otherEndFields = app => (placedOf(app) ? [tapText(t('tool.support.other')),
  button({ label: t('tool.support.done'), icon: 'check', name: 'tool-done', onClick: () => finish(app) })] : null);

/** Where it starts from: in its place, or an airfield of its side. */
export const startField = app => select({ label: t('tool.support.from'), name: 'tool-base', value: now(app).base, search: true,
  options: basesOf(app, now(app).side), onChange: value => setOption(app, 'base', value) });

/**
 * One tap puts the aircraft that the options of the tool in hand name, the next one moves the other end of its circuit.
 * @param {import('../../../core/support.js').SupportKind} kind
 */
export function tapCircuit(app, point, kind) {
  const { store, session } = app, placed = placedOf(app);
  if (placed) {
    // the end that was shown first stays
    const { from } = circuitOf(store.state, placed) ?? {}, result = store.run('set_support', { groupId: placed.id, from, to: point },
      'op.support');
    return result.ok ? finish(app) : sayRefusal(result.error);
  }
  const { side, base } = now(app), types = supportTypes(contextOf(app), { side, kind });
  const start = base === IN_THE_AIR ? {} : { start: 'parkingHot', airbaseId: Number(base) };
  const input = supportInput(contextOf(app), { side, kind, type: typeOf(app, types) ?? undefined, from: { x: point.x, y: point.y },
    ...start });
  if (!input) return void message(t('tool.support.none'));
  const result = store.run('add_support', input, 'op.addSupport');
  if (!result.ok) return void sayRefusal(result.error);
  setOption(app, 'placed', result.groupId);
  session.selection.set({ kind: 'group', id: result.groupId });
  const { lengthM, headingDeg } = result.support.circuit;
  message(t('tool.support.placed', { length: distanceText(lengthM), axis: bearing(headingDeg) }), { kind: 'done' });
}

function finish(app) {
  setOption(app, 'placed', null);
  if (!app.session.tool.get().options.inARow) app.session.tool.set('choose');
}

/** Takes the tool in hand. @param {'awacs' | 'tanker'} kind */
export function takeSupport(app, kind) {
  app.session.selection.set(null);
  app.session.tool.set('support', { kind, type: null, placed: null });
}

/** In the air, or from an airfield of its side. */
function basesOf({ store: { state } }, side) {
  const names = loadTables().theatres.theatres[state.theatre]?.airports ?? {}, sides = airbaseSides(state);
  const own = Object.keys(names).filter(id => sides[id] === side).map(id => baseOption(id, names[id]))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: IN_THE_AIR, label: t('tool.support.inPlace') }, ...own];
}
