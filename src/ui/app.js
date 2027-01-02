/**
 * What the parts of the page share: the open mission, the terrain, what is shown. No DOM here, so that it runs in Node too.
 *
 * @typedef {Object} App
 * @property {import('./session.js').Session|null} session  the open mission with what is chosen and the tool in hand; null at home
 * @property {Object|null} store     the open mission: what createStore of src/core returns (ARCHITECTURE.md, section 6); null at home
 * @property {Work|null} work       what the page knows of the open mission and the mission does not say itself; null at home
 * @property {Object|null} terrain   the terrain of the theatre: what openTerrain returns (section 7); null until it is there
 * @property {string} panel          the panel shown: 'mission', 'triggers', 'settings' or 'briefing'
 * @property {boolean} onMap         on a narrow screen, the map is shown instead of the panel
 * @property {boolean} view3d        the view in 3D lies over the map
 * @property {{ facts: HTMLElement, fromUnit: HTMLElement } | null} in3d  what the view in 3D lends as long as it is open, and keeps up to
 *   date: a line about what is chosen, for its panel, and the button that looks from there, for the bar
 * @property {(lent: Object|null) => void} setView3d  null: it is closed
 * @property {{ base: Object, store: Object, session: import('./session.js').Session, becomes: (key: string) => string[] } | null} draft
 *   what the assistant proposes, while it waits: the map shows it in the place of the mission, which has not changed; `base` is the state
 *   that it starts from, `becomes` says what it does to one thing, `group 12`
 * @property {(draft: App['draft']) => void} setDraft
 * @property {(store: Object, work?: Partial<Work>) => void} openMission
 * @property {(changes: Partial<Work>) => void} setWork
 * @property {() => boolean} isTouched   was the open mission changed since its file was opened?
 * @property {() => Object} stateToWrite  the mission for a file: as it came, to the byte, while nobody has changed anything
 * @property {() => void} closeMission
 * @property {(terrain: Object|null) => void} setTerrain
 * @property {(view: string) => void} show   a panel, or 'map'
 * @property {(fn: (what: 'mission'|'state'|'selection'|'tool'|'offer'|'terrain'|'view'|'draft') => void) => void} onChange
 *   'mission': another one, or none; 'state': an operation, an undo, a redo or the end of a gesture; 'selection', 'tool', 'offer': those
 *   of the session; 'terrain', 'view', 'draft': the property changed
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
 * @property {'blue'|'red'|null} layersFor    who the layers that did not say it were for when the mission was opened
 */
import { drawOf, fileBriefing } from '../export/in_dcs.js';
import { onlySideOfPlayers, withLayerSides } from './layer_sides.js';
import { withOldCards } from './panels/asked.js';
import { createSession } from './session.js';

/**
 * @param {{ sayRefusal?: (error: { code: string, params: Object }) => void,
 *   pickTarget?: (app: App, job: string, field: string, onPick: (value: *) => string) => void }} [page]  how the page says that an
 *   operation was refused, and how something is shown on its map
 * @returns {App}
 */
export function createApp({ sayRefusal, pickTarget } = {}) {
  const listeners = [];
  const tell = what => listeners.forEach(fn => fn(what));
  let came = null, first = null;                            // the open mission as it came, and once its old layers have a side
  const app = {
    store: null,
    session: null,
    work: null,
    terrain: null,
    panel: 'mission',
    onMap: false,
    view3d: false,
    in3d: null,
    draft: null,
    openMission(store, { id = newId(), fileName = '', file = fileBriefing(store.state), touched = false, intel = file.intel ?? 'known',
      lang = file.lang, side = file.side, ownBriefing = null, layersFor } = {}) {
      app.store = store;
      app.work = { id, fileName, file, touched, intel, lang, side, ownBriefing };
      app.work.layersFor = layersFor === undefined ? onlySideOfPlayers(app) : layersFor;
      came = store.state;
      first = withOldCards(withLayerSides(came, app.work.layersFor));
      // the same draw, told with more words: the briefing of the file is still that of this one
      if (file.draw === drawOf(came)) app.work.file = { ...file, draw: drawOf(first) };
      store.begin(first);
      store.byHand();       // what the person does on the screen goes where he says: the ground warns
      app.session = createSession({ store, sayRefusal, pickTarget: pickTarget && ((...what) => pickTarget(app, ...what)) });
      // the frame is slow to draw: it waits for the end of a gesture, and the map follows it
      store.subscribe(() => app.store === store && !store.gesturing && tell('state'));
      app.session.selection.subscribe(() => tell('selection'));
      app.session.many.subscribe(() => tell('selection'));
      app.session.tool.subscribe(() => tell('tool'));
      app.session.offer.subscribe(() => tell('offer'));
      app.panel = 'mission';
      tell('mission');
    },
    isTouched: () => app.work.touched || app.store.state !== first,
    stateToWrite: () => (app.store.state === first ? came : app.store.state),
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
    setWork(changes) {
      app.work = { ...app.work, ...changes };
      tell('view');
    },
    setView3d(lent) {
      Object.assign(app, { view3d: lent !== null, in3d: lent });
      tell('view');
    },
    setDraft(draft) {
      if (draft === app.draft) return;
      app.draft = draft;
      tell('draft');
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
