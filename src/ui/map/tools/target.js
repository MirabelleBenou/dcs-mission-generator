/** The tool that marks as a target something that is already on the map of DCS. Nothing is built. */
import { distance } from '../../../core/geo.js';
import { hasGround } from '../../../core/ground.js';
import { t } from '../../i18n.js';
import { message, segmented } from '../../kit.js';
import { distanceText } from '../../units.js';
import { offerPlace } from '../offer.js';
import { setOption, tapText } from '../place.js';
import { ROOM_M } from '../room.js';
import { REACH_M, SCENERY_KINDS, sceneryNear } from '../scenery.js';

const SAME_M = 5;
const now = ({ session }) => session.tool.get().options.kind ?? 'bridge';

/** @type {import('../../tools.js').Tool} */
export const targetTool = {
  id: 'target',
  icon: 'target',
  wording: ({ kind }) => kind,
  options(app) {
    const kind = now(app);
    return [
      segmented({ label: t('tool.target'), value: kind, onChange: value => setOption(app, 'kind', value),
        options: SCENERY_KINDS.map(value => ({ value, label: t(`target.${value}`) })) }),
      tapText(t(`tool.target.${kind}`)),
    ];
  },
  tap({ store, session }, point) {
    const { terrain } = store, kind = now({ session }), found = sceneryNear(terrain, kind, point);
    if (found) return mark(session, kind, found);
    if (!hasGround(terrain)) return void message(t(terrain ? 'tool.target.noGround' : 'tool.needsTerrain'), { kind: 'error' });
    const why = t(`tool.target.none.${kind}`, { distance: distanceText(REACH_M[kind]) });
    const further = sceneryNear(terrain, kind, point, ROOM_M);
    if (further) offerPlace(session, { from: point, to: further.pos, why, isTarget: true, take: () => mark(session, kind, further) });
    else message(why, { kind: 'error' });
  },
};

/** The first target is what the mission is about. */
function mark(session, kind, found) {
  const { targets, objective } = session.store.state.meta;
  const known = targets.find(target => target.kind === kind && distance(target, found.pos) < SAME_M);
  if (known) {
    session.selection.set({ kind: 'target', id: known.id });
    return void message(t('tool.target.known'));
  }
  const operations = [{ op: 'add_target', input: { kind, ...found } }];
  if (!objective) operations.push({ op: 'set_objective', input: { targetId: '$0.targetId' } });
  const result = session.run('apply_batch', { label: 'op.addTarget', operations }, 'op.addTarget');
  if (!result.ok) return;
  session.selection.set({ kind: 'target', id: result.results[0].targetId });
  message(t(objective ? 'tool.target.added' : 'tool.target.objective'), { kind: 'done' });
}
