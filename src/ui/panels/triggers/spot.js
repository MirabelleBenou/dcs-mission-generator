/** A blank that is filled with a finger on the map: a group, a target, or the very place that was touched. */
import { groupById, groupOfUnit, zones } from '../../../core/views.js';
import { t } from '../../i18n.js';
import { pickOnMap } from '../equipment/pick.js';
import { changeToSpot } from './write.js';

const SPOT_RADIUS_M = 100;

/** @returns {{ kind: 'group' | 'target', id: number }[]} what is under the finger, a unit standing for its group */
const refsUnder = (state, { things }) => things.map(({ kind, id }) => (kind === 'unit' ? { kind: 'group', id: groupOfUnit(state, id).id }
  : { kind, id }));

/**
 * @param {import('../../app.js').App} app
 * @param {{ sentence: Object, field: string, blank: { type: string, categories?: string[] }, set: (value: *) => string,
 *   done: () => void }} options
 */
export function pickBlank(app, { sentence, field, blank, set, done }) {
  const { type, categories } = blank;
  const take = touch => {
    const { state } = app.store, refs = refsUnder(state, touch);
    if (type === 'group') {
      const group = refs.find(({ kind, id }) => kind === 'group' && categories.includes(groupById(state, id).category));
      return group ? set(group.id) : t(refs.length ? 'triggers.pick.otherKind' : 'triggers.pick.none');
    }
    if (refs.length) return set(refs[0]);
    if (type === 'target') return t('triggers.pick.none');
    return changeToSpot(app, sentence, field, { name: spotName(state), pos: touch.point, radiusM: SPOT_RADIUS_M });
  };
  pickOnMap(app, { text: t(`triggers.pick.${type}`), onTouch: touch => {
    const why = take(touch);
    if (!why) done();
    return why;
  } });
}

/** « Lieu 1 », « Lieu 2 »: the first that no zone has. */
function spotName(state) {
  const names = new Set(zones(state).map(({ name }) => name));
  let n = 1;
  while (names.has(t('triggers.spot', { n }))) n++;
  return t('triggers.spot', { n });
}
