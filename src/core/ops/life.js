/** The life of the bases, as a whole: what was put goes away, and the mission says what was asked for the next. */
import { LIFE_ASKED, LIFE_COUNT, LIFE_TOLD, sortLife } from '../life.js';
import { withMeta } from '../state.js';
import { YES_NO, defineOp, fields, runChecked } from './define.js';
import { deleteObjects } from './remove.js';

/** The state with this said of its life, or with nothing said of it. */
function withLife(state, said) {
  const { life, ...others } = state.meta;
  if (said) return withMeta(state, { life: said });
  return life === undefined ? state : Object.freeze({ ...state, meta: Object.freeze(others) });
}

export const setLife = defineOp({
  name: 'set_life',
  summary:
    'Takes away the life that was put on the bases, and notes what is asked of the next one, or nothing (`asked: null`). The pieces of ' +
    'the next one come after it in the same batch: `lifeFor` of src/engine/life/index.js says which. What somebody moved or changed ' +
    'stays, unless `evenIfTouched` is given; what is locked, or named by something else, always stays.',
  input: fields({
    asked: { ...LIFE_ASKED, type: ['object', 'null'] },
    'count?': LIFE_COUNT,
    'told?': LIFE_TOLD,
    'evenIfTouched?': YES_NO,
  }),
  returns: { removed: 'how many pieces went away', kept: 'the ids of those that stayed' },
  run(ctx, { asked, count = { statics: 0, flights: 0, bases: 0, ships: 0 }, told = [], evenIfTouched = false }) {
    const { gone, held, touched } = sortLife(ctx.state),
      leaving = evenIfTouched ? [...gone, ...touched] : gone,
      kept = evenIfTouched ? held : [...held, ...touched];
    const refs = leaving.map(({ id }) => ({ kind: 'group', id })),
      bare = refs.length ? runChecked(deleteObjects, ctx, { refs, evenIfReferenced: true }).state : ctx.state;
    return {
      state: withLife(bare, asked && { asked, count, ...(told.length && { told }) }),
      changed: [...refs, { kind: 'mission', id: 'life' }],
      removed: refs.length,
      kept: kept.map(({ id }) => id),
    };
  },
});
