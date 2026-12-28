/**
 * The page in a Ready Room: the session that the mission is for. It comes from the address, or from the mission itself, which remembers it.
 * What the Ready Room says of it (who is coming, how long, which map) is read again each time, and fills only what is empty. One line
 * above the panel says where things stand. When the Ready Room does not answer, the page is the same as anywhere else, but for a sentence.
 */
import { isInReadyRoom, isSame, readAddress } from '../../ready-room/address.js';
import { clientOf } from '../../ready-room/client.js';
import { oneLine, readContext } from '../../ready-room/context.js';
import { seatsFor, sessionFor } from '../../ready-room/seats.js';
import { readWing } from '../../ready-room/wing.js';
import { loadTables } from '../../core/tables.js';
import { el, rewrite } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { MOST_FLIGHTS } from '../panels/order_flights.js';
import { SESSIONS } from '../panels/order_form.js';
import { titleOf } from '../titles.js';
import { spoken } from '../words.js';
import { askArrival } from './arrival.js';
import { openChoice, openDetails } from './details.js';
import { handInOutput } from './hand_in.js';
import { eventText, mapText } from './words.js';

/** What may be better in a moment. */
const AGAIN = ['signedOut', 'offline', 'other'];

/**
 * @typedef {import('../../ready-room/context.js').Context} Context
 * @typedef {Context['event']} PlannedEvent
 *
 * @typedef {Object} Room
 * @property {HTMLElement} element    the line; empty when there is nothing to say
 * @property {() => void} render
 * @property {import('../finish.js').Output} output   « Remettre à la mission »
 * @property {import('../../ready-room/client.js').Client} client
 * @property {() => PlannedEvent | null} event        the session of the open mission, or of the next one
 * @property {() => Context | null} context           what the Ready Room said of it last
 * @property {(event: PlannedEvent) => boolean} take  the open mission, or the next one, is for this session
 * @property {(context: Context) => void} learn        it was read again
 * @property {() => void} leave                       it is for none
 * @property {() => Promise<void>} start
 */

/**
 * @param {import('../app.js').App} app
 * @param {import('../keep.js').Keeper} keeper
 * @returns {Room | null}  null outside a Ready Room: there is then no line, no button and no question to anybody
 */
