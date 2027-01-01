/**
 * The event that the mission is prepared for: what the address asks when the page opens, and the line at the head of the panel that says
 * it. Nothing that is written is replaced without asking, and nothing is drawn by itself.
 */
import { eventOf } from '../core/meta.js';
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';
import { briefing } from '../core/views.js';
import { el } from './dom.js';
import { mizOutput } from './finish.js';
import { language, t } from './i18n.js';
import { button, message, note, openWindow } from './kit.js';
import { freshMission } from './panels/fresh.js';
import { isOccurrence, seatsOf, sessionOf } from './ready_room.js';
import { knowsTheatre, theatre, theatreName } from './rp.js';
import { anyTypeName, listText } from './words.js';

/** « mercredi 6 janvier, 21 h »: the hour of the device. */
export function meetingText(debut) {
  const at = new Date(debut), code = language();
  const day = new Intl.DateTimeFormat(code === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(at);
  const minutes = String(at.getMinutes()).padStart(2, '0');
  const hour = code === 'en' ? `${String(at.getHours()).padStart(2, '0')}:${minutes}`
    : `${at.getHours()}\u00a0h${at.getMinutes() ? `\u00a0${minutes}` : ''}`;
  return `${day}, ${hour}`;
}

/** Why the Ready Room did not do, in a sentence. */
export const whyNotText = ({ error, status }) => (error === 'net'
  ? t('ready.error.net', { status: status ?? t('ready.error.network') }) : t(`ready.error.${error}`));

const isSame = (a, b) => a?.event_id.toLowerCase() === b.event_id.toLowerCase() && a?.occ_date === b.occ_date;

/**
 * @param {import('./app.js').App} app
 * @param {{ room: Object, keeper: import('./keep.js').Keeper, generator: import('./panels/order.js').Generator }} parts
 * @returns {{ element: HTMLElement, render: () => void, arrive: () => Promise<void> }}
 */
export function followEvent(app, { room, keeper, generator }) {
  const element = el('div', { class: 'mg-status mg-event', role: 'status' });
  let isOn = false, said = null;                             // what was filled in, for which work

  const eventNow = () => (app.store ? eventOf(app.store.state.meta) : null);
  const render = () => {
    const event = isOn && eventNow(), lines = said && said.work === app.work?.id ? said.lines : [];
    element.replaceChildren(...(!event ? [] : [
      el('p', {}, el('b', {}, t('ready.for', { title: event.titre })), ' ', t('ready.meeting', { when: meetingText(event.debut) })),
      el('div', { class: 'mg-row' },
        button({ label: t('ready.detach'), name: 'ready.detach', quiet: true, onClick: () => detach(event) }),
        lines.length > 0 && button({ label: t('ready.seen'), name: 'ready.seen', quiet: true, onClick: () => {
          said = null;
          render();
        } })),
      ...lines.map(line => note(line)),
    ].filter(Boolean)));
  };
  app.onChange(what => (what === 'mission' || what === 'state') && render());
  room.isOn().then(on => {
    isOn = on;
    render();
  });

  function detach({ titre }) {
    said = null;
    app.store.run('set_event', { event: null }, 'op.event');
    message(t('ready.detached', { title: titre }), { kind: 'done' });
  }

  const say = lines => {
    said = { work: app.work.id, lines };
    render();
  };
  const attach = (context, mission) => ({ op: 'set_event',
    input: { event: { event_id: mission.event_id, occ_date: mission.occ_date, titre: context.titre, debut: context.debut } } });

  // ---- what the event says, in words

  const seatsFor = context => seatsOf(context.inscrits, type => Boolean(loadTables().aircraft.types[type]?.task));

  function peopleLines(context, seats) {
    const sorts = seats.sorts.map(({ type, seats: n }) => (type ? t('ready.seats', { n, type: anyTypeName(type) })
      : t('ready.seats.any', { n })));
    return [
      seats.present ? t('ready.present', { list: listText(sorts) }) : t('ready.present.none'),
      seats.maybe > 0 && t('ready.maybe', { n: seats.maybe }),
      seats.unknown.length > 0 && t('ready.unknownTypes', { list: listText(seats.unknown) }),
      context.mon_travail && t('ready.mine'),
    ].filter(Boolean);
  }

  /** The map of the event, when it is not that of the mission, or one whose ground we do not have. */
  function mapLine({ theatre: its, map_name: shown }, ours) {
    if (!its) return null;
    const name = knowsTheatre(its) ? theatreName(its) : String(shown || its);
    if (its !== ours) return t(knowsTheatre(its) ? 'ready.map.other' : 'ready.map.unknown', { name, ours: theatreName(ours) });
    return loadTables().bareMaps.maps[its] ? t('ready.map.bare', { name }) : null;
  }

  // ---- nothing is in progress: a mission is opened for it, and its order is filled in

  function fill(context, mission) {
    const its = context.theatre && knowsTheatre(context.theatre) ? context.theatre : theatre();
    const tables = loadTables(), seats = seatsFor(context), sessionMin = sessionOf(context);
    const store = createStore(freshMission(generator.period(), null, its), { terrain: app.terrain, tables });
    app.openMission(store);
    store.run('apply_batch', { label: 'op.event', operations: [
      { op: 'set_briefing', input: { title: context.titre } }, attach(context, mission)] }, 'op.event');
    generator.prepare({ ...(sessionMin && { sessionMin }), ...(seats.present && { flights: seats.flights, expected: seats.present }) });
    // the map is told as coming from the event only when it does
    const key = `ready.filled${sessionMin ? '' : '.noLength'}${its === context.theatre ? '' : '.noMap'}`;
    say([
      t(key, { map: theatreName(its), minutes: sessionMin }),
      ...peopleLines(context, seats), seats.left > 0 && t('ready.left', { n: seats.left }), mapLine(context, its),
      t('ready.nothingDrawn'),
    ].filter(Boolean));
  }

  // ---- something is in progress: it is asked what becomes of it

  function ask(context, mission) {
    const { state } = app.store, other = eventOf(state.meta);
    const keep = () => {
      close();
      const untitled = !briefing(state).title;
      app.store.run('apply_batch', { label: 'op.event', operations: [
        ...(untitled ? [{ op: 'set_briefing', input: { title: context.titre } }] : []), attach(context, mission)] }, 'op.event');
      say([...peopleLines(context, seatsFor(context)), mapLine(context, app.store.state.theatre)].filter(Boolean));
    };
    const fresh = async () => {
      close();
      if (await keeper.mayLeave()) fill(context, mission);
    };
    const { close } = openWindow({
      title: t('ready.ask.title', { title: context.titre }),
      body: [
        el('p', {}, t('ready.meeting', { when: meetingText(context.debut) })),
        el('p', {}, t('ready.ask.text')),
        other && el('p', {}, t('ready.ask.other', { title: other.titre })),
        mapLine(context, state.theatre) && el('p', {}, mapLine(context, state.theatre)),
      ].filter(Boolean),
      actions: [
        button({ label: t('ready.ask.save'), icon: 'file', name: 'ready.save', onClick: () => mizOutput.run(app) }),
        button({ label: t('ready.ask.new'), name: 'ready.new', onClick: fresh }),
        button({ label: t('ready.ask.keep'), primary: true, name: 'ready.keep', onClick: keep }),
      ],
    });
  }

  /** Once the work of the tab is back: reads the event of the address, once. */
  async function arrive() {
    if (!room.arrival) return;
    const me = await room.me;
    if (me === 401) return message(t('ready.error.auth'), { kind: 'error' });
    if (me !== 200) return;
    const mission = { event_id: room.arrival.event, occ_date: room.arrival.occ };
    if (!isOccurrence(room.arrival)) return message(t('ready.error.gone'), { kind: 'error' });
    const { context, ...why } = await room.context(mission);
    if (!context) return message(whyNotText(why), { kind: 'error' });
    if (isSame(eventNow(), mission)) return;                       // prepared already: nothing is asked, nothing is written
    if (keeper.worthKeeping()) return ask(context, mission);
    const kept = keeper.works().find(work => work.event && isSame(work.event, mission));
    if (!kept) return fill(context, mission);
    await keeper.resume(kept);
    if (app.store) say([t('ready.resumed'), ...peopleLines(context, seatsFor(context))]);
  }

  return { element, render, arrive };
}
