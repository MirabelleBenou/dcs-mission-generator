/** The life of the bases, as a whole: what was put goes away, and another one takes its place. */
import { LIFE_ASKED, LIFE_COUNT, LIFE_SITES, LIFE_TOLD, sortLife } from '../life.js';
import { withMeta } from '../state.js';
import { NAME, YES_NO, defineOp, fields, runChecked } from './define.js';
import { addStatic } from './add.js';
import { deleteObjects } from './remove.js';

/** The state with this said of its life, or with nothing said of it. */
function withLife(state, said) {
  const { life, ...others } = state.meta;
  if (said) return withMeta(state, { life: said });
  return life === undefined ? state : Object.freeze({ ...state, meta: Object.freeze(others) });
}

/**
 * @param {(ctx: object, operations: { op: string, input: object }[], put: Function) => object} runAll  a batch of the registry, which this
 *   file cannot ask by itself
 */
export const setLifeWith = (runAll) => defineOp({
  name: 'set_life',
  summary:
    'Gives the bases another life in the place of the one that was put: parked aircraft, tents, trucks, for the eye alone. `operations` ' +
    'puts its pieces; they are already worked out: `lifeFor` of src/engine/life/index.js says which. There, `$0` is the first of them. ' +
    'Without `asked`, there is none any more. What somebody moved or changed stays, unless `evenIfTouched` is given; what is locked, or ' +
    'named by something else, always stays.',
  input: fields({
    asked: { ...LIFE_ASKED, type: ['object', 'null'] },
    'operations?': { type: 'array', items: fields({ op: NAME, input: { type: 'object' } }) },
    'count?': LIFE_COUNT,
    'told?': LIFE_TOLD,
    'sites?': LIFE_SITES,
    'evenIfTouched?': YES_NO,
  }),
  refuses: [{ code: 'OPERATION_FAILED', when: 'a piece is refused: `index`, `op`, and its own `code` and `params`; nothing is changed' }],
  returns: { removed: 'how many pieces went away', kept: 'the ids of those that stayed', put: 'how many came' },
  run(ctx, { asked, operations = [], count = { statics: 0, flights: 0, bases: 0, ships: 0 }, told = [], sites, evenIfTouched = false }) {
    const { gone, held, touched } = sortLife(ctx.state),
      leaving = evenIfTouched ? [...gone, ...touched] : gone,
      kept = evenIfTouched ? held : [...held, ...touched];
    const refs = leaving.map(({ id }) => ({ kind: 'group', id })),
      bare = refs.length ? runChecked(deleteObjects, ctx, { refs, evenIfReferenced: true }).state : ctx.state;
    // nothing follows a static: what each operation looks at afterwards is spared
    const put = (now, op, input) => (op === addStatic.name ? runChecked(addStatic, now, input) : null),
      // the generator has worked these places out: the ground refuses them as it always did, whoever asks
      done = runAll({ ...ctx, state: bare, anyGround: false }, operations, put);
    return {
      state: withLife(done.state, asked && { asked, count, ...(told.length && { told }), ...(sites && { sites }) }),
      changed: [...refs, ...done.changed, { kind: 'mission', id: 'life' }],
      warnings: done.warnings,
      removed: refs.length,
      kept: kept.map(({ id }) => id),
      put: operations.length,
    };
  },
});
