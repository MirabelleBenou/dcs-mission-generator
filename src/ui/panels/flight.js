/** A flight: its aircraft, where it starts from, who flies it, what it is for and what it carries. */
import { tryTo } from './run.js';
import { el } from '../dom.js';
import { hasText, language, t } from '../i18n.js';
import { note, numberField, section, select } from '../kit.js';
import { loadoutsOf, weaponInfo } from '../../core/loadouts.js';
import { loadTables, typeInfo } from '../../core/tables.js';
import { typeName } from '../names.js';
import { number } from '../words.js';

const MOST = 4;
const PLAYERS = 'Client';

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group */
export function flightSection(app, group) {
  const { units, category, route } = group, [{ type }] = units, flyable = Boolean(typeInfo(loadTables(), category, type)?.task);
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
    flyable && pilots(app, group),
    note(startText(route[0], app)),
    el('dl', { class: 'mg-load' }, el('dt', {}, t('flight.task')), el('dd', {}, taskText(group)),
      el('dt', {}, t('flight.load')), ...loadTexts(app, group).map(text => el('dd', {}, text))),
    note(t('flight.load.later')),
    units.length > 1 && note(t('flight.oneType')),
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

/** « Départ : parking, moteurs froids, Rene Mouawad. » */
function startText({ type, airbaseId, padUnitId }, { store }) {
  const base = loadTables().theatres.theatres[store.state.theatre]?.airports[airbaseId];
  const where = base ?? (padUnitId === null ? null : t('flight.pad'));
  const how = t(`flight.start.${['parkingCold', 'parkingHot', 'runway', 'groundCold', 'groundHot'].includes(type) ? type : 'air'}`);
  return t('flight.start', { how: where ? `${how}, ${where}` : how });
}

/** The task of DCS, as its editor names it. */
function taskText({ task }) {
  const key = `flight.task.${(task ?? 'Nothing').replaceAll(' ', '')}`;
  return hasText(key) ? t(key) : task;
}

/** What each aircraft carries; aircraft that carry the same take one line. */
function loadTexts({ store }, { id, units: [{ type }] }) {
  const { payload } = store.run('get_object', { ref: { kind: 'group', id }, parts: ['payload'] }).object, texts = new Map();
  for (const { pylons, fuel } of payload) {
    const kilos = Number(fuel), text = [weaponsText(type, Object.values(pylons ?? {}).map(({ CLSID }) => CLSID)),
      kilos > 0 && t('flight.fuel', { kilos: number(Math.round(kilos)) })].filter(Boolean).join(', ');
    texts.set(text, (texts.get(text) ?? 0) + 1);
  }
  return texts.size === 1 ? [...texts.keys()] : [...texts].map(([text, count]) => t('flight.load.some', { n: count, text }));
}

/** One of our loadouts by its name, or the weapons one by one, as DCS names them. */
function weaponsText(type, carried) {
  if (!carried.length) return t('flight.unarmed');
  const tables = loadTables(), same = ({ pylons }) => String(Object.values(pylons).sort()) === String(carried.toSorted());
  const ours = loadoutsOf(tables, type).find(same);
  if (ours) return ours.name[language()];
  const count = new Map();
  for (const clsid of carried) {
    const name = weaponInfo(tables, clsid)?.name ?? t('flight.unknownWeapon');
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].map(([name, n]) => `${n} × ${name}`).join(', ');
}
