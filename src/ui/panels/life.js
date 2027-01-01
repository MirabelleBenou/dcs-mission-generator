/** « Donner de la vie »: what makes a base look lived in, put in one touch and taken away in another. */
import { LIFE_KINDS, LIFE_LEVELS, isLife, lifeOf, sortLife, usualLife } from '../../core/life.js';
import { lifeDeckOf } from '../../core/deck-room.js';
import { distance } from '../../core/geo.js';
import { loadTables } from '../../core/tables.js';
import { countriesOfSides, groups } from '../../core/views.js';
import { KINDS_READY, KINDS_USUAL, lifeFor } from '../../engine/life/index.js';
import { isPad } from '../../engine/pads.js';
import { KEPT_FREE } from '../../engine/life/stands.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, message, note, numberField, section, segmented, select, tick } from '../kit.js';
import {
  basesText, countText, isLifeShown, lifeByBase, lifeCount, lifeIn, lifeText, lifeTold, onTheSpot, showLife,
  toldTexts,
} from '../life.js';
import { baseOption } from '../names.js';
import { refusalText } from '../refusals.js';
import { setMode, showOnMap } from '../rp.js';
import { sideLabel } from '../side.js';
import { groupTitle, sideOfPlayers } from '../titles.js';
import { newSeed } from './asked.js';
import { pickOnMap } from './equipment/pick.js';

/** What is asked in the panel of each mission that is open, until it is put. */
const views = new WeakMap();
const viewOf = ({ session }) => views.get(session);
const PLACES = ['players', 'side', 'chosen'];
/** A finger that falls that close to a base means it. */
const NEAR_M = 4000;
const MOST_FREE = 40;
/** As close as the map goes to show a base: its things are then apart. */
const CLOSE_ZOOM = 17;

const fresh = app => ({ ...usualLife(KINDS_USUAL), side: sideOfPlayers(app) ?? 'blue', seed: newSeed() });
const askedIn = app => viewOf(app)?.asked ?? lifeOf(app.store.state)?.asked ?? fresh(app);
const contextOf = ({ store: { state, terrain } }) => ({ state, terrain, tables: loadTables() });

export const isLifeOpen = app => Boolean(app.session && viewOf(app)?.isOpen);

/**
 * Shows the panel; with a base, for that one.
 * @param {import('../app.js').App} app @param {{ airbaseId?: number, padId?: number }} [base]
 */
export function openLife(app, base = null) {
  const asked = askedIn(app);
  views.set(app.session, { isOpen: true, asked: base ? { ...asked, where: 'chosen', chosen: [base] } : asked });
  app.session.selection.set(null);
  app.show('mission');
}

function closeLife(app) {
  views.delete(app.session);
  app.show('mission');
}

/** What would be put, without putting it. Worked out once for the same mission and the same wish. */
const planned = new WeakMap();
function planFor(app, asked) {
  const { state } = app.store, last = planned.get(state), key = `${JSON.stringify(asked)} ${Boolean(app.store.terrain)}`;
  if (last?.key === key) return last.life;
  const life = lifeFor(asked, contextOf(app));
  planned.set(state, { key, life });
  return life;
}

const planCount = ({ count: { statics, flights } }) => ({ n: statics, flights });
const isSome = ({ count: { statics, flights } }) => statics + flights > 0;

/**
 * Puts what is asked in the place of what was there. @returns {boolean} was anything put?
 * @param {import('../app.js').App} app @param {import('../../engine/life/index.js').Asked} asked
 */
function put(app, asked) {
  const life = planFor(app, asked);
  if (!isSome(life)) return false;
  const result = app.store.run('apply_batch', { label: 'op.life', operations: life.operations }, 'op.life');
  if (!result.ok) return void message(refusalText(result.error), { kind: 'error' });
  const text = lifeText('life.done', planCount(life), { bases: basesText(given(life)) });
  message(text, { kind: 'done', ...(!isLifeOpen(app) && { action: { label: t('life.settings'), run: () => openLife(app) } }) });
  return true;
}

/** Everything goes, what somebody moved too; a padlock holds, and so does what something else names. */
function takeAway(app) {
  const { held } = sortLife(app.store.state);
  const result = app.session.run('set_life', { asked: null, evenIfTouched: true }, 'op.lifeAway');
  if (result.ok) message(held.length ? t('life.gone.but', { n: held.length }) : t('life.gone'), { kind: 'done' });
}

// ---- in the list of the mission

