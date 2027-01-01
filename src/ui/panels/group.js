/** The chosen group: all its settings, none of them compulsory. */
import { countriesOfSides } from '../../core/views.js';
import { countryHas, loadTables } from '../../core/tables.js';
import { isPad } from '../../engine/pads.js';
import { canRestore } from '../../core/ops/restore.js';
import { templateOfGroups } from '../../core/templates-own.js';
import { duplicate, remove } from '../actions.js';
import { act, tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, field, section, segmented, select } from '../kit.js';
import { letterOf } from '../letters.js';
import { chooseTemplate } from '../map/tools/template.js';
import { sayRefusal } from '../refusals.js';
import { refsTogether } from '../sets.js';
import { groupOfRef, groupTitle, shownName, templateName } from '../titles.js';
import { toMgrs } from '../rp.js';
import { isSiteLocked } from '../sets.js';
import { giveSettings, lock } from '../several.js';
import { sideLabel } from '../side.js';
import { carriedSection, carrySection } from './carry.js';
import { checksOf } from './checks.js';
import { crateSection } from './crate.js';
import { conductSection } from './equipment/conduct.js';
import { fittingsSection } from './equipment/fittings.js';
import { liverySection } from './equipment/livery.js';
import { loadCard, loadSection } from './equipment/load.js';
import { radioSection } from './equipment/radio.js';
import { supportSection } from './equipment/support.js';
import { startSection } from './equipment/start.js';
import { padSection } from './equipment/stock.js';
import { tasksSection } from './equipment/tasks.js';
import { farNotice, stillTooFar } from './far.js';
import { flightSection } from './flight.js';
import { lifeButton } from './life.js';
import { slotOf } from './order.js';
import { ordersSection } from './orders.js';
import { routeSection } from './route.js';
import { keepOwn, newOwn } from './templates/shelf.js';
import { triggersOfGroup } from './triggers/of_group.js';
import { timelineOfFlight } from './timeline.js';
import { truckSection } from './trucks.js';
import { shipSection } from './ship.js';
import { formationSection, unitsSection } from './units.js';
import { reasonsOf } from '../way_there.js';
import { whyList } from '../why.js';

/** @param {import('../app.js').App} app @param {import('./order.js').Generator} generator */
export function groupPanel(app, generator) {
  const { state } = app.store, group = groupOfRef(state, app.session.selection.get()), { category } = group;
  const isFlight = category === 'plane' || category === 'helicopter';
  const far = isFlight && stillTooFar(state, () => checksOf(app));
  return el('div', {}, backRow(app, group), about(group, state, app.in3d?.facts), far && farNotice(state, far, generator),
    isFlight && timelineOfFlight(app, group),
    group.meta?.why?.length > 0 && section({ id: 'group.why', title: t(isFlight ? 'group.whyRoute' : 'group.why'),
      body: [whyList(reasonsOf(app.store, group))] }),
    ...(isFlight ? [flightSection, carriedSection, supportSection, startSection, loadCard, loadSection, liverySection, radioSection,
      fittingsSection] : [])
      .map(part => part(app, group)),
    category !== 'static' && routeSection(app, group, generator),
    category !== 'static' && tasksSection(app, group),
    category === 'ship' && shipSection(app, group),
    ['vehicle', 'ship'].includes(category) && group.units.length > 1 && formationSection(app, group),
    unitsSection(app, group),
    category === 'vehicle' && carrySection(app, group),
    category === 'static' && crateSection(app, group),
    category !== 'static' && conductSection(app, group),
    category !== 'static' && ordersSection(app, group),
    triggersOfGroup(app, group),
    category === 'static' && truckSection(app, group),
    category === 'static' && padSection(app, group),
    isPad(group) && el('div', { class: 'mg-pad' }, lifeButton(app, { padId: group.units.find(({ kind }) => kind === 'Heliports').id })),
    sideSection(app, group),
    actions(app, group, generator));
}

/** Back, the name, « Rétablir ». A name that is taken stays in the field, with one that is free. */
function backRow(app, group) {
  const control = el('input', { type: 'text', name: 'group.name', class: 'mg-name', 'aria-label': t('group.name'), autocomplete: 'off' });
  const shown = shownName(group);
  control.value = shown;
  const name = field({ label: t('group.name'), control, hideLabel: true });
  control.addEventListener('change', () => control.value !== shown && name.refuse(control.value.trim()
    ? tryTo(app, 'set_group', { groupId: group.id, name: control.value.trim() }, 'op.rename') : t('group.name.empty')));
  return el('header', { class: 'mg-back' }, backButton(app), letterOf(app, group), name,
    canRestore(app.store.state, group.id) && button({ label: t('group.restore'), quiet: true,
      onClick: () => act(app, 'restore_group', { groupId: group.id }, 'op.restore') }));
}

