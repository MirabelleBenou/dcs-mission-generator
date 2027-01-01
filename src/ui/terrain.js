/**
 * The terrain of the open mission: taken from the page when it carries it, else from the device, or downloaded once and checked by its
 * fingerprint, or read from a file chosen by hand. Without it the page still works; a line above the panel says what is missing and what to
 * do about it. A map that has no terrain file has its airfields and its stands all the same: they are in the page (bare.js).
 */
import { loadTables } from '../core/tables.js';
import { bareTerrain } from '../terrain/bare.js';
import { openTerrain } from '../terrain/terrain.js';
import { keep, readKept } from './device.js';
import { el } from './dom.js';
import { embeddedFile, isEmbedded } from './embedded.js';
import { bytesOf, chooseFile } from './files.js';
import { t } from './i18n.js';
import { button, message } from './kit.js';
import { onTheatre, showTheatre, theatre as shownTheatre, theatreName } from './rp.js';
import { hasWorldRelief } from './terrain_sources.js';
import { sha256 } from './sha256.js';

const ADDRESS = 'https://raw.githubusercontent.com/MirabelleBenou/dcs-mission-generator/main/data/terrain/';
const MB = 1e6;
/** What may be better in a moment; the rest wants another file. */
const NETWORK = ['offline', 'network'];
/** A small terrain is open before anybody could read that it is being read. */
const PATIENCE_MS = 400;

/** Why there is no terrain: `terrain.why.<code>` says it. The codes of TerrainFileError come on top of ours. */
class NoTerrain extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/**
 * Follows the theatre of the open mission, or the one that the bar shows while there is none, and loads its terrain into `app.terrain`.
 * @param {import('./app.js').App} app
 * @param {{ index: Object<string, { file: string, bytes: number, sha256: string }>, bare: string[], usual: string }} options
 *   `bare`: the theatres without a terrain file; `usual`: the theatre to go back to from one that is not offered. An offline page offers
 *   the theatres that it carries, and no other
 * @returns {Follower}
 *
 * @typedef {{ phase: 'none'|'loading'|'reading'|'ready'|'missing'|'bare', theatre: string, received?: number, total?: number,
 *   why?: string }} Status  'reading': its bytes are here, and it takes a while to open; 'bare': there is no file for this theatre
 * @typedef {Object} Follower
 * @property {HTMLElement} element   the line that says where things stand, empty when all is well
 * @property {() => void} render
 * @property {() => Status} status
 * @property {(fn: (status: Status) => void) => void} onStatus
 */
export function followTerrain(app, { index, bare, usual }) {
  const element = el('div', { class: 'mg-status', role: 'status' });
  const all = Object.keys(index), carried = all.filter(theatre => isEmbedded(index[theatre].file));
  const ours = carried.length ? carried : [...all, ...bare];
  const listeners = [];
  let status = { phase: 'none', theatre: null }, turn = 0;

  const say = next => {
    status = { theatre: status.theatre, ...next };
    render();
    listeners.forEach(fn => fn(status));
  };
  const retry = () => load(status.theatre);
  const render = () => element.replaceChildren(...lineOf(status, index[status.theatre], app.terrain, { retry, choose }));

  /** Runs what gives a terrain; only the last one asked for counts. */
  async function take(theatre, give) {
    const mine = ++turn, tellReading = () => mine === turn && say({ phase: 'reading' });
    const open = async bytes => {
      const late = setTimeout(tellReading, PATIENCE_MS);
      return openTerrain(bytes, loadTables()).finally(() => clearTimeout(late));
    };
    try {
      const { terrain, newBytes } = await give({ open, tell: progress => mine === turn && say({ phase: 'loading', ...progress }) });
      if (mine !== turn) return;
      app.setTerrain(terrain);
      say({ phase: 'ready' });
      if (newBytes) await keepTerrain(theatre, index[theatre].file, newBytes);
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      if (mine === turn) say({ phase: 'missing', why: error.code });
    }
  }

  function load(theatre) {
    status = { phase: 'none', theatre };
    const known = index[theatre] ? null : bareTerrain(theatre, loadTables());
    if (app.terrain || known) app.setTerrain(known);
    if (!index[theatre]) {
      turn++;
      return say({ phase: 'bare' });
    }
    return take(theatre, async page => await fromPage(index[theatre], page) ?? await fromDevice(theatre, index[theatre], page)
      ?? fromNetwork(index[theatre], page));
  }

  const choose = () => chooseFile('', file => {
    const { theatre } = status;
    take(theatre, async page => fromFile(await bytesOf(file), index[theatre], page));
  });

  function follow() {
    const its = app.store?.state.theatre;
    const theatre = its ?? [shownTheatre(), usual, ...ours].find(id => ours.includes(id));
    showTheatre(theatre, its ? [its] : ours, Boolean(its) && ours.length > 1);
    if (theatre !== status.theatre) load(theatre);
  }
  app.onChange(what => (what === 'mission' || what === 'state') && follow());
  onTheatre(follow);
  addEventListener('online', () => status.phase === 'missing' && NETWORK.includes(status.why) && load(status.theatre));
  follow();
  return { element, render, status: () => status, onStatus: fn => listeners.push(fn) };
}