/** One touch gives life, another takes it away; in between, one line for all of it, base by base. */
export function lifePart(app, { unfolded, redraw }) {
  const all = lifeIn(app.store.state);
  const settings = button({ label: t('life.settings'), name: 'life.settings', quiet: true, onClick: () => openLife(app) });
  if (!all.length) {
    const give = () => (put(app, askedIn(app)) ? undefined : openLife(app));
    return el('section', { class: 'mg-life' }, el('div', { class: 'mg-row' },
      button({ label: t('life.give'), icon: 'life', name: 'life.give', onClick: give }), settings), note(t('life.give.text')));
  }
  const isOpen = unfolded.has('life'), toggle = () => {
    if (!unfolded.delete('life')) unfolded.add('life');
    redraw();
  };
  const line = el('button', { type: 'button', class: 'mg-item', name: 'life.line', 'aria-expanded': String(isOpen), onclick: toggle },
    el('span', { class: 'mg-item-text' }, el('b', {}, lifeText('life.line', lifeCount(all))),
      el('small', {}, basesText(lifeByBase(app.store)))));
  const eye = button({ label: t(isLifeShown() ? 'life.hide' : 'life.show'), icon: 'eye', iconOnly: true, quiet: true, name: 'life.eye',
    pressed: isLifeShown(), onClick: () => {
      showLife(!isLifeShown());
      app.show(app.panel);
    } });
  const told = lifeTold(app.store.state);
  return el('section', { class: 'mg-life', 'aria-label': t('life.title') }, el('div', { class: 'mg-set-line' }, line, eye),
    isOpen && el('div', { class: 'mg-set-pieces' }, ...lifeByBase(app.store).map(base => baseRow(base)),
      told.length > 0 && el('ul', { class: 'mg-warnings' }, ...told.map(text => el('li', {}, text)))),
    el('div', { class: 'mg-row' }, button({ label: t('life.remove'), icon: 'trash', name: 'life.remove', onClick: () => takeAway(app) }),
      settings));
}

const baseRow = ({ site, name, list }) => el('button', { type: 'button', class: 'mg-item', name: `life.${site}`,
  onclick: () => showOnMap(onTheSpot(list), CLOSE_ZOOM) }, el('span', { class: 'mg-item-text' }, el('b', {}, name),
  el('small', {}, countText(lifeCount(list)))));

// ---- the panel

export function lifePanel(app) {
  const asked = askedIn(app), plan = planFor(app, asked), has = lifeIn(app.store.state).length;
  const set = changes => {
    views.set(app.session, { isOpen: true, asked: { ...askedIn(app), ...changes } });
    app.show('mission');
  };
  return el('div', { class: 'mg-life-panel' },
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('life.title')), el('p', {}, t('life.text')))),
    el('div', { class: 'mg-pad' }, has > 0 && el('div', { class: 'mg-life-there' }, note(lifeText('life.there',
      lifeCount(lifeIn(app.store.state)), { bases: basesText(lifeByBase(app.store)) })),
        button({ label: t('life.remove'), icon: 'trash', name: 'life.remove',
      onClick: () => takeAway(app) })),
    segmented({ label: t('life.level'), name: 'life.level', value: asked.level, onChange: level => set({ level }),
      options: LIFE_LEVELS.map(value => ({ value, label: t(`life.level.${value}`) })) }),
    ...KINDS_READY.flatMap(kind => kindRow(app, kind, asked, set)),
    sideRow(app, plan, asked, set),
    previewOf(app, plan, asked)),
    section({ id: 'life.settings', title: t('life.settings.title'), open: asked.where === 'chosen' || !plan.bases.length,
      summary: t(`life.where.${asked.where}`), body: settingsOf(app, asked, set) }),
    el('div', { class: 'mg-pad' }, note(t('life.unseen')),
      ['traffic', 'battles'].some(kind => asked.kinds.includes(kind)) && note(t('life.unseen.sky'))));
}

/** A kind that has nowhere to go says why, and cannot be ticked. */
function kindRow(app, kind, asked, set) {
  const why = whyNot(app, kind), on = asked.kinds.includes(kind) && !why;
  return [tick({ label: t(`life.kind.${kind}`), name: `life.kind.${kind}`, value: on, disabled: Boolean(why),
    onChange: wanted => set({ kinds: LIFE_KINDS.filter(one => (one === kind ? wanted : asked.kinds.includes(one))) }) }),
  why && note(why), on && MORE[kind]?.(app, asked, set)].filter(Boolean);
}

/** What a kind says or asks once it is ticked. */
const MORE = { traffic: () => note(t('life.traffic.help')), battles: foeField };

