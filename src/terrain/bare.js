/**
 * A map of DCS whose ground we do not have. It answers like a Terrain (terrain.js), and says null where nobody knows: its airfields, their
 * runways by name and their stands are those of data/tables/bare_maps.json, and its only ground is the open sea, 2 km and more from the
 * coast. Whoever needs the ground itself asks `hasGround` of src/core/ground.js first.
 */
import { SQUARES, readSquares } from './squares.js';

const CREDITS = 'Drawn from DCS World, Eagle Dynamics SA. Non-commercial use.';
const AIRFIELDS = 'Airfields, runways and parking stands: pydcs 1.0.0 (LGPL-3.0-or-later)';
const RETRIBUTION = 'Airfields, runways and parking stands: dcs-retribution/pydcs, commit 4d09061 (LGPL-3.0)';
/** The maps that are not from pydcs itself. */
const OTHERS = new Set(['Iraq', 'MarianaIslandsWWII']);
const COAST = 'Open sea: 1:10m coastline of Natural Earth (public domain)';
const DM = 10;
/** Nobody knows where the roads and the houses are: none is near, and there is no way. */
const NO_ROADS = Object.freeze({ coverage: () => null, nearest: () => null, near: () => [], path: () => null });
const NO_BUILDINGS = Object.freeze({ near: () => [] });

/**
 * @param {string} theatre  as the .miz names it
 * @param {{ bareMaps: object, theatres: object }} tables
 * @returns {BareTerrain | null}  null for a map that has a terrain file, or that we know nothing of
 */
export function bareTerrain(theatre, { bareMaps: { maps, kinds }, theatres: { theatres } }) {
  return Object.hasOwn(maps, theatre) ? new BareTerrain(theatre, maps[theatre], kinds, theatres[theatre].airports) : null;
}

class BareTerrain {
  isBare = true;
  edition = null;
  credits = CREDITS;
  bounds = null;
  towns = Object.freeze([]);
  bridges = Object.freeze([]);
  railways = Object.freeze([]);
  powerLines = null;
  roads = NO_ROADS;
  buildings = NO_BUILDINGS;
  #sea;

  constructor(theatre, { sea, airports }, kinds, names) {
    this.theatre = theatre;
    this.sources = Object.freeze([OTHERS.has(theatre) ? RETRIBUTION : AIRFIELDS, sea && COAST].filter(Boolean));
    this.airfields = Object.freeze(Object.entries(airports).map(([id, [x, y, runways, stands]]) =>
      Object.freeze({
        id: Number(id),
        name: names[id],
        x,
        y,
        runways: Object.freeze(runways.map((name) => Object.freeze({ name, ends: Object.freeze(name.split('-')) }))),
        stands: Object.freeze(standsOf(stands, { x, y }, kinds)),
      }),
    ));
    this.#sea = sea && readSquares(sea);
  }

  /**
   * @param {{ x: number, y: number }} point
   * @returns {'water' | 'land' | 'unknown'}  'unknown': near the coast, or beyond what the coastline tells. A lake is 'land'
   */
  ground(point) {
    return this.#sea ? this.#sea.at(point) : SQUARES.l;
  }

  slopeDeg() {
    return null;
  }

  altitudeM() {
    return null;
  }

  horizonDeg() {
    return null;
  }

  freeShare() {
    return null;
  }
}

/** The stands of an airfield, as build_bare_maps.py packs them: « id,name,kind,dx,dy;… ». */
function standsOf(packed, airfield, kinds) {
  let id = -1,
    kind = null,
    [x, y] = [Math.round(airfield.x * DM), Math.round(airfield.y * DM)];
  return !packed ? [] : packed.split(';').map((stand) => {
    const [itsId, name, itsKind, dx, dy] = stand.split(',');
    id = itsId ? Number(itsId) : id + 1;
    kind = itsKind ? kinds[itsKind] : kind;
    x += Number(dx);
    y += Number(dy);
    const [plane, helicopter, sheltered, lengthM, widthM, heightM] = kind;
    return Object.freeze({
      id,
      name,
      x: x / DM,
      y: y / DM,
      plane: Boolean(plane),
      helicopter: Boolean(helicopter),
      sheltered: Boolean(sheltered),
      lengthM,
      widthM,
      heightM,
    });
  });
}
