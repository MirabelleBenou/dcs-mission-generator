/**
 * What the parts of the page share: the open mission, the terrain, what is shown. No DOM here, so that it runs in Node too.
 *
 * @typedef {Object} App
 * @property {import('./session.js').Session|null} session  the open mission with what is chosen and the tool in hand; null at home
 * @property {Object|null} store     the open mission: what createStore of src/core returns (ARCHITECTURE.md, section 6); null at home
 * @property {Work|null} work       what the page knows of the open mission and the mission does not say itself; null at home
 * @property {Object|null} terrain   the terrain of the theatre: what openTerrain returns (section 7); null until it is there
 * @property {Prepared|null} prepared  the session planned in a Ready Room that the mission is for; always null anywhere else
 * @property {import('../ready-room/wing.js').Wing|null} wing   the squadrons of the Ready Room; null anywhere else
 * @property {string} panel          the panel shown: 'mission', 'triggers', 'settings' or 'briefing'
 * @property {boolean} onMap         on a narrow screen, the map is shown instead of the panel
 * @property {(store: Object, work?: Partial<Work>) => void} openMission
 * @property {(changes: Partial<Work>) => void} setWork
 * @property {() => boolean} isTouched   was the open mission changed since its file was opened?
 * @property {() => void} closeMission
 * @property {(terrain: Object|null) => void} setTerrain
 * @property {(prepared: Prepared|null) => void} setPrepared
 * @property {(wing: Object|null) => void} setWing
 * @property {(view: string) => void} show   a panel, or 'map'
 * @property {(fn: (what: 'mission'|'state'|'selection'|'tool'|'terrain'|'prepared'|'view') => void) => void} onChange
 *   'mission': another one, or none; 'state': an operation, an undo, a redo or the end of a gesture; 'selection', 'tool': those of the
 *   session; 'terrain', 'prepared', 'view': the property changed
 *
 * @typedef {Object} Prepared   what a mission takes from its session, where it says nothing yet itself
 * @property {{ event_id: string, occ_date: string, titre: string, debut: string }} event   what goes along with the mission
 * @property {string} title
 * @property {string|null} theatre
 * @property {number|null} sessionMin
 * @property {{ flights: { type: string, count: number }[], seated: number, unseated: string[], maybe: number, left: number }} seats
 *
 * @typedef {Object} Work
 * @property {string} id         under which it is kept on the device
 * @property {string} fileName   the name of the file it comes from, without its extension, or ''
 * @property {import('../export/in_dcs.js').FileBriefing} file   what the file said of its briefing when it was opened
 * @property {boolean} touched                was the mission changed since? Kept with the work: see `isTouched`
 * @property {'known'|'exact'|'none'} intel   what the players are told of the enemy
 * @property {'fr'|'en'|null} lang            that of the briefing, when it is not that of the page
 * @property {'blue'|'red'|null} side         that of the players, when the user has said it
 * @property {boolean|null} ownBriefing       does the .miz take our briefing, when the user has said it
 */
import { fileBriefing } from '../export/in_dcs.js';
import { createSession } from './session.js';

/**
 * @param {{ sayRefusal?: (error: { code: string, params: Object }) => void }} [page]  how the page says that an operation was refused
 * @returns {App}
 */
export function createApp({ sayRefusal } = {}) {
  const listeners = [];
  const tell = what => listeners.forEach(fn => fn(what));
  let first = null;                                         // the state that came with the open mission
  const app = {
    store: null,
    session: null,
    work: null,
    terrain: null,
    prepared: null,
    wing: null,
    panel: 'mission',
    onMap: false,
    openMission(store, { id = newId(), fileName = '', file = fileBriefing(store.state), touched = false, intel = file.intel ?? 'known',
      lang = file.lang, side = file.side, ownBriefing = null } = {}) {
      app.store = store;
      first = store.state;
      app.session = createSession({ store, sayRefusal });
      app.work = { id, fileName, file, touched, intel, lang, side, ownBriefing };
      // the frame is slow to draw: it waits for the end of a gesture, and the map follows it
      store.subscribe(() => app.store === store && !store.gesturing && tell('state'));
      app.session.selection.subscribe(() => tell('selection'));
      app.session.many.subscribe(() => tell('selection'));
      app.session.tool.subscribe(() => tell('tool'));
      app.panel = 'mission';
      tell('mission');
    },
    isTouched: () => app.work.touched || app.store.state !== first,
    closeMission() {
      Object.assign(app, { store: null, session: null, work: null });
      Object.assign(app, { panel: 'mission', onMap: false });
      tell('mission');
    },
    setTerrain(terrain) {
      app.terrain = terrain;
      app.store?.setTerrain(terrain);
      tell('terrain');
    },
    setPrepared(prepared) {
      app.prepared = prepared;
      tell('prepared');
    },
    setWing(wing) {
      app.wing = wing;
      tell('view');
    },
    setWork(changes) {
      app.work = { ...app.work, ...changes };
      tell('view');
    },
    show(view) {
      app.onMap = view === 'map';
      if (!app.onMap) app.panel = view;
      tell('view');
    },
    onChange: fn => listeners.push(fn),
  };
  return app;
}

/** The name of a work on the device. */
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