/** Against whom: asked only where the mission has nobody on the other side. */
function foeField({ store: { state } }, asked, set) {
  const side = groups(state).find(({ players }) => players > 0)?.side ?? asked.side ?? 'blue', foe = side === 'blue' ? 'red' : 'blue';
  if (groups(state).some(group => group.side === foe && group.category !== 'static' && !isLife(group))) return note(t('life.battles.help'));
  const { countries } = loadTables().countries, members = new Set(countriesOfSides(state)[foe]);
  const names = Object.keys(countries).filter(name => members.has(countries[name].id)).sort((a, b) => a.localeCompare(b));
  return select({ label: t('life.foe'), name: 'life.foe', search: true, value: asked.foe ?? '',
    options: [{ value: '', label: t('life.foe.none') }, ...names.map(value => ({ value, label: value }))],
    onChange: value => set({ foe: value || undefined }) });
}

function whyNot({ store: { state, terrain } }, kind) {
  if (kind === 'pads') return groups(state).some(isPad) ? '' : t('life.none.pads');
  if (kind === 'decks') return SHIPS(state).length ? '' : t('life.none.decks');
  return !['stands', 'traffic'].includes(kind) || terrain?.airfields.length ? '' : t('life.none.stands');
}

/** Whose is a base that is nobody's: asked only then. */
function sideRow(app, plan, asked, set) {
  if (asked.where !== 'chosen' || !asked.chosen?.length) return null;
  const sides = new Map(app.store.run('list_airbases', { limit: 1000 }).airbases.map(({ id, side }) => [id, side]));
  const isNobodys = asked.chosen.some(({ airbaseId }) => airbaseId && !['blue', 'red'].includes(sides.get(airbaseId)));
  return isNobodys && segmented({ label: t('life.side'), name: 'life.side', value: asked.side ?? 'blue', onChange: side => set({ side }),
    options: ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })) });
}

/** Is what is asked what stands there? */
const isThere = (app, asked) => lifeIn(app.store.state).length > 0
  && JSON.stringify(asked) === JSON.stringify(lifeOf(app.store.state)?.asked);

/** How many, before it is put; and what will be missing. */
function previewOf(app, { count, bases, told }, asked) {
  // the field of the adversary already asks it
  const texts = toldTexts(told.filter(({ code }) => !['NO_BASE_OF_PLAYERS', 'NO_BASE_CHOSEN', 'NO_FOE'].includes(code)));
  return el('div', { class: 'mg-life-plan', role: 'status' },
    isThere(app, asked) ? null : bases.length ? el('p', {}, el('b', {}, lifeText('life.plan', planCount({ count }))),
      count.statics > 0 && given({ bases }).length > 0 && ` ${t('life.plan.where', { bases: basesText(given({ bases })) })}`)
      : el('p', {}, t(asked.where === 'chosen' ? 'life.choose' : 'life.nobody')),
    texts.length > 0 && el('ul', { class: 'mg-warnings' }, ...texts.map(text => el('li', {}, text))),
    !bases.length && el('div', { class: 'mg-row' },
      button({ label: t('life.pick'), icon: 'target', name: 'life.pick', onClick: () => pickBase(app) }),
      button({ label: t('life.field'), icon: 'template', name: 'life.field', onClick: () => takeField(app, asked) })));
}

/** A base of helicopters in the open, ready made: once it stands there, it is given life as any pad. */
function takeField(app, { side = 'blue' }) {
  views.delete(app.session);
  app.show('map');
  setMode('edit');
  app.session.tool.set('template', { template: side === 'red' ? 'east-base-helicopters' : 'nato-base-helicopters', side, sideByHand: true,
    level: 'normal', layout: 'A', spot: null, isTurned: false });
}

/** The bases that something is for, those of a deck that cannot take anything being told apart. */
const given = ({ bases }) => bases.filter(({ pieces }) => pieces > 0);

/** The ships whose deck can be given life. */
const SHIPS = state => groups(state).filter(({ category }) => category === 'ship').flatMap(({ units }) => units)
  .filter(({ type }) => lifeDeckOf(loadTables(), type)).map(({ id, name, x, y }) => ({ id, name, x, y }));
const PADS = state => groups(state).filter(isPad).map(group => ({ id: group.units.find(({ kind }) => kind === 'Heliports').id, group,
  x: group.x, y: group.y }));

