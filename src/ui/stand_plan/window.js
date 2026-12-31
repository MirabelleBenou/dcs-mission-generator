/**
 * The window where the stand of an aircraft is chosen on the plan of its airfield. A tap on a free stand that is big enough gives it to
 * the aircraft, by `set_start`: one gesture, one « Undo », and the others of the flight keep theirs.
 */
import { loadTables } from '../../core/tables.js';
import { groupById } from '../../core/views.js';
import { el, rewrite } from '../dom.js';
import { t } from '../i18n.js';
import { button, openWindow } from '../kit.js';
import { hourOf } from '../panels/equipment/hours.js';
import { airbaseName } from '../panels/equipment/words.js';
import { tryTo } from '../panels/run.js';
import { plansAddress } from '../rp.js';
import { groupTitle } from '../titles.js';
import { planOf } from './chart.js';
import { standMap, standMark } from './map.js';
import { standsBeside, standsSeen, standsToTake } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';
const PARKS = ['parkingCold', 'parkingHot'];

/** « Plan de Rayak », « Plan d’Akrotiri ». @param {string} base */
export const planName = base => t(/^[AEIOUÀÂÉÈÊÎÔÛ]/i.test(base) ? 'standPlan.ofVowel' : 'standPlan.of', { base });

/** Who else has this stand, and from when. */
function holderText(store, id) {
  const group = groupById(store.state, id), name = groupTitle(group), hour = group.route?.[0]?.etaS;
  if (group.lateActivation) return t('standPlan.holder.late', { name });
  return hour > 0 ? t('standPlan.holder.at', { name, hour: hourOf(store, hour) }) : name;
}

/** A stand in words: its name, what it is, who has it. */
function standText(store, category, { stand, kind, n, holders }) {
  const why = kind === 'small' && t(stand[category] ? 'standPlan.small' : `standPlan.not.${category}`);
  return [t('standPlan.stand', { stand: stand.name }),
    stand.sheltered && t('standPlan.sheltered'),
    (kind === 'own' || kind === 'flight') && t('standPlan.ofAircraft', { n }),
    kind === 'free' && t('standPlan.free'), why,
    holders.length > 0 && t('standPlan.taken', { names: holders.map(id => holderText(store, id)).join(', ') })]
    .filter(Boolean).join(' · ');
}

/** The key of the marks, with those that are on this field. */
function legend(category, seen) {
  const item = (one, text) => {
    const picture = document.createElementNS(SVG, 'svg');
    picture.setAttribute('viewBox', '-18 -18 36 36');
    picture.setAttribute('aria-hidden', 'true');
    const group = document.createElementNS(SVG, 'g');
    group.setAttribute('class', 'mg-stand');
    group.setAttribute('data-kind', one.kind);
    group.append(...standMark(one));
    picture.append(group);
    return el('li', {}, picture, el('span', {}, text));
  };
  const of = (kind, n = null, sheltered = false) => ({ stand: { sheltered }, kind, n });
  const has = kind => seen.some(one => one.kind === kind);
  return [item(of('own'), t('standPlan.key.own')), has('flight') && item(of('flight', 2), t('standPlan.key.flight')),
    item(of('free'), t('standPlan.key.free')), has('taken') && item(of('taken'), t('standPlan.key.taken')),
    has('small') && item(of('small'), t(`standPlan.key.small.${category}`)),
    seen.some(({ stand }) => stand.sheltered) && item(of('free', null, true), t('standPlan.sheltered'))];
}

/**
 * @param {import('../app.js').App} app
 * @param {number} groupId  a flight that starts on a stand of an airfield
 * @param {number} [first]  the aircraft whose stand is chosen
 * @param {() => void} [onClose]
 */
