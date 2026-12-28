/** What a task is about, shown with a finger on the map: a group, a unit, a place, an airfield. */
import { distance } from '../../../core/geo.js';
import { groupById, groupOfUnit } from '../../../core/views.js';
import { t } from '../../i18n.js';
import { pickOnMap } from './pick.js';

const ON_AN_AIRFIELD_M = 6000;
const FRIENDS = ['escort', 'follow'];

const groupsUnder = (state, { things }) => things.map(({ kind, id }) => (kind === 'group' ? groupById(state, id)
  : kind === 'unit' ? groupOfUnit(state, id) : null)).filter(Boolean);

/** What each param takes from a touch: the values that it may be, the first one that the core accepts is the one. */
const TAKES = {
  targetId: (state, touch) => groupsUnder(state, touch).map(({ id }) => id),
  unitId: (state, touch) => [...touch.things.filter(({ kind }) => kind === 'unit').map(({ id }) => id),
    // from afar a group is one symbol: its unit that is the closest to the finger
    ...groupsUnder(state, touch).map(({ units }) => units.toSorted((a, b) => distance(a, touch.point) - distance(b, touch.point))[0].id)],
  pos(state, { point, things }) {
    const target = state.meta.targets.find(one => things.some(({ kind, id }) => kind === 'target' && id === one.id)),
      { x, y } = target ?? point;
    return [{ x, y }];
  },
  airbaseId: (state, { point }, { store }) =>
    store.run('list_airbases', { near: point, radiusM: ON_AN_AIRFIELD_M }).airbases.slice(0, 1).map(({ id }) => id),
  groupIds: (state, touch) => groupsUnder(state, touch).map(({ id }) => [id]),
};

/** The words that say what to touch. */
const askedText = (job, field) => t(field === 'targetId' ? (FRIENDS.includes(job) ? 'pick.friend' : 'pick.foe') : `pick.${field}`);

/**
 * @param {import('../../app.js').App} app
 * @param {string} job
 * @param {string} field  the param that the touch gives
 * @param {(value: *) => string} onPick  returns the reason of a refusal, or ''
 */
export function pickTarget(app, job, field, onPick) {
  pickOnMap(app, { text: askedText(job, field), onTouch: touch => {
    let why = null;
    for (const value of TAKES[field](app.store.state, touch, app)) {
      why = onPick(value);
      if (!why) break;
    }
    return why ?? t(`pick.${field}.none`);
  } });
}
