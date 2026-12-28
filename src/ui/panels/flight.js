/** A flight: its aircraft, who flies it and what it is for. Where it starts and what it has are in equipment/. */
import { callsignSection } from './equipment/callsign.js';
import { loadForRole } from './equipment/load.js';
import { tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, numberField, section, select } from '../kit.js';
import { loadTables, typeInfo } from '../../core/tables.js';
import { typeName } from '../names.js';
import { callsignRow } from '../ready_room/wing.js';
import { taskName } from '../words.js';

const MOST = 4;
const PLAYERS = 'Client';

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group */
export function flightSection(app, group) {
  const { units, category } = group, [{ type }] = units, flyable = Boolean(typeInfo(loadTables(), category, type)?.task);
  return section({ id: 'group.flight', title: t('flight.title'),
    summary: `${units.length} × ${typeName(loadTables(), category, type)}`, body: [
    el('div', { class: 'mg-two' },
      units.length === 1 ? select({ label: t('flight.type'), value: type, name: 'flight.type', search: true,
        options: typesLike(category, type),
        onChange: next => tryTo(app, 'set_unit', { unitId: units[0].id, type: next }, 'op.type') })
        : el('div', { class: 'mg-field' }, el('span', { class: 'mg-label' }, t('flight.type')),
          el('p', { class: 'mg-fixed' }, typeName(loadTables(), category, type))),
      numberField({ label: t('flight.count'), name: 'flight.count', value: units.length, min: 1, max: MOST, onChange: wanted =>
        resize(app, group, wanted) })),
    el('div', { class: 'mg-two' }, flyable && pilots(app, group), role(app, group)),
    loadForRole(app, group),
    units.length > 1 && note(t('flight.oneType')),
    callsignRow(app, group),
    callsignSection(app, group),
  ].filter(Boolean) });
}

function resize(app, { id, units }, wanted) {
  if (wanted < units.length) {
    return tryTo(app, 'delete_objects', { refs: units.slice(wanted).map(unit => ({ kind: 'unit', id: unit.id })) }, 'op.removeUnit');
  }
  const operations = Array.from({ length: wanted - units.length }, () => ({ op: 'add_unit', input: { groupId: id } }));
  return tryTo(app, 'apply_batch', { label: 'op.addUnit', operations }, 'op.addUnit');
}

function typesLike(category, current) {
  const { types } = loadTables().aircraft;
  const same = Object.keys(types).filter(type => types[type].helicopter === (category === 'helicopter') && types[type].task);
  return [...new Set([current, ...same])].map(type => ({ value: type, label: typeName(loadTables(), category, type) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function pilots(app, { units, players }) {
  const [{ skill }] = units, value = players === units.length ? PLAYERS : players ? 'mixed' : skill ?? 'High';
  const values = [...new Set([PLAYERS, 'Average', 'Good', 'High', 'Excellent', 'Random', value])];
  return select({ label: t('flight.pilots'), value, name: 'flight.pilots',
    options: values.map(item => ({ value: item, label: item === PLAYERS ? t('flight.players') : item === 'mixed' ? t('flight.mixed')
      : t('flight.ai', { skill: t(`skill.${item}`).toLowerCase() }) })),
    onChange: next => {
      const operations = units.map(({ id }) => ({ op: 'set_unit', input: { unitId: id, skill: next } }));
      return next === 'mixed' ? '' : tryTo(app, 'apply_batch', { label: 'op.skill', operations }, 'op.skill');
    } });
}

/** What the flight is for, among what its type can do: DCS lets it carry and do what goes with it. */
function role(app, { id, category, task, units: [{ type }] }) {
  const { tasks = [] } = typeInfo(loadTables(), category, type) ?? {}, now = task ?? 'Nothing';
  return select({ label: t('flight.task'), name: 'flight.task', value: now,
    options: [...new Set([now, ...tasks])].map(value => ({ value, label: taskName(value) })),
    onChange: next => tryTo(app, 'set_task', { groupId: id, task: next }, 'op.role') });
}
