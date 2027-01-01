/** The ground profile, « Affichage › Profil du sol »: it shows the way of the chosen group, and follows each of its changes. */
import { hasGround } from '../../core/ground.js';
import { linesOf } from '../../core/power-lines.js';
import { display, onDisplay, onLanguage, setRouteCount, showProfile, threatGrid, toDcs, toLatLng } from '../rp.js';
import { setKnowsLines } from '../rp_lines.js';
import { countRoutes, groundTile, groupToShow, routeOf, threatsOn } from './profile_data.js';

const TILES_KEPT = 48;

const toSpot = point => {
  const { lat, lng } = toLatLng(point);
  return { lat, lon: lng };
};

/** @param {import('../app.js').App} app */
export function followProfile(app) {
  const grids = createGrids(() => follow());
  let planned = false, tiles = null;

  const draw = () => {
    planned = false;
    if (!display().profile) return;
    const terrain = hasGround(app.terrain) ? app.terrain : null, state = app.store?.state;
    const group = state && groupToShow(state, app.session.selection.get());
    if (tiles?.terrain !== terrain) tiles = terrain && createTiles(terrain);
    const route = group && routeOf(group, terrain, toSpot);
    const threats = group && !route.rolls && display().threats ? threatsOn(state, group) : [];
    showProfile({ ...route, threats: grids.of(threats), groundTile: tiles && tiles.read });
  };
  const follow = () => {
    if (!planned) queueMicrotask(draw);
    planned = true;
  };

  app.onChange(what => {
    if (what === 'mission' && app.store) {
      const { store } = app;
      store.subscribe(() => app.store === store && follow());
    }
    if (what !== 'view') follow();
  });
  setRouteCount(() => (app.store ? countRoutes(app.store.state) : 0));
  setKnowsLines(() => linesOf(app.terrain) !== null);
  onDisplay(follow);
  onLanguage(follow);
  follow();
}

/** Our terrain as tiles, the last ones kept. */
function createTiles(terrain) {
  const kept = new Map(), altitudeAt = ({ lat, lon }) => terrain.altitudeM(toDcs({ lat, lng: lon }));
  return { terrain, read(tile) {
    const key = `${tile.z}/${tile.x}/${tile.y}`;
    if (!kept.has(key)) kept.set(key, groundTile(tile, altitudeAt));
    if (kept.size > TILES_KEPT) kept.delete(kept.keys().next().value);
    return kept.get(key);
  } };
}

/** From where each threat sees an aircraft: worked out one after the other, and kept as long as the threat is there. */
function createGrids(onReady) {
  const grids = new Map();
  let wanted = [], busy = false;
  const work = async () => {
    const threat = wanted.find(({ key }) => !grids.has(key));
    if (busy || !threat) return;
    busy = true;
    // without the relief of DCS nor our terrain there is none: it is not asked for again
    grids.set(threat.key, await threatGrid(threat).catch(() => null));
    busy = false;
    onReady();
  };
  return {
    /** Those that are ready; the others are on their way. */
    of(threats) {
      wanted = threats;
      for (const key of grids.keys()) if (!threats.some(threat => threat.key === key)) grids.delete(key);
      work();
      return threats.filter(({ key }) => grids.get(key)).map(threat => ({ ...threat, grid: grids.get(threat.key) }));
    },
  };
}