export function openStandPlan(app, groupId, first = 0, onClose = () => {}) {
  const { store } = app, flight = () => groupById(store.state, groupId), airbaseId = flight().route[0].airbaseId;
  const base = airbaseName(store.state, airbaseId), { category } = flight();
  let index = first, seen = [], viewed = 'all';
  const status = el('p', { class: 'mg-standsaid', role: 'status' });
  const say = text => { status.textContent = text; };
  const says = one => standText(store, category, one);
  const hint = () => say(t('standPlan.hint', { n: index + 1 }));

  const map = standMap({
    label: t('standPlan.map'),
    onLook: one => say(says(one)),
    onCrowded: () => say(t('standPlan.closer')),
    onView: mode => {
      viewed = mode;
      drawTools();
    },
    onChoose: choose,
  });
  const aircraft = el('div', { class: 'mg-standwho', role: 'group', 'aria-label': t('standPlan.aircraft') });
  const tools = el('div', { class: 'mg-standtools' }), key = el('ul', { class: 'mg-standkey' });
  const credit = el('p', { class: 'mg-note mg-standcredit', hidden: true });
  const beside = button({ label: t('standPlan.beside'), name: 'standPlan.beside', onClick: () => {
    const stands = standsBeside(context(), flight(), index);
    if (!stands) return say(t('standPlan.noRoom'));
    if (ask(stands)) say(t('standPlan.placed'));
  } });

  const context = () => ({ state: store.state, terrain: store.terrain, tables: loadTables() });

  /** The one operation; a refusal is said here. */
  function ask(stands) {
    const why = tryTo(app, 'set_start', { groupId, start: flight().route[0].type, airbaseId, stands }, 'op.start');
    if (why) say(why);
    return !why;
  }

  function choose(one) {
    if (one.kind === 'flight') {
      pick(one.n - 1);
      return say(says(one));
    }
    if (one.kind !== 'free') return say(says(one));
    const stands = standsToTake(context(), flight(), index, one.stand);
    if (!stands) return say(t('standPlan.noRoom'));
    if (ask(stands)) say(t('standPlan.took', { stand: one.stand.name, n: index + 1 }));
  }

  function pick(next) {
    index = next;
    draw();
    map.showOwn();
    hint();
  }

  function drawTools() {
    const tool = (name, label, onClick, more) => button({ label, name: `standPlan.${name}`, onClick, ...more });
    rewrite(tools, [tool('out', t('standPlan.out'), () => map.zoom(1 / 1.4), { icon: 'minus', iconOnly: true }),
      tool('in', t('standPlan.in'), () => map.zoom(1.4), { icon: 'plus', iconOnly: true }),
      tool('all', t('standPlan.all'), () => map.show('all'), { pressed: viewed === 'all' }),
      tool('own', t('standPlan.own'), () => map.show('own'), { pressed: viewed === 'own',
        disabled: !seen.some(({ kind }) => kind === 'own') })]);
  }

  function draw() {
    const now = flight();
    // the flight has gone, or starts elsewhere: an undo, perhaps
    if (!now || now.route[0].airbaseId !== airbaseId || !PARKS.includes(now.route[0].type)) return shut();
    index = Math.min(index, now.units.length - 1);
    seen = standsSeen(context(), now, index);
    map.update(seen, says);
    const stands = now.units.map(({ stand }) => stand);
    rewrite(aircraft, now.units.length > 1 ? [el('span', { 'aria-hidden': 'true' }, t('standPlan.who')),
      ...now.units.map((unit, i) => el('button', { type: 'button', class: 'mg-button', name: `standPlan.unit.${i}`,
        'aria-pressed': String(i === index), 'aria-label': t('standPlan.unit', { n: i + 1, stand: stands[i] ?? '—' }),
        onclick: () => pick(i) }, `${i + 1} · ${stands[i] ?? '—'}`))] : []);
    beside.hidden = now.units.length < 2;
    beside.disabled = !seen.some(({ kind }) => kind === 'own');
    key.replaceChildren(...legend(category, seen).filter(Boolean));
    drawTools();
  }

  let unsubscribe = () => {}, shut = () => {};
  const { element, close } = openWindow({ title: planName(base), wide: true,
    body: [el('div', { class: 'mg-standbar' }, aircraft, tools), map.element, status, key, credit,
      el('p', { class: 'mg-note mg-standkeys' }, t('standPlan.keys'))],
    actions: [beside, button({ label: t('standPlan.done'), name: 'standPlan.done', primary: true, onClick: () => close() })],
    onClose: () => {
      unsubscribe();
      onClose();
    } });
  element.classList.add('mg-standplan');
  shut = close;
  unsubscribe = store.subscribe(() => element.isConnected && draw());
  draw();
  hint();

  planOf(plansAddress(), store.state.theatre, airbaseId).then(plan => {
    if (!element.isConnected) return;
    if (plan) map.setPlan(plan);
    credit.textContent = t(plan ? 'standPlan.credit' : 'standPlan.none');
    credit.hidden = false;
  });
}