function settingsOf(app, asked, set) {
  const { state, terrain } = app.store, chosen = asked.chosen ?? [];
  const keyOf = ({ airbaseId, padId, shipId }) => (padId ? `pad ${padId}` : shipId ? `ship ${shipId}` : `${airbaseId}`);
  const fields = (terrain?.airfields ?? []).map(({ id, name }) => ({ ...baseOption(String(id), name) }));
  const pads = PADS(state).map(({ id, group }) => ({ value: `pad ${id}`, label: groupTitle(group) }));
  const ships = SHIPS(state).map(({ id, name }) => ({ value: `ship ${id}`, label: name }));
  const all = [...fields, ...pads, ...ships], nameOf = key => all.find(({ value }) => value === key)?.label ?? key;
  const refOf = key => {
    const [kind, id] = key.split(' ');
    return id ? { [`${kind}Id`]: Number(id) } : { airbaseId: Number(key) };
  };
  const taken = chosen.map(keyOf), free = all.filter(({ value }) => !taken.includes(value));
  return [
    segmented({ label: t('life.where'), name: 'life.where', value: asked.where, onChange: where => set({ where }),
      options: PLACES.map(value => ({ value, label: t(`life.where.${value}`) })) }),
    ...(asked.where === 'chosen' ? [
      ...taken.map(key => el('div', { class: 'mg-life-base' }, el('span', {}, nameOf(key)), button({ label: t('life.leave',
        { base: nameOf(key) }), icon: 'close', iconOnly: true, quiet: true, name: `life.leave.${key}`,
      onClick: () => set({ chosen: chosen.filter(one => keyOf(one) !== key) }) }))),
      select({ label: t('life.add'), name: 'life.add', search: true, value: '', options: [{ value: '', label: t('life.add.none') }, ...free
        .sort((a, b) => a.label.localeCompare(b.label))], onChange: key => key && set({ chosen: [...chosen, refOf(key)] }) }),
      button({ label: t('life.pick'), icon: 'target', name: 'life.pick.more', onClick: () => pickBase(app) })] : []),
    numberField({ label: t('life.keepFree'), name: 'life.keepFree', value: asked.keepFree ?? KEPT_FREE, min: 0, max: MOST_FREE,
      onChange: keepFree => set({ keepFree }) }),
    note(t('life.keepFree.help')),
  ];
}

/** A finger on the map shows the base. */
function pickBase(app) {
  const { state, terrain } = app.store, asked = askedIn(app);
  const places = [...(terrain?.airfields ?? []).map(field => ({ ref: { airbaseId: field.id }, x: field.x, y: field.y })),
    ...PADS(state).map(({ id, x, y }) => ({ ref: { padId: id }, x, y })),
    ...SHIPS(state).map(({ id, x, y }) => ({ ref: { shipId: id }, x, y }))];
  pickOnMap(app, { text: t('life.pick.text'), onTouch: ({ point }) => {
    const near = places.map(place => ({ place, metres: distance(place, point) })).sort((a, b) => a.metres - b.metres)[0];
    if (!near || near.metres > NEAR_M) return t('life.pick.none');
    const isIt = one => JSON.stringify(one) === JSON.stringify(near.place.ref);
    const others = (asked.where === 'chosen' ? asked.chosen ?? [] : []).filter(one => !isIt(one));
    views.set(app.session, { isOpen: true, asked: { ...asked, where: 'chosen', chosen: [...others, near.place.ref] } });
    return '';
  } });
}

/** Back, then one thing to do: put it, put it in the place of what is there, or draw again what is there as it was asked. */
export function lifeFoot(app) {
  const asked = askedIn(app), plan = planFor(app, asked), has = lifeIn(app.store.state).length > 0;
  const again = () => {
    const next = { ...asked, seed: newSeed() };
    views.set(app.session, { isOpen: true, asked: next });
    if (!put(app, next)) app.show('mission');
  };
  return [button({ label: t('life.back'), name: 'life.back', onClick: () => closeLife(app) }),
    isThere(app, asked) ? button({ label: t('life.again'), icon: 'dice', primary: true, name: 'life.again', onClick: again })
      : button({ label: t(has ? 'life.replace' : 'life.put'), icon: 'life', primary: true, name: 'life.put', disabled: !isSome(plan),
        onClick: () => put(app, asked) })];
}

/** « Peupler cette base », on the card of one. @param {{ airbaseId?: number, padId?: number, shipId?: number }} base */
export const lifeButton = (app, base) => button({
  label: t(base.shipId ? 'life.hereDeck' : 'life.here'), icon: 'life', name: 'life.here', onClick: () => openLife(app, base) });

