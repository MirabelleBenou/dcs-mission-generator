/** Several groups in hand: how many and which, what can be done to them all, and the settings of one given to the others. */
import { canTake, sectionsOf } from '../../core/ops/settings.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, dial, note, numberField, section, select, tick } from '../kit.js';
import { showOnMap } from '../rp.js';
import { isLocked } from '../sets.js';
import { keepButton } from '../map/tools/choose.js';
import { changeSideOfAll, chooseSeveral, copySettings, duplicateAll, groupsInHand, lock, movable, removeAll, turnAll } from '../several.js';
import { sideLabel, sideMark } from '../side.js';
import { groupTitle } from '../titles.js';
import { typeName } from '../names.js';
import { number } from '../words.js';
import { allGroups } from './list.js';

const SIDES = ['red', 'blue', 'neutrals'];
/** What is ticked at first: what makes groups behave alike, and moves none of them. */
const ticked = new Set(['orders', 'skill']);

/** @param {import('../app.js').App} app @param {{ search: { text: string }, unfolded: Set<string> }} kept  see allGroups() */
export function severalPanel(app, kept) {
  const { session } = app, list = groupsInHand(session);
  return el('div', {}, head(session, list), list.length ? el('div', {}, about(list), actions(app, list), turnSection(session),
    sideSection(session, list), copySection(session, list)) : note(t('several.start')), ...allGroups(app, kept));
}

const head = (session, list) => el('header', { class: 'mg-back' },
  button({ label: t('several.stop'), icon: 'back', iconOnly: true, quiet: true, name: 'several.stop',
    onClick: () => chooseSeveral(session, false) }),
  el('h2', { tabindex: -1, role: 'status' }, list.length ? t('several.chosen', { n: list.length }) : t('several.title')),
  list.length > 0 && button({ label: t('several.clear'), quiet: true, name: 'several.clear', onClick: () => session.many.set([]) }));

/** « ◆ 10 ◆ 2, 3 verrouillés ». */
function about(list) {
  const locked = list.filter(isLocked).length, units = list.reduce((sum, group) => sum + group.units.length, 0);
  const sides = SIDES.map(side => [side, list.filter(group => group.side === side).length]).filter(([, n]) => n);
  return el('p', { class: 'mg-about' }, ...sides.map(([side, n]) => el('span', {}, sideMark(side), ` ${number(n)}`)),
    el('span', {}, t('several.units', { n: units })), locked > 0 && el('span', {}, t('several.lockedAmong', { n: locked })));
}

function actions(app, list) {
  const { session } = app, ids = list.map(({ id }) => id), locked = list.every(isLocked);
  return el('div', { class: 'mg-actions' },
    button({ label: t('several.show'), icon: 'overview', name: 'several.show', onClick: () => showOnMap(list) }),
    button({ label: t('group.duplicate'), icon: 'copy', name: 'several.duplicate', onClick: () => duplicateAll(session) }),
    button({ label: t(locked ? 'lock.off' : 'lock.on'), icon: locked ? 'lock' : 'unlock', pressed: locked, name: 'several.lock',
      onClick: () => lock(session, ids, !locked) }),
    keepButton(app, 'several.keep'),
    button({ label: t('several.delete'), icon: 'trash', name: 'several.delete', onClick: () => removeAll(session) }));
}

/** By how much, not to where: each group keeps its own heading beside the others. */
function turnSection(session) {
  const { groups: free } = movable(session);
  if (free.length < 2) return null;
  const by = deg => turnAll(session, deg > 180 ? deg - 360 : deg);
  return section({ id: 'several.turn', title: t('several.turn.title'), open: false, body: [
    el('div', { class: 'mg-heading-field' },
      numberField({ label: t('several.turn.by'), name: 'several.turn', bare: true, value: 0, min: -359, max: 359, unit: '°',
        onChange: by }),
      dial({ label: t('several.turn'), name: 'several.dial', value: 0, onChange: by })),
    note(t('several.turn.help'))] });
}

function sideSection(session, list) {
  const sides = [...new Set(list.map(({ side }) => side))];
  return section({ id: 'several.side', title: t('group.side'), open: false,
    summary: sides.length === 1 ? t(`side.${sides[0]}`) : t('several.sides'),
    body: [el('div', { class: 'mg-two' }, ...['blue', 'red'].map(side => {
      const change = button({ label: t(`side.${side}`), name: `several.side.${side}`, disabled: sides.length === 1 && sides[0] === side,
        onClick: () => changeSideOfAll(session, side) });
      change.replaceChildren(sideLabel(side));
      return change;
    })), note(t('several.side.help'))] });
}

// ---- the settings of one, given to the others

function copySection(session, list) {
  const { source } = session.tool.get().options, from = list.find(({ id }) => id === source) ?? list[0];
  const others = list.filter(group => group !== from), offered = sectionsOf(from);
  if (!offered.length && list.every(group => !sectionsOf(group).length)) return null;
  const from_ = select({ label: t('several.copy.from'), name: 'several.source', value: String(from.id), search: list.length > 12,
    options: list.map(group => ({ value: String(group.id), label: nameOf(group) })),
    onChange: id => session.tool.set('choose', { source: Number(id) }) });
  const lines = offered.map(name => {
    const n = others.filter(group => canTake(name, from, group)).length;
    const line = tick({ label: t(`several.copy.${name}`), name: `several.copy.${name}`, value: ticked.has(name) && n > 0,
      onChange: on => (on ? ticked.add(name) : ticked.delete(name)) });
    line.lastChild.append(el('small', {}, [valueOf(name, from), t('several.copy.takers', { n })].filter(Boolean).join(' · ')));
    line.querySelector('input').disabled = !n;
    return line;
  });
  const give = button({ label: t('several.copy.to', { n: others.length }), icon: 'copy', name: 'several.copy', disabled: !others.length,
    onClick: () => copySettings(session, from.id, offered.filter(name => ticked.has(name))) });
  return section({ id: 'several.copy', title: t('several.copy.title'), open: source !== null && source !== undefined, summary: nameOf(from),
    body: [from_, ...(offered.length ? [...lines, give] : [note(t('several.copy.nothing'))]),
      !others.length && note(t('several.copy.alone'))].filter(Boolean) });
}

const nameOf = group => (groupTitle(group) === group.name ? group.name : `${group.name} · ${groupTitle(group)}`);

/** What the group gives, in a few words, where a few words say it. */
function valueOf(name, { meta, units, route, category }) {
  if (name === 'formation') return t(`layout.${meta.formation}`);
  if (name === 'skill') return t(`skill.${units[0].skill}`);
  if (name === 'route') return t('several.copy.points', { n: route.length - 1 });
  return ['load', 'livery', 'radio', 'aircraftOptions'].includes(name) ? typeName(loadTables(), category, units[0].type) : '';
}
