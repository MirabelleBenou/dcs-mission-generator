/** What the tools that put something on the map share. */
import { hasGround } from '../../core/ground.js';
import { countryFor } from '../countries.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, message, segmented, select } from '../kit.js';
import { groundText, warningText } from '../refusals.js';
import { readName } from '../names.js';
import { refuseAndOffer, roomAround, sayUnusual } from './offer.js';

const GROUND = ['BAD_GROUND'];

/** Is this try done, or refused for something that another input would not change? */
const isDone = ({ ok, error }) => ok || !GROUND.includes(error.code === 'OPERATION_FAILED' ? error.params.code : error.code);

/**
 * The input to put: the first without fault of the ground; else the first that goes there all the same, by hand; else the first of all,
 * which says why nothing does. `isAsIs`: it goes, on ground that has something wrong.
 */
function choose(store, inputsAt, asked) {
  for (const input of inputsAt()) if (isDone(store.dry('apply_batch', asked(input)))) return { input, isAsIs: false };
  for (const input of inputsAt()) {
    const result = store.run('apply_batch', { ...asked(input), dryRun: true });
    if (isDone(result)) return { input, isAsIs: result.ok };
  }
  const [input] = inputsAt();
  return { input, isAsIs: false };
}

/**
 * Puts something on the map, chooses it whole, and says so. The tool that chooses comes back, unless the user puts several in a row. The
 * inputs are tried for one whose ground has nothing wrong: turned another way. When none has, one goes where the finger is if the ground
 * lets it, and the message says what is unusual there; else the refusal says why. Either way the closest free place is offered.
 * @param {import('../app.js').App} app
 * @param {{ x: number, y: number } | null} pos  null for what has no place of its own: it goes to a base
 * @param {{ op: string, category: string, label: string, inputsAt: (spot: import('./room.js').Spot) => Iterable<Object>,
 *   spotsFirst?: Function, refOf: (result: Object) => { kind: string, id: number }, after?: { op: string, input: Object }[],
 *   isWhole?: (input: Object) => boolean }} order  see room.js; `after`: operations that go with it, in the same step: `refOf` is then
 *   given the result of a batch; `isWhole`: a place that is offered takes such an input when one does anywhere around
 * @returns {Object | null}  what the operation answered, when it was done
 */
export function put({ session, store }, pos, { op, inputsAt, refOf, after = null, isWhole = null, ...order }) {
  const { label } = order;
  const call = input => (after ? ['apply_batch', { label, operations: [{ op, input }, ...after] }] : [op, input]);
  const stepsAt = (spot, isWanted = () => true) => [...inputsAt(spot)].filter(isWanted).map(input => [{ op, input }, ...(after ?? [])]);
  const around = { ...order, operationsAt: spot => stepsAt(spot), wholeAt: isWhole && (spot => stepsAt(spot, isWhole)) };
  const saidOf = ({ unusual, warnings }) => {
    const seen = !unusual && !hasGround(store.terrain) ? (store.terrain ? '.noGround' : '.unseen') : '';
    return [t(`tool.placed${seen}`), unusual && groundText(unusual), ...(warnings?.slice(0, 1) ?? []).map(one => `⚠ ${warningText(one)}`)]
      .filter(Boolean).join(' ');
  };
  const done = result => {
    if (!session.tool.get().options.inARow) session.tool.set('choose');
    session.selection.set(refOf(result));
    message(saidOf(result), { kind: 'done' });
  };
  const asked = input => ({ label, operations: [{ op, input }, ...(after ?? [])] });
  const { input, isAsIs } = choose(store, () => inputsAt(pos), asked);
  // looked for before the thing is there: it would stand in its own way
  const room = isAsIs && roomAround(store, pos, around);
  const result = store.run(...call(input), label);
  if (!result.ok) refuseAndOffer(session, result.error, pos, { ...around, done: ([first]) => done(first) });
  else {
    done(result);
    if (result.unusual) sayUnusual(session, { said: saidOf(result), from: pos, room, label, isNew: true, done: ([first]) => done(first) });
  }
  return result.ok ? result : null;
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
export const sideField = (app, side) => segmented({ label: t('tool.side'), value: side,
  // chosen by hand: nothing else changes it after that
  onChange: value => app.session.tool.set(app.session.tool.get().name, { side: value, sideByHand: true }),
  options: ['blue', 'red'].map(value => ({ value, label: t(`side.${value}`) })) });

/**
 * The types of a list, by family and in the order of their names, as `select` of kit.js takes them.
 * @param {Object<string, Object>} types  as in the tables
 * @param {(info: Object) => string} familyOf  the title under which a type stands
 * @param {(info: Object, type: string) => string | null} [lastOf]  the title of a type that comes after all the families, or null
 * @param {(info: Object) => number} [rankOf]  where the family of a type stands, before its name
 */
export function typeOptions(types, familyOf, lastOf = () => null, rankOf = () => 0) {
  const byName = new Intl.Collator(language(), { numeric: true }), families = new Map(), last = new Set(), ranks = new Map();
  for (const [type, info] of Object.entries(types)) {
    const after = lastOf(info, type), family = after ?? familyOf(info);
    if (after) last.add(after);
    else ranks.set(family, rankOf(info));
    families.set(family, [...(families.get(family) ?? []), { value: type, label: readName(info) ?? type }]);
  }
  return [...families].sort(([a], [b]) => last.has(a) - last.has(b) || (ranks.get(a) ?? 0) - (ranks.get(b) ?? 0) || byName.compare(a, b))
    .map(([group, list]) => ({ group, options: list.sort((a, b) => byName.compare(a.label, b.label)) }));
}

/** The type that a tool puts. @param {{ label: string, types: Object, value: string, familyOf: Function }} options  as `typeOptions` */
export const typeField = (app, { label, types, value, familyOf, lastOf, rankOf, categories, elsewhere }) => select({ label, value,
  categories, elsewhere,
  options: typeOptions(types, familyOf, lastOf, rankOf), search: true, name: 'tool-type', onChange: type => setOption(app, 'type', type) });

/** What a tap does, after the choices. */
export const tapText = text => el('span', { class: 'mg-tool-text' }, text);
