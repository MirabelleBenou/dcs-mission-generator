/**
 * « Remettre à la mission »: the files for the players go to the session that the mission is for, one by one. What says where the enemy
 * is does not go without a question, and nothing takes the place of something else without one. Who may not hand in is told before.
 */
import { handIn, readMine, replacedBy } from '../../ready-room/hand_in.js';
import { isSame } from '../../ready-room/address.js';
import { readContext } from '../../ready-room/context.js';
import { saveMiz } from '../../core/miz.js';
import { groups } from '../../core/views.js';
import { exportLayers } from '../../export/layers.js';
import { exportPackages } from '../../export/packages.js';
import { exportWork } from '../../export/work.js';
import { el, rewrite } from '../dom.js';
import { exportOptions, missionToGive, mizOutput, withoutProjection } from '../finish.js';
import { t } from '../i18n.js';
import { button, confirmLoss, note, notice, openWindow, relabel, tick } from '../kit.js';
import { sayRefusal } from '../refusals.js';
import { titleOf } from '../titles.js';
import { warningsList } from '../told.js';
import { spoken } from '../words.js';
import { openInMissionPlan } from './arrival.js';
import { openChoice } from './details.js';
import { depositText, eventText } from './words.js';

const LONGEST_NAME = 120;
const MOST_NAMES = 10;
const GO = 'handIn.go';

/** @param {import('./room.js').Room} room @returns {import('../finish.js').Output} */
export const handInOutput = room => ({ id: 'handIn', icon: 'handIn', run: app => openHandIn(app, room) });

/** What there is to hand in. The names are what the others read in the list, and what tells a file given before from a new one. */
function piecesOf(app) {
  if (withoutProjection(app)) return { files: [], leaks: [] };
  const { state } = app.store, options = exportOptions(app);
  const packages = groups(state).some(({ players }) => players) ? exportPackages(state, options).files : [];
  const piece = (id, kind, name, file, title) => ({ id, kind, name: [...name].slice(0, LONGEST_NAME).join(''), title,
    content: JSON.stringify(file) });
  const work = exportWork(state, options);
  // a text of the user may name what the level hides: that is not for the others either
  return { leaks: work.warnings.filter(({ code }) => code === 'NAME_IN_TEXT'), files: [
    piece('work', 'travail', titleOf(app) || t('mission.unnamed'), work.file, t('output.missionPlan.title')),
    ...packages.map(({ flight, file }, i) => piece(`package.${i}`, 'paquet', flight, file, t('handIn.package', { flight }))),
    piece('layers', 'calque', t('handIn.layers.name'), exportLayers(state, options).file, t('output.layers.title')),
  ] };
}

/** The mission itself, for a Ready Room that takes it: it knows then who may read it. */
const missionPiece = app => ({ id: 'miz', kind: 'mission', name: [...titleOf(app) || t('mission.unnamed')].slice(0, LONGEST_NAME).join(''),
  title: t('output.miz.title') });

