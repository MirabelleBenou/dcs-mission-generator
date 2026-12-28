/** Moving and turning several groups with one hand: by one of them, by the disc in their middle, or by its handle. */
import { headingTo } from '../../core/geo.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { middleOf, movable, moveAll, turnAll } from '../several.js';
import { map, toLatLng } from '../rp.js';
import { wayText } from '../units.js';
import { carry } from './carried.js';
import { movedOnScreen } from './where.js';

const STEP_DEG = 5, DEG_PER_PIXEL = 0.5;
const stepped = deg => Math.round(deg / STEP_DEG) * STEP_DEG;

/**
 * @param {import('../session.js').Session} session
 * @param {(why: string) => Object} stay  says why nothing moves: see gestures.js
 * @param {import('./hint.js').Hint} hint
 */
export function createSeveralGestures(session, stay, hint) {
  const start = () => {
    const { groups } = movable(session);
    if (!groups.length) return null;
    const middle = middleOf(groups), spot = map().latLngToContainerPoint(toLatLng(middle));
    let picture = null;
    return { middle, spot, picture: () => (picture ??= carry(groups, loadTables(), spot)), putDown: () => picture?.putDown() };
  };

  const move = from => {
    const what = start(), first = map().latLngToContainerPoint(toLatLng(from));
    if (!what) return stay(t('several.allStay'));
    let by = null;
    const putDown = () => {
      hint(null);
      what.putDown();
    };
    return {
      move(point, spot) {
        by = { x: point.x - from.x, y: point.y - from.y };
        what.picture().shift({ right: spot.x - first.x, down: spot.y - first.y });
        hint(spot, wayText(from, point));
      },
      end() {
        putDown();
        if (by) moveAll(session, by);
      },
      cancel: putDown,
    };
  };

  const turn = () => {
    const what = start();
    if (!what) return stay(t('several.allStay'));
    let byDeg = 0;
    return {
      move(point) {
        byDeg = stepped(headingTo(what.middle, point));
        what.picture().turn(byDeg);
      },
      end() {
        what.putDown();
        turnAll(session, byDeg > 180 ? byDeg - 360 : byDeg);
      },
      cancel: what.putDown,
    };
  };

  return {
    hold: (grip, from) => (grip === 'several-turn' ? turn() : move(from)),
    nudge(grip) {
      const what = start();
      if (!what) return { shift: () => {}, end: () => {} };
      let last = { right: 0, down: 0 };
      const angle = () => stepped((last.right - last.down) * DEG_PER_PIXEL);
      return {
        shift({ right, down }) {
          last = { right, down };
          if (grip === 'several-turn') what.picture().turn(angle());
          else what.picture().shift(last);
        },
        end() {
          what.putDown();
          const to = movedOnScreen(what.middle, last.right, last.down);
          if (grip === 'several-turn') turnAll(session, angle());
          else moveAll(session, { x: to.x - what.middle.x, y: to.y - what.middle.y });
        },
      };
    },
  };
}
