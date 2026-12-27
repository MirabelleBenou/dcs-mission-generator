/** What the tools that put something on the map share. */
import { headingTo } from '../../core/geo.js';
import { groupById, groups } from '../../core/views.js';
import { countryFor } from '../countries.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, message, segmented, select } from '../kit.js';
import { sayRefusal } from '../refusals.js';
import { localName } from '../names.js';

const OTHER = { blue: 'red', red: 'blue' };
const GROUND = ['BAD_GROUND', 'OPERATION_FAILED'];

/**
 * Where a new group looks: to the objective when it is of the other side, or to the first flight of players of the other side; north when
 * there is neither.
 */
export function facing(state, side, point) {
  const { objective } = state.meta, aim = objective?.group && groupById(state, objective.group);
  const foe = aim?.side === OTHER[side] ? aim : groups(state).find(group => group.side === OTHER[side] && group.players);
  return foe ? Math.round(headingTo(point, foe)) : 0;
}

/**
 * Puts something on the map, chooses it whole, and says so. The tool that chooses comes back, unless the user puts several in a row. When
 * the ground does not take it, the next input is tried: turned another way.
 * @param {import('../app.js').App} app
 * @param {{ op: string, inputs: Object[], label: string, refOf: (result: Object) => { kind: string, id: number } }} order
 * @returns {boolean}
 */
export function put({ session, store }, { op, inputs, label, refOf }) {
  let result = null;
  for (const input of inputs) {
    result = store.run(op, input, label);
    if (result.ok || !GROUND.includes(result.error.code)) break;
  }
  if (!result.ok) sayRefusal(result.error);
  else {
    if (!session.tool.get().options.inARow) session.tool.set('choose');
    session.selection.set(refOf(result));
    message(t(store.terrain ? 'tool.placed' : 'tool.placed.unseen'), { kind: 'done' });
  }
  return result.ok;
}

/** The country of a side that owns these types; says so when there is none. */
export function countryOf({ store }, tables, wanted) {
  const country = countryFor(store.state, tables, wanted);
  if (!country) message(t('tool.noCountry', { side: t(`side.${wanted.side}`) }), { kind: 'error' });
  return country;
}

/** Changes an option of the tool in hand. */
export const setOption = ({ session }, name, value) => session.tool.set(session.tool.get().name, { [name]: value });

/** « En série »: each tap puts one more, until it is pressed again. */
export function inARowButton(app) {
  const { inARow = false } = app.session.tool.get().options;
  return button({ label: t('tool.inARow'), name: 'tool-in-a-row', pressed: inARow, onClick: () => setOption(app, 'inARow', !inARow) });
}

/** Blue or red. */
export const sideField = (app, side) => segmented({ label: t('tool.side'), value: side, onChange: value => setOption(app, 'side', value),
  options: ['blue', 'red'].map(value => ({ value, label: t(`side.${value}`) })) });

/**
 * The types of a list, by family and in the order of their names, as `select` of kit.js takes them.
 * @param {Object<string, Object>} types  as in the tables
 * @param {(info: Object) => string} familyOf  the title under which a type stands
 */
export function typeOptions(types, familyOf) {
  const byName = new Intl.Collator(language(), { numeric: true }), families = new Map();
  for (const [type, info] of Object.entries(types)) {
    const family = familyOf(info);
    families.set(family, [...(families.get(family) ?? []), { value: type, label: localName(info.name) ?? type }]);
  }
  return [...families].sort(([a], [b]) => byName.compare(a, b))
    .map(([group, list]) => ({ group, options: list.sort((a, b) => byName.compare(a.label, b.label)) }));
}

/** The type that a tool puts. @param {{ label: string, types: Object, value: string, familyOf: Function }} options  as `typeOptions` */
export const typeField = (app, { label, types, value, familyOf }) => select({ label, value, options: typeOptions(types, familyOf),
  search: true, name: 'tool-type', onChange: type => setOption(app, 'type', type) });

/** What a tap does, after the choices. */
export const tapText = text => el('span', { class: 'mg-tool-text' }, text);