export function joinReadyRoom(app, keeper) {
  if (!isInReadyRoom(location)) return null;
  const address = readAddress(location);
  if (address) history.replaceState(history.state, '', address.rest);

  const client = clientOf((...given) => fetch(...given));
  const element = el('div', { class: 'mg-status mg-event', role: 'status' });
  let next = null;                                          // the session of the mission to come, before there is one
  let context = null, trouble = null, reading = null, wing = null, isStarted = false;

  const event = () => app.store?.state.meta.event ?? next;
  const isWaiting = () => Boolean(app.store && next && !app.store.state.meta.event);

  // ---- what the Ready Room says

  const wingRead = client.wing().then(answer => {
    if (!answer.ok) return;                                 // nothing is proposed, nothing is lacking
    wing = readWing(answer.value);
    app.setWing(wing);
  });

  /** Reads a session. Only the last one asked for counts. @returns {Promise<Context | null>} */
  async function read(session) {
    [reading, trouble] = [session, null];
    render();
    const [answer] = await Promise.all([client.context(session), wingRead]);
    if (reading !== session) return null;
    reading = null;
    const said = answer.ok ? readContext(answer.value, session) : null;
    if (!said) trouble = { session, why: answer.ok ? 'other' : answer.why };
    return said;
  }

  const prepared = ({ event: session, title, theatre, durationMin, pilots }) => ({ event: session, title, theatre,
    sessionMin: sessionFor(durationMin, SESSIONS),
    seats: seatsFor(pilots, { isFlown, wing, mostFlights: MOST_FLIGHTS }) });

  function hold(said) {
    context = said;
    app.setPrepared(said && prepared(said));
    render();
  }

  /** The session may have changed with the mission, an undo or another one opened. */
  async function follow() {
    const session = event();
    if (isSame(session, context?.event) || isSame(session, reading) || isSame(session, trouble?.session)) return render();
    if (!session) {
      [reading, trouble] = [null, null];
      return context ? hold(null) : render();
    }
    if (context) hold(null);
    const said = await read(session);
    if (isSame(event(), session)) hold(said);
  }

  // ---- what is done with it

  function take(session) {
    if (!app.store) {
      next = session;
      follow();
      return true;
    }
    const operations = [{ op: 'set_event', input: { event: session } },
      ...(titleOf(app) ? [] : [{ op: 'set_briefing', input: { title: oneLine(session.titre) } }])];
    const { ok } = app.session.run('apply_batch', { label: 'op.event', operations }, 'op.event');
    if (ok) next = null;
    return ok;
  }

  function leave() {
    next = null;
    if (app.store?.state.meta.event) app.session.run('set_event', { event: null }, 'op.eventLeft');
    else follow();
  }

  async function arrive(session) {
    const said = await read(session);
    render();
    if (!said) return;
    if (isSame(event(), session)) return hold(said);
    const { choice, work } = await askArrival(app, keeper, said);
    context = said;
    if (choice === 'attach') take(said.event);
    else if (choice === 'resume') await keeper.resume(work);
    else next = said.event;                                 // nothing was open, or the line keeps the question
    if (isSame(event(), session)) return hold(said);
    [context, next] = [null, null];
    return follow();
  }

  app.onChange(what => {
    if (what === 'mission' && app.store?.state.meta.event) next = null;
    if (isStarted && (what === 'mission' || what === 'state')) follow();
  });

  // ---- the line

  const close = () => {
    trouble = null;
    follow();
  };
  function lineOf() {
    if (reading && !context) return [el('p', {}, t('event.reading'))];
    const now = event(), sentence = trouble && t(`event.why.${trouble.why}`);
    if (trouble && !isSame(trouble.session, now)) {
      return [el('div', {}, el('p', {}, sentence)), el('div', { class: 'mg-row' },
        AGAIN.includes(trouble.why) && button({ label: t('event.again'), name: 'event.again', onClick: () => arrive(trouble.session) }),
        button({ label: t('event.close'), name: 'event.close', quiet: true, onClick: close }))];
    }
    if (!now) return [];
    const again = () => read(trouble.session).then(said => (said ? hold(said) : render()));
    return [el('div', {}, el('p', {}, ...eventText(context?.event ?? now)), sentence && el('p', {}, sentence),
      !app.store && context && el('p', { class: 'mg-note' }, filledText(app.prepared, context))),
      el('div', { class: 'mg-row' },
        isWaiting() && button({ label: t('event.attach'), name: 'event.attach', onClick: () => take(next) }),
        trouble && AGAIN.includes(trouble.why) && button({ label: t('event.again'), name: 'event.again', onClick: again }),
        trouble?.why === 'gone' && button({ label: t('event.other'), name: 'event.other', onClick: () => openChoice(room) }),
        button({ label: t('event.details'), name: 'event.details', quiet: true, onClick: () => openDetails(app, room) }))];
  }
  /** Written again only when it says something else: it is read aloud each time. */
  function render() {
    const line = el('div', {}, ...lineOf());
    if (line.innerHTML !== element.innerHTML) rewrite(element, [...line.childNodes]);
  }

  const room = {
    element, render, client, take, leave, event,
    learn: said => isSame(event(), said.event) && hold(said),
    context: () => context,
    async start() {
      isStarted = true;
      if (address?.asked) return arrive(address.asked);
      await follow();
      if (address?.isWrong) trouble = { session: null, why: 'gone' };
      render();
    },
  };
  room.output = handInOutput(room);
  return room;
}

/** An aircraft that the page can put. */
function isFlown(type) {
  const { types } = loadTables().aircraft;
  return Object.hasOwn(types, type) && Boolean(types[type].task);
}

/** « Repris de la mission : le nom, la carte (Syrie), 90 min, 5 places. », and what is lacking on a map that we do not have. */
function filledText({ title, theatre, sessionMin, seats }, context) {
  const isKnown = !theatre || Object.hasOwn(loadTables().theatres.theatres, theatre);
  const name = theatre && mapText(context);
  const list = [title && t('event.filled.title'), theatre && isKnown && t('event.filled.theatre', { name }),
    sessionMin && t('event.filled.session', { minutes: sessionMin }), seats.seated > 0 && t('event.filled.seats', { n: seats.seated })];
  const filled = t('event.filled', { list: spoken().list(list.filter(Boolean)) });
  return isKnown ? filled : `${filled} ${t('event.noMap', { name })}`;
}