function openHandIn(app, room) {
  const { client } = room, isExact = app.work.intel === 'exact', { files, leaks } = piecesOf(app);
  const wanted = new Set(isExact ? [] : files.map(({ id }) => id)), results = new Map();
  const body = el('div', { class: 'mg-finish mg-hand-in' });
  let context = null, mine = [], why = '', isBusy = true;

  const pieces = () => [...files, ...(context?.takesMissions ? [missionPiece(app)] : [])];
  const chosen = () => pieces().filter(({ id }) => wanted.has(id) && !results.get(id)?.ok);

  // ---- what the Ready Room says, read again before anything is given: another tab may have been there

  async function read() {
    const event = room.event();
    [isBusy, why] = [true, ''];
    draw();
    const said = await client.context(event), next = said.ok ? readContext(said.value, event) : null;
    // who is not coming hands nothing in, and may not read the list either
    const deposits = next?.mayHandIn ? await client.deposits(event) : { ok: true };
    if (!isSame(event, room.event())) return false;
    [isBusy, context] = [false, next];
    if (!context) why = said.ok ? 'other' : said.why;
    else if (!deposits.ok) why = deposits.why;
    mine = deposits.ok ? readMine(deposits.value) : [];
    if (context) room.learn(context);
    draw();
    return !why && context.mayHandIn;
  }

  async function send() {
    if (!await read()) return;
    const replacing = chosen().map(piece => ({ ...piece, replaces: replacedBy(piece, mine, context.myWork) }));
    if (!await isAllowed(replacing)) return;
    isBusy = true;
    draw();
    const ready = await withMission(app, replacing);
    if (ready) {
      await handIn(client, room.event(), ready, (piece, result) => {
        results.set(piece.id, result);
        draw();
      });
    }
    isBusy = false;
    draw();
  }

  /** Two questions, only when there is a reason to ask. */
  async function isAllowed(replacing) {
    const isTold = isExact && replacing.some(({ kind }) => kind !== 'mission');
    if (isTold && !await confirmLoss({ title: t('handIn.exact.ask'), text: readersText(context.pilots), verb: t('handIn.exact.verb') })) {
      return false;
    }
    const lost = replacing.filter(({ replaces }) => replaces);
    return !lost.length || confirmLoss({ title: t('handIn.replace', { n: lost.length }), verb: t('handIn.replace.verb'),
      text: lost.map(({ title, replaces }) => `${title}${t('handIn.colon')}${depositText(replaces)}`).join('\n') });
  }

  // ---- the window

  function line(piece) {
    const { id, title } = piece, result = results.get(id);
    if (result?.ok) {
      return el('div', { class: 'mg-given' }, el('span', { class: 'mg-good' }, `✓ ${title}`), id === 'work' && result.id
        && button({ label: t('handIn.open'), name: 'handIn.open', quiet: true, onClick: () => openInMissionPlan(result.id) }));
    }
    const replaced = replacedBy(piece, mine, context.myWork);
    const label = el('span', {}, title, id === 'miz' && el('small', {}, t('handIn.miz.text')),
      replaced && el('small', {}, t('handIn.replaces', { what: depositText(replaced) })),
      result && el('small', { class: 'mg-refusal', role: 'alert' }, whyText(result.why)));
    return tick({ label, name: `handIn.${id}`, value: wanted.has(id), onChange: on => {
      wanted[on ? 'add' : 'delete'](id);
      draw();
    } });
  }

  function choice() {
    if (why) {
      return [el('p', {}, t(`event.why.${why}`)), el('div', { class: 'mg-row' },
        button({ label: t('event.again'), name: 'event.again', onClick: read }))];
    }
    if (!context) return [el('p', {}, t('event.reading'))];
    const given = [...results.values()].filter(({ ok }) => ok).length;
    if (!context.mayHandIn) return [notice({ title: t('handIn.notComing'), text: t('handIn.notComing.text') })];
    return [note(t(`told.${app.work.intel}.short`)), isExact && notice({ title: t('handIn.exact'), text: t('handIn.exact.text') }),
      warningsList(leaks),
      !files.length && note(t(withoutProjection(app))), ...pieces().map(line),
      files.length > 0 && !files.some(({ kind }) => kind === 'paquet') && note(t('handIn.noPackage')),
      given > 0 && el('p', { class: 'mg-good', role: 'status' }, t('handIn.done', { n: given }))];
  }

  function draw() {
    const event = room.event(), n = chosen().length;
    rewrite(body, [el('div', { class: 'mg-to-session' }, el('p', {}, ...(event ? eventText(event) : [t('handIn.noEvent')])),
      button({ label: t(event ? 'event.other' : 'event.choice'), name: 'event.other', disabled: Boolean(isBusy && event),
        onClick: () => openChoice(room, startOver) })),
      ...(event ? choice() : []),
      !context?.takesMissions && el('div', {}, note(t('handIn.miz.later')), el('div', { class: 'mg-row' },
        button({ label: t('handIn.miz.save'), name: 'handIn.miz', icon: 'finish', onClick: () => mizOutput.run(app) })))]);
    relabel(go, n ? t(GO, { n }) : t('handIn.go.none'));
    go.disabled = !event || isBusy || Boolean(why) || !context?.mayHandIn || !n;
  }

  function startOver() {
    results.clear();
    context = null;
    if (room.event()) read();
    else draw();
  }

  const go = button({ label: t('handIn.go.none'), icon: 'handIn', primary: true, name: GO, onClick: send });
  const { close } = openWindow({ title: t('output.handIn.title'), wide: true, body: [body],
    actions: [button({ label: t('kit.close'), onClick: () => close() }), go] });
  startOver();
}

const whyText = why => t(`${['forbidden', 'gone', 'full', 'tooBig', 'refused'].includes(why) ? 'handIn.why' : 'event.why'}.${why}`);

/** Who will read it, by name: today, and whoever signs up later. */
function readersText(pilots) {
  const others = pilots.filter(({ isMe }) => !isMe), left = others.length - MOST_NAMES;
  const names = others.slice(0, left > 0 ? MOST_NAMES : undefined)
    .map(({ name, isComing }) => (isComing ? name : t('handIn.readers.maybe', { name })));
  if (left > 0) names.push(t('handIn.readers.more', { n: left }));
  return `${t('handIn.readers')} ${names.length ? t('handIn.readers.now', { names: spoken().list(names) }) : t('handIn.readers.nobody')}`;
}

/** The .miz is only written when it goes. @returns {Promise<Object[] | null>} null when it cannot be: the screen has said why */
async function withMission(app, pieces) {
  if (!pieces.some(({ id }) => id === 'miz')) return pieces;
  try {
    const written = missionToGive(app);
    if (!written.ok) throw written.error;
    const content = await saveMiz(written.state);
    return pieces.map(piece => (piece.id === 'miz' ? { ...piece, content } : piece));
  } catch (error) {
    if (typeof error.code !== 'string') throw error;
    sayRefusal(error);
    return null;
  }
}
