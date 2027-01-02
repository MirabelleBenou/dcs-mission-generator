/**
 * One aircraft of a parked flight, in hand from close: it goes to another free stand of its airfield and the others keep theirs, or it
 * trades its stand with another one of its flight. Anywhere else it does not move, and the page says why.
 */
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { refusalText } from '../refusals.js';
import { standsOfFlight, standsSwapped, standsToTake } from '../stand_plan/model.js';
import { aimedAt, isOnSymbol } from './aim.js';
import { showFree } from './stand_marks.js';

/**
 * @param {import('../app.js').App} app @param {import('./hint.js').Hint} hint
 * @param {import('../../core/views.js').GroupView} flight  parked on an airfield @param {number} index  of the aircraft in the flight
 * @param {(spot: { x: number, y: number }) => boolean} isOtherBase  is this the mark of a base where the flight does not start?
 * @returns {import('./hands.js').Drag}
 */
export function standDrag({ session }, hint, flight, index, isOtherBase) {
  const { store } = session, { state, terrain } = store, { side, category, units, route: [{ type: start, airbaseId }] } = flight;
  const ctx = { state, terrain, tables: loadTables() }, mine = standsOfFlight(terrain, flight);
  let gesture = null, asked = null, found = {}, isStarted = false;

  /** What putting the aircraft there would do: the stands to ask for and what is then said, why it cannot go there, or nothing. */
  const judge = (point, spot) => {
    const aimed = aimedAt(terrain, point);
    if (!aimed || isOnSymbol(aimed.field, point)) {
      return isOtherBase(spot) ? { why: t('stand.otherField') } : { why: t('stand.nowhere'), isNowhere: true };
    }
    const { field, stand } = aimed;
    if (field.id !== airbaseId) return { why: t('stand.otherField') };
    if (mine[index]?.id === stand.id) return {};                                     // back on its own stand
    const mate = mine.findIndex(one => one?.id === stand.id);
    const swapped = mate >= 0 ? standsSwapped(ctx, flight, index, mate) : null;
    const stands = swapped ?? standsToTake(ctx, flight, index, stand);
    if (!stands) return { why: t('refusal.NO_STAND') };
    return { stands, done: swapped ? t('stand.swapped') : t('stand.moved', { name: flight.name, n: index + 1, stand: stand.name }) };
  };

  const letGo = () => {
    gesture?.cancel();
    gesture = null;
    asked = null;
  };
  /** Shows the aircraft on the stand under the hand, when it can go there. */
  const over = next => {
    const key = next.stands?.join(' ') ?? null;
    if (key !== null && key === asked) return;
    letGo();
    found = next;
    if (key === null) return;
    asked = key;
    gesture = session.gesture('op.start');
    const result = gesture.update('set_start', { groupId: flight.id, start, airbaseId, stands: next.stands });
    if (!result.ok) found = { why: refusalText(result.error) };
  };
  const finish = () => {
    showFree(null);
    hint(null);
  };
  return {
    move(point, spot) {
      if (!isStarted) showFree({ state, side, category, type: units[index].type });
      isStarted = true;
      over(judge(point, spot));
      if (found.isNowhere) return hint(spot, t('choose.unit.parked'));
      return hint(spot, found.why ?? null, true);
    },
    end() {
      const { why, done } = found, moved = gesture;
      finish();
      if (why) {
        letGo();
        return message(why, { kind: 'error' });
      }
      moved?.commit();
      return moved && message(done, { kind: 'done' });
    },
    cancel() {
      letGo();
      finish();
    },
  };
}
