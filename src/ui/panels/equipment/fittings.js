/** The settings that a type has of its own: suppressors, doors, helmet, laser code… Those that nobody named keep their word of DCS. */
import { el } from '../../dom.js';
import { hasText, language, t } from '../../i18n.js';
import { note, section, select, textField, tick } from '../../kit.js';
import { tryTo } from '../run.js';
import { fittingsOf } from './carried.js';
import { aircraftOf, alike, scopeRow } from './scope.js';

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function fittingsSection(app, group) {
  const units = aircraftOf(app, group), all = units.map(unit => fittingsOf(app, group, unit)), [settings] = all;
  if (!settings.length) return null;
  const changed = settings.filter(({ usual, value }) => usual !== value).length;
  const set = (id, value) => tryTo(app, 'set_aircraft_options', { unitIds: units.map(unit => unit.id), options: { [id]: value } },
    'op.fittings');
  const field = setting => fieldFor(setting, set), isNamed = ({ id, name }) => name !== null || hasText(`fittings.${id}`);
  const named = settings.filter(isNamed), others = settings.filter(setting => !isNamed(setting)), isYesNo = ({ kind }) => kind === 'yesNo';
  return section({ id: 'group.fittings', title: t('fittings.title'), open: false,
    summary: changed ? t('fittings.changed', { n: changed }) : t('orders.usual'), body: () => [scopeRow(app, group, 'fittings'),
      !alike(all) && note(t('fittings.different')),
      ...named.filter(isYesNo).map(field), el('div', { class: 'mg-two' }, ...named.filter(setting => !isYesNo(setting)).map(field)),
      others.length > 0 && section({ id: 'group.fittings.others', title: t('fittings.others'), open: false, summary: String(others.length),
        body: () => [note(t('fittings.others.text')), ...others.map(field)] })] });
}

/** Our words for it, those of the DCS editor, or its name in the file with its words apart: « Left Engine Resource ». */
function labelOf({ id, name }) {
  if (hasText(`fittings.${id}`)) return t(`fittings.${id}`);
  return name ?? id.replaceAll('_', ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
}

const valueName = name => (language() === 'fr' && hasText(`fittings.value.${name.replaceAll(/\W/g, '')}`)
  ? t(`fittings.value.${name.replaceAll(/\W/g, '')}`) : name);

function fieldFor(setting, set) {
  const { id, kind, values, usual, value } = setting, label = labelOf(setting), name = `fittings.${id}`;
  if (kind === 'yesNo') return tick({ label, name, value: value === true, onChange: on => { set(id, on); } });
  if (kind === 'list') {
    return select({ label, name, value: String(value),
      options: values.map(one => ({ value: String(one.value), label: valueName(one.name) })),
      onChange: next => set(id, values.find(one => String(one.value) === next).value) });
  }
  if (kind === 'text') return textField({ label, name, value: String(value), check: typed => set(id, typed), onChange: () => {} });
  // the operation says which numbers it takes: a whole one where the usual one is whole
  const check = typed => {
    const next = Number(typed.trim().replace(',', '.'));
    return typed.trim() && Number.isFinite(next) && next >= 0 && (!Number.isInteger(usual) || Number.isInteger(next)) ? set(id, next)
      : t(Number.isInteger(usual) ? 'fittings.whole' : 'kit.atLeast', { min: 0 });
  };
  return textField({ label, name, value: String(value), check, onChange: () => {} });
}