/** Leaves the chosen thing for the list. */
export const backButton = app => button({ label: t('group.back'), icon: 'back', iconOnly: true, quiet: true,
  onClick: () => app.session.selection.set(null) });

/** The level that a group was made with; a draw makes some of them lighter than the mission is, to stay within its budget. */
function levelText({ source, level }, drawn) {
  return source === 'generated' && drawn && level !== drawn ? t('group.lighter') : t(`level.${level}`).toLowerCase();
}

/** `facts`: what the view in 3D knows of its place. */
function about(group, { meta: { generator } }, facts) {
  const source = { generated: 'group.source.generated', placed: 'group.source.placed',
    life: 'group.source.life' }[group.meta?.source] ?? 'group.source.file';
  const template = group.meta?.template && templateName(group.meta.template);
  const level = group.meta?.level && levelText(group.meta, generator?.order?.difficulty);
  return el('p', { class: 'mg-about' }, sideLabel(group.side), el('span', {}, t(source)),
    template && el('span', {}, level ? t('group.template', { template, level }) : template),
      el('span', { class: 'mg-data' }, toMgrs(group)), facts);
}

// ---- side and country

/** Only the countries that have everything the group is made of: DCS would drop the rest. */
function countriesFor(app, group) {
  const tables = loadTables(), nameOf = new Map(Object.entries(tables.countries.countries).map(([name, { id }]) => [id, name]));
  const hasAll = name => group.units.every(({ type }) => countryHas(tables, name, group.category, type));
  const sides = countriesOfSides(app.store.state);
  return Object.fromEntries(['blue', 'red']
    .map(side => [side, sides[side].map(id => nameOf.get(id)).filter(name => name && hasAll(name)).sort()]));
}

function sideSection(app, group) {
  const countries = countriesFor(app, group), known = countries[group.side] ?? [];
  const change = country => tryTo(app, 'change_side', { groupId: group.id, country }, 'op.side');
  const options = [...new Set([group.country, ...known])].map(name => ({ value: name, label: name }));
  const toSide = side => (countries[side].length ? change(countries[side][0]) : t('group.side.none'));
  return section({ id: 'group.side', title: t('group.side'), summary: group.country, open: false, body: [
    segmented({ label: t('group.side'), value: group.side, name: 'group.side', hideLabel: true, onChange: toSide,
      options: ['blue', 'red'].map(side => ({ value: side, label: sideLabel(side) })) }),
    select({ label: t('group.country'), value: group.country, name: 'group.country', search: true, options, onChange: change })] });
}

// ---- what can be done with it

function actions(app, group, generator) {
  const { objective } = app.store.state.meta, isObjective = objective?.group === group.id;
  const locked = isSiteLocked(app.store.state, group.id);
  const isFlight = group.category === 'plane' || group.category === 'helicopter';
  return el('div', { class: 'mg-actions' },
    !isFlight && button({ label: isObjective ? t('group.isObjective') : t('group.makeObjective'), icon: 'target', pressed: isObjective,
      name: 'group.objective', onClick: () => act(app, 'set_objective', isObjective ? {} : { groupId: group.id }, 'op.objective') }),
    slotOf(app.store.state, group.id) && button({ label: t('group.anotherPlace'), icon: 'dice',
      onClick: () => generator.another(group.id) }),
    button({ label: t(locked ? 'lock.off' : 'lock.on'), icon: locked ? 'lock' : 'unlock', pressed: locked, name: 'group.lock',
      onClick: () => lock(app.session, [group.id], !locked) }),
    button({ label: t('group.copySettings'), icon: 'settings', name: 'group.copySettings',
      onClick: () => giveSettings(app.session, group.id) }),
    button({ label: t('group.duplicate'), icon: 'copy', onClick: () => duplicate(app.session, group.id) }),
    ['vehicle', 'static'].includes(group.category) && button({ label: t('group.toTemplate'), icon: 'template', name: 'group.toTemplate',
      onClick: () => toTemplate(app, group) }),
    button({ label: t('group.delete'), icon: 'trash', onClick: () => remove(app.session, { kind: 'group', id: group.id }) }));
}

/** Makes a template of the user from the group, with what goes with it, and shows it. */
function toTemplate(app, group) {
  const { state } = app.store, all = refsTogether(app.session, { kind: 'group', id: group.id }).map(ref => groupOfRef(state, ref));
  try {
    const own = templateOfGroups(all, newOwn(groupTitle(group)), loadTables());
    keepOwn(own);
    chooseTemplate(app, { template: own.id, side: group.side });
  } catch (error) {
    if (!error.code) throw error;
    sayRefusal(error);
  }
}