// ---- where it comes from: each gives the terrain, and its bytes when the device does not have them yet. `page.open` opens a file and says
// that it takes time, `page.tell` says how far a download is

/** The offline page carries it: the build has checked it against the index. */
async function fromPage({ file }, { open }) {
  const bytes = await embeddedFile(file);
  return bytes && { terrain: await open(bytes) };
}

/** What was kept was checked before; its own checksums tell if the device has damaged it since. */
async function fromDevice(theatre, { file }, { open }) {
  try {
    const kept = await readKept('terrain', theatre);
    return kept?.file === file ? { terrain: await open(kept.bytes) } : null;
  } catch {
    return null;                                                // nothing is kept, or not well: the network has it
  }
}

async function fromNetwork({ file, bytes: total, sha256: expected }, { open, tell }) {
  if (!navigator.onLine) throw new NoTerrain('offline');
  tell({ received: 0, total });
  const bytes = await download(ADDRESS + file, total, received => tell({ received, total }));
  if (await sha256(bytes) !== expected) throw new NoTerrain('otherBytes');
  return { terrain: await open(bytes), newBytes: bytes };
}

async function download(address, total, tell) {
  const bytes = new Uint8Array(total);
  let received = 0;
  try {
    const response = await fetch(address, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (received + part.value.length > total) throw new NoTerrain('otherBytes');
      bytes.set(part.value, received);
      received += part.value.length;
      tell(received);
    }
  } catch (error) {
    throw error instanceof NoTerrain ? error : new NoTerrain('network');
  }
  if (received < total) throw new NoTerrain('network');
  return bytes;
}

/** A file chosen by hand must be the one of the index: its reader says first what is wrong with it, if it can. */
async function fromFile(bytes, { sha256: expected }, { open }) {
  const terrain = await open(bytes);
  if (await sha256(bytes) !== expected) throw new NoTerrain('otherFile');
  return { terrain, newBytes: bytes };
}

async function keepTerrain(theatre, file, bytes) {
  try {
    await keep('terrain', theatre, { file, bytes });
  } catch (error) {
    message(t(`terrain.notKept.${error.code}`), { kind: 'error' });
  }
}

// ---- the line

/** `terrain`: what is open; its relief is known to so many metres only, on a map where it is not read in the files of the game. */
function lineOf({ phase, theatre, received, total, why }, entry, terrain, { retry, choose }) {
  const name = theatre && theatreName(theatre);
  if (phase === 'bare') return [el('p', {}, el('b', {}, t('terrain.bare.title', { name })), ' ', t('terrain.bare.text'))];
  if (phase === 'loading') {
    const text = t('terrain.loading', { name, done: Math.round(received / MB * 10) / 10, total: Math.round(total / MB * 10) / 10 });
    return [el('p', {}, text), el('progress', { max: total, value: received, 'aria-label': text })];
  }
  if (phase === 'reading') return [el('p', { class: 'mg-reading' }, el('i', { 'aria-hidden': 'true' }), t('terrain.reading', { name }))];
  if (phase === 'ready' && terrain?.heightsWithinM)
    return [el('p', { class: 'mg-note' }, t(hasWorldRelief(terrain.sources) ? 'terrain.worldHeights' : 'terrain.drawnHeights'))];
  if (phase !== 'missing') return [];
  const actions = [
    NETWORK.includes(why) && button({ label: t('terrain.retry'), onClick: retry }),
    button({ label: t('terrain.choose'), icon: 'folder', onClick: choose }),
  ];
  return [
    el('p', {}, el('b', {}, t('terrain.missing', { name })), ' ', t(`terrain.why.${why}`), ' ', t('terrain.without')),
    el('p', { class: 'mg-note' }, t('terrain.file'), ' ', el('a', { href: ADDRESS + entry.file, rel: 'noreferrer' }, entry.file)),
    el('div', { class: 'mg-row' }, ...actions.filter(Boolean)),
  ];
}
