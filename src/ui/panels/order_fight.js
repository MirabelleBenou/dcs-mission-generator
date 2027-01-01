/** « Le combat », in the order of a close support: how large the two forces are, and when they begin. What nobody chose is for the draw. */
import { FORCE_SIZES } from '../../engine/force_size.js';
import { FIGHT_STARTS, MINUTES_BEFORE } from '../../engine/order.js';
import { t } from '../i18n.js';
import { note, section, select, slider } from '../kit.js';
import { ANY_SIZE, chosenObjective } from './asked.js';

const sizeOptions = () => [{ value: ANY_SIZE, label: t('order.size.any') }, ...Object.entries(FORCE_SIZES)
  .map(([value, [least, most]]) => ({ value, label: t(`order.size.${value}`, { least, most }) }))];
const shortOf = size => (size === ANY_SIZE ? t('order.size.any.short')
  : t('order.size.said', { least: FORCE_SIZES[size][0], most: FORCE_SIZES[size][1] }));

/** @param {import('../app.js').App} app @param {Object} order  what the form holds @param {(changes: Object) => void} set */
export function fightPart(app, order, set) {
  const { genre, theirSize = ANY_SIZE, ourSize = ANY_SIZE, fightStart = FIGHT_STARTS[0], fightMinutes = MINUTES_BEFORE.usual } = order;
  if (genre !== 'support') return null;
  const isThere = Boolean(app.store && chosenObjective(app.store.state)), sizes = [isThere ? ANY_SIZE : theirSize, ourSize];
  const sizeOf = (name, value) => select({ label: t(`order.${name}`), name: `order.${name}`, value, options: sizeOptions(),
    onChange: chosen => set({ [name]: chosen }) });
  const [theirs, ours] = sizes.map(shortOf), start = t(`order.fightStart.${fightStart}.short`, { minutes: fightMinutes });
  const isAny = sizes.every(size => size === ANY_SIZE);
  return section({ id: 'order.fight', title: t('order.fight'), open: false,
    summary: isAny ? start : `${t('order.fight.sizes', { theirs, ours })}, ${start}`, body: [
      isThere ? note(t('order.size.there')) : sizeOf('theirSize', theirSize), sizeOf('ourSize', ourSize),
      note(t('order.size.ours')), note(t('order.size.help')),
      select({ label: t('order.fightStart'), name: 'order.fightStart', value: fightStart, onChange: chosen => set({ fightStart: chosen }),
        options: FIGHT_STARTS.map(value => ({ value, label: t(`order.fightStart.${value}`) })) }),
      fightStart === 'before' && slider({ label: t('order.fightMinutes'), name: 'order.fightMinutes', value: fightMinutes,
        min: MINUTES_BEFORE.least, max: MINUTES_BEFORE.most, says: minutes => t('order.fightMinutes.value', { minutes }),
        onChange: minutes => set({ fightMinutes: minutes }) }),
      note(t(`order.fightStart.${fightStart}.text`, { minutes: fightMinutes }))].filter(Boolean) });
}
