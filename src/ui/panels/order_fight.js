/** « Le combat », in the order of a close support: how large the two forces are. What nobody chose is left to the draw. */
import { FORCE_SIZES } from '../../engine/force_size.js';
import { t } from '../i18n.js';
import { note, section, select } from '../kit.js';
import { ANY_SIZE, chosenObjective } from './asked.js';

const sizeOptions = () => [{ value: ANY_SIZE, label: t('order.size.any') }, ...Object.entries(FORCE_SIZES)
  .map(([value, [least, most]]) => ({ value, label: t(`order.size.${value}`, { least, most }) }))];

/** @param {import('../app.js').App} app @param {Object} order  what the form holds @param {(changes: Object) => void} set */
export function fightPart(app, { genre, theirSize = ANY_SIZE, ourSize = ANY_SIZE }, set) {
  if (genre !== 'support') return null;
  const isThere = Boolean(app.store && chosenObjective(app.store.state));
  const sizeOf = (name, value) => select({ label: t(`order.${name}`), name: `order.${name}`, value, options: sizeOptions(),
    onChange: chosen => set({ [name]: chosen }) });
  const shortOf = size => (size === ANY_SIZE ? t('order.size.any.short')
    : t('order.size.said', { least: FORCE_SIZES[size][0], most: FORCE_SIZES[size][1] }));
  const [theirs, ours] = [isThere ? ANY_SIZE : theirSize, ourSize].map(shortOf);
  return section({ id: 'order.fight', title: t('order.fight'), open: false, summary: t('order.fight.sizes', { theirs, ours }), body: [
    isThere ? note(t('order.size.there')) : sizeOf('theirSize', theirSize), sizeOf('ourSize', ourSize),
    note(t('order.size.ours')), note(t('order.size.help'))] });
}
