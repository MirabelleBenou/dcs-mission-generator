/** The life of the bases in the hands of the assistant: asked in plain words, worked out here, and told in one line. No DOM. */
import { LIFE_KINDS, LIFE_LEVELS, LIFE_PLACES, isLife, lifeOf, usualLife } from '../../core/life.js';
import { fields } from '../../core/ops/define.js';
import { Refusal } from '../../core/refusal.js';
import { problemWith } from '../../core/schema.js';
import { groups } from '../../core/views.js';
import { KINDS_READY, KINDS_USUAL, lifeFor } from '../../engine/life/index.js';
import { basesText, lifeByBase, lifeCount, lifeTold } from '../life.js';

export const LEVEL = { enum: ['none', ...LIFE_LEVELS] };
const ID = { type: 'integer', minimum: 1 };
const KINDS = LIFE_KINDS.filter((kind) => KINDS_READY.includes(kind));

/** The operation as he sees it: the one of the core takes pieces that are worked out already. */
export const SET_LIFE = {
  name: 'set_life',
  kind: 'write',
  summary: 'Makes the bases look lived in, for the eye alone: parked aircraft, tents, trucks, men. It takes the place of the one before; '
    + 'level "none" takes it away. Nothing goes on the stands of the flights. Two kinds come only when asked for: `traffic`, friendly '
    + 'flights that leave and land, and `battles`, smoke and guns far away, which need an enemy: one of the mission, or the country '
    + 'in `foe`.',
  input: fields({ level: LEVEL, 'kinds?': { type: 'array', items: { enum: KINDS } }, 'where?': { enum: LIFE_PLACES },
    'bases?': { type: 'array', items: fields({ 'airbaseId?': ID, 'padId?': ID }) },
    'keepFree?': { type: 'integer', minimum: 0, maximum: 99 }, 'side?': { enum: ['blue', 'red'] },
      'foe?': { type: 'string', minLength: 1 } }),
  refuses: [{ code: 'NOTHING_TO_FILL', when: 'no base to fill, or no room there: `why` says what; give `bases`, with `side` when a base is '
    + 'nobody\'s' }],
  returns: { put: 'how many objects', flights: 'how many flights', bases: 'where', missing: 'what there was no room for' },
};

/** What is asked of the life, in the words of the engine: what is not said is as it was, or as usual. */
function askedFrom(state, { level, kinds, where, bases, keepFree, side, foe }, seed) {
  const last = lifeOf(state)?.asked, { chosen, ...usual } = last ?? { ...usualLife(KINDS_USUAL), seed };
  const place = bases ? 'chosen' : where ?? usual.where;
  return { ...usual, level, ...(kinds && { kinds }), where: place, ...(place === 'chosen' && { chosen: bases ?? chosen ?? [] }),
    ...(keepFree !== undefined && { keepFree }), ...(side && { side }), ...(foe && { foe }) };
}

/** The one operation of the core that does it. Refused: NOTHING_TO_FILL. */
export function lifeAskedFor(state, input, { terrain, tables, newSeed }) {
  const problem = problemWith(SET_LIFE.input, input);
  if (problem) throw new Refusal(problem.code, problem.params);
  if (input.level === 'none') return { op: 'set_life', input: { asked: null, evenIfTouched: true } };
  const { operations: [operation], count, told } = lifeFor(askedFrom(state, input, newSeed()), { state, terrain, tables });
  if (!count.statics && !count.flights) throw new Refusal('NOTHING_TO_FILL',
    { why: [...new Set(told.map(({ code }) => code))].join(', ') });
  return operation;
}

/** What of it an order says: a level, or none. Nothing said: as it was. */
export const lifeInOrder = (level, form) => (level === undefined ? {} : { life: level === 'none' ? null : { ...form.life, level } });

/** The life of a mission in a few words for the model, or nothing. */
export function lifeSaid({ state, terrain }) {
  const all = groups(state).filter(isLife), { asked } = lifeOf(state) ?? {};
  if (!all.length) return undefined;
  const missing = lifeTold(state), { n, flights } = lifeCount(all);
  return { ...(asked && { level: asked.level }), put: n, ...(flights && { flights }), bases: basesText(lifeByBase({ state, terrain })),
    ...(missing.length && { missing }) };
}
