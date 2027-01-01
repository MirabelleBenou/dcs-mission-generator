/**
 * « Give to the mission », with the other outputs of « Save… »: the work file of Mission Plan and the packages of the flights go to an
 * event of the Ready Room, and the .miz to those in charge of it when it takes it. What goes out is what the files say: it follows « what
 * the players are told of the enemy ».
 */
import { eventOf } from '../core/meta.js';
import { el } from './dom.js';
import { meetingText, whyNotText } from './event.js';
import { flightPackages, mizOf, withoutFlights, withoutProjection, workOf } from './finish.js';
import { t } from './i18n.js';
import { card, confirmLoss, note, select } from './kit.js';
import { oneLine } from './ready_room.js';
import { titleOf } from './titles.js';
import { listText } from './words.js';

const keyOf = mission => `${mission.event_id} ${mission.occ_date}`;
const nameOf = app => oneLine(titleOf(app)) || t('mission.unnamed');

/** @param {import('./app.js').App} app @param {Object} room  @returns {HTMLElement} empty outside a Ready Room */
export function handInSection(app, room) {
  const element = el('div', { class: 'mg-hand-in' });
  room.isOn().then(on => on && fill(app, room, element));
  return element;
}

async function fill(app, room, element) {
  const title = el('h3', {}, t('ready.hand.title')), place = el('div', {});
  element.replaceChildren(title, note(t('ready.hand.loading')));
  const own = eventOf(app.store.state.meta);
  const [listed, attached] = await Promise.all([room.upcoming(Date.now()), own && room.context(own)]);
  // the mission of the work comes first, whether or not it is in the list
  const missions = [...(attached?.context ? [{ ...own, titre: attached.context.titre, debut: attached.context.debut }] : []),
    ...(listed.missions ?? []).filter(one => !own || keyOf(one) !== keyOf(own))];
  const notes = [attached?.error && note(whyNotText(attached)), listed.error && note(whyNotText(listed))].filter(Boolean);
  if (!missions.length) return element.replaceChildren(title, ...notes, ...(notes.length ? [] : [note(t('ready.hand.none'))]));
  // nothing is returned: what a list is given back is why it refuses the choice
  const choose = key => {
    show(app, room, missions.find(one => keyOf(one) === key), place);
  };
  element.replaceChildren(title, ...notes, select({ label: t('ready.hand.mission'), name: 'ready.mission', value: keyOf(missions[0]),
    options: missions.map(one => ({ value: keyOf(one), label: `${one.titre} (${meetingText(one.debut)})` })), onChange: choose }), place);
  choose(keyOf(missions[0]));
}

/** What can be given to one mission: its context is read for it. */
async function show(app, room, mission, place) {
  const asked = keyOf(mission);
  place.dataset.asked = asked;
  place.replaceChildren(note(t('ready.hand.loading')));
  const { context, ...why } = await room.context(mission);
  if (place.dataset.asked !== asked) return;
  if (!context) return place.replaceChildren(note(whyNotText(why)));
  const said = el('p', { role: 'status', class: 'mg-said' });
  const isLate = context.peut_deposer === false;
  const give = what => async () => {
    const buttons = [...place.querySelectorAll('button')];
    const shut = buttons.filter(one => one.disabled);
    buttons.forEach(one => { one.disabled = true; });
    said.textContent = t('ready.hand.sending');
    said.textContent = await what(app, room, mission, context);
    buttons.forEach(one => { one.disabled = shut.includes(one); });
  };
  const offer = (name, icon, missing, send) => card({ icon, name: `ready.${name}`, title: t(`ready.hand.${name}`),
    text: missing ? t(missing) : t(`ready.hand.${name}.text`), disabled: Boolean(missing), onClick: give(send) });
  place.replaceChildren(...[
    isLate && note(t('ready.hand.late')),
    !isLate && note(t('ready.hand.secrets')),
    el('div', { class: 'mg-cards mg-cards-wide' }, ...[
      !isLate && offer('work', 'plan', withoutProjection(app), giveWork),
      !isLate && offer('flights', 'package', withoutFlights(app), giveFlights),
      context.peut_deposer_mission === true && offer('miz', 'file', undefined, giveMission),
    ].filter(Boolean)),
    said,
  ].filter(Boolean));
}

/** What is mine and there already, or why it cannot be told: nothing is sent without knowing it. */
async function mineThere(room, mission, kind) {
  const { deposits, ...why } = await room.deposits(mission);
  return deposits ? { mine: deposits.filter(one => one.kind === kind && one.mien === true) } : why;
}

const askReplace = text => confirmLoss({ title: t('ready.hand.replace.title'), text, verb: t('ready.hand.replace') });

/** One file of a kind for a mission: a second one replaces the first. */
async function giveOne(room, mission, { kind, title, make }) {
  const { mine, ...why } = await mineThere(room, mission, kind);
  if (!mine) return whyNotText(why);
  if (mine.length && !await askReplace(t(`ready.hand.replace.${kind}`, { name: String(mine[0].nom ?? '') }))) {
    return t('ready.hand.nothing');
  }
  const file = await make();
  if (!file) return t('ready.hand.nothing');
  const sent = await room.deposit(mission, { kind, ...file });
  return sent.ok ? t('ready.hand.done', { title }) : whyNotText(sent);
}

const giveWork = async (app, room, mission, { titre }) => giveOne(room, mission, { kind: 'travail', title: titre,
  make: async () => ({ name: nameOf(app), type: 'application/json', body: JSON.stringify(await workOf(app)) }) });

const giveMission = async (app, room, mission, { titre }) => giveOne(room, mission, { kind: 'mission', title: titre, make: async () => {
  const bytes = await mizOf(app);
  return bytes && { name: nameOf(app), type: 'application/octet-stream', body: bytes };
} });

/** One package for each flight of players, under its name: the one of mine that has it is written over. */
async function giveFlights(app, room, mission, { titre }) {
  const { mine, ...why } = await mineThere(room, mission, 'paquet');
  if (!mine) return whyNotText(why);
  const files = flightPackages(app).map(({ flight, file }) => {
    const name = oneLine(flight) || t('file.flight');
    return { name, body: JSON.stringify(file), there: mine.find(one => String(one.nom) === name) };
  });
  const there = files.filter(file => file.there).map(({ name }) => name);
  if (there.length && !await askReplace(t('ready.hand.replace.paquet', { list: listText(there) }))) return t('ready.hand.nothing');
  for (const [done, { name, body, there: old }] of files.entries()) {
    const sent = await room.deposit(mission, { kind: 'paquet', name, body, type: 'application/json',
      ...(old && { replaces: String(old.id) }) });
    if (!sent.ok) return `${t('ready.hand.some', { n: done, all: files.length })} ${whyNotText(sent)}`;
  }
  return t('ready.hand.flights.done', { n: files.length, title: titre });
}
