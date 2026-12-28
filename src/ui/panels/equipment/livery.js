/** The livery of a flight: those that DCS offers to its country first, then the others, and any other by the name of its folder. */
import { liveriesOf } from '../../../core/liveries.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { note, section, select, textField } from '../../kit.js';
import { liveriesOfWing } from '../../ready_room/wing.js';
import { tryTo } from '../run.js';
import { aircraftOf, alike, scopeRow } from './scope.js';

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function liverySection(app, group) {
  const { units } = group, names = new Set(units.map(unit => liveryName(unit)));
  return section({ id: 'group.livery', title: t('livery.title'), open: false,
    summary: names.size === 1 ? [...names][0] : t('livery.different', { n: names.size }), body: () => liveryBody(app, group) });
}

const find = ({ type, livery }) => liveriesOf(loadTables(), type).find(({ id }) => id.toLowerCase() === (livery ?? '').toLowerCase());
/** DCS calls it « default livery », or gives it no name but that of its folder. */
const shownAs = name => (/^default( livery)?$/i.test(name) ? t('livery.default') : name);
const liveryName = unit => (unit.livery ? shownAs(find(unit)?.name ?? unit.livery) : t('livery.plain'));

function liveryBody(app, group) {
  const units = aircraftOf(app, group), [{ type }] = units, all = liveriesOf(loadTables(), type),
    same = alike(units.map(unit => unit.livery));
  const now = same ? find(units[0])?.id ?? units[0].livery ?? '' : MIXED;
  const paint = livery => (livery === MIXED ? '' : tryTo(app, 'apply_batch', { label: 'op.livery', operations: units.map(({ id }) =>
    ({ op: 'set_unit', input: { unitId: id, livery } })) }, 'op.livery'));
  const ofWing = liveriesOfWing(app, group, all), isOfWing = livery => ofWing.some(({ id }) => id === livery);
  const line = ({ id, name }) => ({ value: id, label: shownAs(name) }), isHis = ({ countries }) => countries.includes(group.country);
  const some = (title, wanted) => ({ group: title, options: all.filter(one => wanted(one) && !isOfWing(one.id)).map(line) });
  const here = [{ group: t('livery.wing'), options: ofWing.map(line) }, some(t('livery.of', { country: group.country }), isHis),
    some(t('livery.others'), one => !isHis(one))];
  return [scopeRow(app, group, 'livery'),
    select({ label: t('livery.title'), name: 'livery', search: true, value: now, onChange: paint, options: [
      ...(same ? [] : [{ value: MIXED, label: t('livery.different', { n: new Set(units.map(({ livery }) => livery)).size }) }]),
      ...(same && now && !find(units[0]) && !isOfWing(now) ? [{ value: now, label: t('livery.unknown', { livery: now }) }] : []),
      { value: '', label: t('livery.plain') }, ...here.filter(({ options }) => options.length)] }),
    textField({ label: t('livery.folder'), name: 'livery.folder', value: same && now && !find(units[0]) ? now : '',
      check: folder => (folder.trim() ? paint(folder.trim()) : ''), onChange: () => {} }),
    note(t('livery.text'))];
}

const MIXED = '*';           // no folder can have this name
