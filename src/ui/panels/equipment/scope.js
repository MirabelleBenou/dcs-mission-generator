/** Which aircraft of a flight a setting is for: all of them, or the one in hand; and what one has, given to the others. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, segmented } from '../../kit.js';
import { copyToOthers } from './copy.js';

const ALL = 'all';

/** The unit whose own section came last into sight: see units.js. */
export const inSight = { unit: null };

/** The aircraft that a setting is for: the one in hand, or the whole flight. @returns {import('../../../core/views.js').UnitView[]} */
export function aircraftOf(app, { units }) {
  const chosen = app.session.selection.get(), one = chosen?.kind === 'unit' && units.find(({ id }) => id === chosen.id);
  return one ? [one] : units;
}

/** Do they all have the same? Then the first one speaks for all. */
export const alike = things => new Set(things.map(thing => JSON.stringify(thing))).size === 1;

/**
 * « Pour : tout le vol, 1, 2… », and, for one of them, what gives its own to the others; nothing for an aircraft alone.
 * @param {import('../../app.js').App} app
 * @param {import('../../../core/views.js').GroupView} group
 * @param {'load' | 'livery' | 'radio' | 'fittings'} what
 */
export function scopeRow(app, group, what) {
  const { units } = group, [one, ...others] = aircraftOf(app, group);
  if (units.length === 1) return null;
  const choose = value => {
    if (value !== ALL) inSight.unit = Number(value);           // the user stays in this section
    app.session.selection.set(value === ALL ? { kind: 'group', id: group.id } : { kind: 'unit', id: Number(value) });
  };
  return el('div', { class: 'mg-scope' },
    segmented({ label: t('equipment.for'), name: `${what}.for`, value: others.length ? ALL : String(one.id), onChange: choose,
      options: [{ value: ALL, label: t('equipment.all') }, ...units.map(({ id }, i) => ({ value: String(id), label: String(i + 1) }))] }),
    !others.length && button({ label: t(`equipment.copy.${what}`), icon: 'copy', name: `${what}.copy`,
      onClick: () => copyToOthers(app, group, one, [what]) }));
}

/** Everything that an aircraft has been given, for the others of its flight: one step of undo. */
export const copyAllButton = (app, group, unit) => button({ label: t('equipment.copy.everything'), icon: 'copy', name: 'equipment.copy',
  onClick: () => copyToOthers(app, group, unit, ['load', 'livery', 'radio', 'fittings']) });
