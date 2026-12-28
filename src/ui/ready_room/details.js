/** The windows about a planned session: what the Ready Room says of it, and the choice of another one. */
import { daysAround, readSessions } from '../../ready-room/context.js';
import { isSame } from '../../ready-room/address.js';
import { el, rewrite } from '../dom.js';
import { hasText, t } from '../i18n.js';
import { button, card, note, openWindow } from '../kit.js';
import { theatreName } from '../rp.js';
import { anyTypeName } from '../words.js';
import { openInMissionPlan } from './arrival.js';
import { mapText, whenText } from './words.js';

/** @param {import('../app.js').App} app @param {import('./room.js').Room} room */
export function openDetails(app, room) {
  const context = room.context(), event = context?.event ?? room.event();
  const then = run => () => {
    close();
    run();
  };
  const { close } = openWindow({ title: event.titre, body: [el('p', {}, el('b', {}, t('event.for', { when: whenText(event) }))),
    note(t('event.meeting')), ...(context ? aboutSession(app, context) : [])], actions: [
    context?.myWork && button({ label: t('arrival.missionPlan'), name: 'event.missionPlan',
      onClick: () => openInMissionPlan(context.myWork.id) }),
    button({ label: t('event.leave'), name: 'event.leave', onClick: then(room.leave) }),
    button({ label: t('event.other'), name: 'event.other', onClick: then(() => openChoice(room)) }),
  ].filter(Boolean) });
}

function aboutSession(app, context) {
  const { type, durationMin, theatre, pilots } = context;
  const facts = [hasText(`event.type.${type}`) && t(`event.type.${type}`),
    durationMin && t('event.filled.session', { minutes: durationMin }), theatre && mapText(context)].filter(Boolean).join(' · ');
  const here = app.store?.state.theatre, isElsewhere = here && theatre && here !== theatre;
  const [coming, maybe] = [true, false].map(isComing => pilots.filter(pilot => pilot.isComing === isComing));
  return [facts && el('p', {}, facts),
    isElsewhere && note(t('arrival.attach.map', { here: theatreName(here), there: mapText(context) })),
    el('h3', {}, t('event.coming', { n: coming.length })), pilotList(coming),
    maybe.length > 0 && el('h3', {}, t('event.maybe', { n: maybe.length })), maybe.length > 0 && pilotList(maybe)].filter(Boolean);
}

const pilotList = pilots => el('ul', { class: 'mg-pilots' }, ...pilots.map(({ name, isMe, squadron, types }) => {
  const facts = [isMe && t('event.me'), squadron && (squadron.designation || squadron.callsign), types.map(anyTypeName).join(', ')];
  return el('li', {}, el('b', {}, name), ' ', facts.filter(Boolean).join(' · '));
}));

/**
 * Another session to come, among those where the user is coming.
 * @param {import('./room.js').Room} room
 * @param {() => void} [then]  once one was chosen
 */
export async function openChoice(room, then = () => {}) {
  const list = el('div', { class: 'mg-cards mg-cards-wide' }, el('p', {}, t('event.choice.reading')));
  const { close } = openWindow({ title: t('event.choice'), body: [note(t('event.choice.text')), list],
    actions: [button({ label: t('kit.close'), onClick: () => close() })] });
  const now = Date.now(), { from, to } = daysAround(now), answer = await room.client.sessions(from, to);
  const events = answer.ok ? readSessions(answer.value, now) : [];
  const line = event => card({ icon: 'target', title: event.titre, text: whenText(event), pressed: isSame(event, room.event()),
    onClick: () => {
      close();
      if (room.take(event)) then();
    } });
  rewrite(list, events.length ? events.map(line)
    : [el('p', {}, answer.ok ? t('event.choice.none') : t(`event.why.${answer.why === 'gone' ? 'other' : answer.why}`))]);
}
