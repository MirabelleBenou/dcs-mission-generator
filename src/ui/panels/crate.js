/** A crate: what it weighs, where it is to be delivered, and who could lift it. What nobody knows is said as it is. */
import { loadTables } from '../../core/tables.js';
import { crateRange, isLoad, liftersOf } from '../../core/transport.js';
import { startValues } from '../../core/triggers/recipes.js';
import { groups } from '../../core/views.js';
import { indexOf } from '../../core/walk.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { button, note, numberField, section } from '../kit.js';
import { anyTypeName, number } from '../words.js';
import { pickOnMap } from './equipment/pick.js';
import { tryTo } from './run.js';
import { openById } from './triggers/sentence.js';
import { readOnly } from './triggers/new.js';
import { change, listed, whyNotAdded } from './triggers/write.js';
import { fullName } from './triggers/words.js';

const RECIPE = 'loadDelivered';

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group */
export function crateSection(app, group) {
  const [unit] = group.units;
  if (!unit || !isLoad(unit)) return null;
  const massKg = Math.round(unit.look.mass ?? loadTables().statics.types[unit.type]?.massKg ?? 0);
  const { minKg, maxKg, known } = crateRange(loadTables(), unit.type), isFixed = minKg === maxKg;
  const weigh = value => tryTo(app, 'set_load', { groupId: group.id, massKg: value }, 'op.mass');
  return section({ id: 'group.crate', title: t('crate.title'), summary: `${number(massKg)}\u00a0kg`, body: [
    !(isFixed && massKg === minKg) && massField({ type: unit.type, massKg, onChange: weigh }),
    isFixed && note(t('crate.fixed', { kg: number(minKg) })),
    !known && note(t('crate.rangeUnknown', { min: number(minKg), max: number(maxKg) })),
    ...delivery(app, group),
    el('h4', {}, t('crate.lifters')),
    ...lifters(app, group, massKg),
  ].filter(Boolean) });
}

/** The mass of a crate. */
export function massField({ type, massKg, onChange }) {
  const { minKg, maxKg } = crateRange(loadTables(), type);
  return numberField({ label: t('crate.mass'), name: 'crate.mass', unit: 'kg', value: massKg, min: minKg, max: maxKg, step: 100,
    onChange });
}

/** The sentence that says it is delivered, or the gesture that writes it. */
function delivery(app, { id, side }) {
  const { state } = app.store, there = listed(app).sentences.filter(({ recipe, values }) => recipe === RECIPE && values.loadId === id);
  // one place for a crate: touched again, the map changes it
  const [sentence] = there;
  const write = pos => {
    if (sentence) return change(app, sentence, 'to', pos);
    const values = { ...startValues(loadTables(), RECIPE, language()), loadId: id, to: pos, side };
    return whyNotAdded(app, { recipe: RECIPE, values });
  };
  const ask = () => pickOnMap(app, { text: t('crate.where'),
      onTouch: ({ point: { x, y } }) => write({ x: Math.round(x), y: Math.round(y) }) }),
    pick = button({ label: t(sentence ? 'crate.elsewhere' : 'crate.deliver'), icon: 'map', name: 'crate.deliver', onClick: ask });
  return [...there.map(sentence => el('button', { type: 'button', class: 'mg-recipe', name: `crate.sentence.${sentence.id}`,
    onclick: () => openById(app, sentence.id) }, el('span', {}, ...readOnly(state, sentence)))), pick, note(t('crate.unseen'))];
}

/** One line for each helicopter flight of the side: it can, it cannot, or nobody knows. */
function lifters({ store: { state } }, { side }, massKg) {
  const flights = groups(state).filter(group => group.side === side && group.category === 'helicopter'),
    tableOf = id => indexOf(state.docs.mission.root).groups.get(id).table, all = liftersOf(loadTables(), flights, tableOf, massKg);
  if (!all.length) return [note(t('crate.nobody'))];
  const line = ({ id, type, hook, hookKg, leftKg, lifts }) => {
    const cannot = hook === false ? 'noHook' : hookKg !== null && hookKg < massKg ? 'overHook' : 'no';
    const said = `crate.lifts.${lifts === null ? 'unknown' : lifts ? 'yes' : cannot}`;
    const flight = fullName(flights.find(one => one.id === id)), left = leftKg === null ? '' : number(leftKg);
    return el('li', {}, t(said, { flight, type: anyTypeName(type), left, most: hookKg === null ? '' : number(hookKg) }),
      hook === null ? ` ${t('crate.hook.unknown')}` : '');
  };
  return [el('ul', { class: 'mg-lifters' }, ...all.map(line)), note(t('crate.lifts.text'))];
}
