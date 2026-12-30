/** A flight of the last draw that somebody changed or locked: the next one leaves it as it is, and nothing that its card asks changes it. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note } from '../kit.js';

/** Fields that nobody can change as long as the flight is held. @param {boolean} isHeld @param {(Node | false | null)[]} fields */
export const heldFields = (isHeld, ...fields) => (isHeld ? [el('fieldset', { class: 'mg-held', disabled: true }, ...fields.filter(Boolean))]
  : fields);

/**
 * What says it on its card, with the way out: the flight goes back to the draw, that makes it again from the card.
 * @param {import('../app.js').App} app
 * @param {import('../../core/views.js').GroupView | undefined} group  the flight that was kept from this card, if any
 */
export function heldNote(app, group) {
  if (!group) return [];
  const { id, meta } = group, giveBack = () => app.session.run('lock_groups', { groupIds: [id], locked: false, toDraw: true }, 'op.toDraw');
  return [note(t(meta.touched ? 'order.held.touched' : 'order.held.locked')),
    button({ label: t('order.held.again'), icon: 'dice', name: `order.again.${id}`, onClick: giveBack })];
}
