/**
 * The window where something is put on the deck of a ship: what, in a list, then a place on the plan. The places that are free take it in
 * one touch; the others say who or what would be hindered, and take it all the same if one insists. What is there can be taken away.
 */
import { shipOn } from '../../core/deck-room.js';
import { planOfDeck } from '../../core/deck-places.js';
import { countryHas, loadTables } from '../../core/tables.js';
import { groupById, groupOfUnit } from '../../core/views.js';
import { aircraftGroups } from './deck_types.js';
import { el, rewrite } from '../dom.js';
import { t } from '../i18n.js';
import { button, openWindow, select } from '../kit.js';
import { countryOf } from '../map/place.js';
import { tryTo } from '../panels/run.js';
import { refusalText, warningText } from '../refusals.js';
import { groupTitle } from '../titles.js';
import { anyTypeName } from '../words.js';
import { drawnDeck } from './deck_chart.js';
import { standMap, standMark } from './map.js';
import { placesToPut } from './on_deck.js';

const SVG = 'http://www.w3.org/2000/svg';
/** What was put last, for the next ship. */
let last = null;

/** Is there a plan of this ship to put things on? */
export const canPutOnDeck = type => Boolean(planOfDeck(loadTables(), type));

const keyOf = ({ type, livery }) => (livery ? `${type}|${livery}` : type);
const pieceOf = key => {
  const [type, livery = null] = key.split('|');
  return { type, livery };
};

/** Why a thing would not stand well at a place, in words. */
function problemText(store, { code, spot, groupIds }) {
  const names = groupIds.map(id => t('onDeck.quoted', { name: groupTitle(groupById(store.state, id)) })).join(', ');
  const key = code === 'flight' && !names ? 'onDeck.why.mayCome' : `onDeck.why.${code}`;
  return t(key, { names, spot });
}

function saidOf(store, one) {
  if (one.kind === 'static') return t('onDeck.there', { name: groupTitle(groupById(store.state, one.holders[0])) });
  const spot = t('onDeck.place', { spot: one.stand.name });
  return `${spot} · ${one.kind === 'free' ? t('onDeck.free') : one.problems.map(why => problemText(store, why)).join(', ')}`;
}

function legend(seen) {
  return ['free', 'small', 'static'].filter(kind => seen.some(one => one.kind === kind)).map(kind => {
    const picture = document.createElementNS(SVG, 'svg'), group = document.createElementNS(SVG, 'g');
    picture.setAttribute('viewBox', '-18 -18 36 36');
    picture.setAttribute('aria-hidden', 'true');
    group.setAttribute('class', 'mg-stand');
    group.setAttribute('data-kind', kind);
    group.append(...standMark({ stand: { sheltered: false }, kind, n: null }));
    picture.append(group);
    return el('li', {}, picture, el('span', {}, t(`onDeck.key.${kind}`)));
  });
}

/** @param {import('../app.js').App} app @param {number} shipId  the unit of a ship whose deck has a plan @param {() => void} [onClose] */
export function openPutOnDeck(app, shipId, onClose = () => {}) {
  const { store } = app, tables = loadTables(), ship = () => shipOn(store.state, shipId), context = () => ({ state: store.state, tables });
  const { name, type: hull } = ship(), choices = aircraftGroups(context(), ship());
  let what = last && choices.some(({ options }) => options.some(({ value }) => value === last)) ? last : choices[0].options[0].value;
  let held = null, seen = [];
  const status = el('p', { class: 'mg-standsaid', role: 'status' }), say = text => { status.textContent = text; };
  const more = el('div', { class: 'mg-row mg-deckmore' }), key = el('ul', { class: 'mg-standkey' });
  const map = standMap({ label: t('standPlan.map.deck'), top: t('deckPlan.bow'), namesK: 0, opens: 'all', onView: () => {},
    onLook: one => say(saidOf(store, one)), onCrowded: () => say(t('standPlan.closer')), onChoose: choose });
  const list = el('div', { class: 'mg-deckwhat' });

  function choose(one) {
    held = one;
    if (one.kind === 'free') return put(one);
    say(saidOf(store, one));
    drawMore();
  }

  function put({ place, stand }) {
    const { type, livery } = pieceOf(what), { side, country: own } = groupOfUnit(store.state, shipId);
    const category = tables.aircraft.types[type] ? (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane') : 'static';
    const country = countryHas(tables, own, category, type) ? own : countryOf(app, tables, { side, category, types: [type] });
    if (!country) return;
    const result = app.session.run('add_static', { side, country, type, ...(livery && { livery }),
      onShip: { shipId, aheadM: place.x, rightM: place.y, turnDeg: place.headingDeg } }, 'op.addStatic');
    held = null;
    if (!result.ok) return say(refusalText(result.error));
    const [met] = result.warnings;
    say(met ? `⚠ ${warningText(met)}` : t('onDeck.put', { what: anyTypeName(type), spot: stand.name }));
    drawMore();
  }

  function takeAway({ holders: [id] }) {
    const why = tryTo(app, 'delete_objects', { refs: [{ kind: 'group', id }] }, 'op.delete');
    held = null;
    say(why || t('onDeck.gone'));
    drawMore();
  }

  function drawMore() {
    rewrite(more, [held?.kind === 'small' && button({ label: t('onDeck.anyway'), name: 'onDeck.anyway', onClick: () => put(held) }),
      held?.kind === 'static' && button({ label: t('onDeck.remove'), icon: 'trash', name: 'onDeck.remove', onClick: () => takeAway(held) })]
      .filter(Boolean));
  }

  function draw() {
    const now = ship();
    if (now?.type !== hull) return shut();
    seen = placesToPut(context(), now, pieceOf(what).type);
    if (held) held = seen.find(({ stand }) => stand.id === held.stand.id) ?? null;
    map.update(seen, one => saidOf(store, one));
    key.replaceChildren(...legend(seen));
    drawMore();
  }

  list.append(select({ label: t('onDeck.what'), name: 'onDeck.what', value: what, search: true, options: choices, onChange: value => {
    last = what = value;
    held = null;
    draw();
    hint();
  } }));
  const hint = () => say(t(seen.some(({ kind }) => kind === 'free') ? 'onDeck.hint' : 'onDeck.noneFree'));
  let unsubscribe = () => {}, shut = () => {};
  const { element, close } = openWindow({ title: t('onDeck.title', { ship: name }), wide: true,
    body: [el('div', { class: 'mg-standsheet' }, el('div', { class: 'mg-standbar' }, list), map.element,
      el('div', { class: 'mg-standbelow' }, status, more, key, el('p', { class: 'mg-note' }, t('onDeck.note')),
        el('p', { class: 'mg-note mg-standcredit' }, t('standPlan.credit'))))],
    actions: [button({ label: t('standPlan.done'), name: 'onDeck.done', primary: true, onClick: () => close() })],
    onClose: () => {
      unsubscribe();
      onClose();
    } });
  element.classList.add('mg-standplan');
  shut = close;
  unsubscribe = store.subscribe(() => element.isConnected && draw());
  draw();
  hint();
  map.setPlan(drawnDeck(planOfDeck(tables, hull)));
}

/** « Poser sur le pont », on the card of a ship. */
export const putOnDeckButton = (app, shipId) => button({ label: t('onDeck.open'), icon: 'plus', name: 'onDeck.open',
  onClick: () => openPutOnDeck(app, shipId) });
