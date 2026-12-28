/** What the page takes from `wing-config.json`: who flies what, the callsigns and the liveries. The pictures in it are left there. */

/**
 * @typedef {Object} Wing
 * @property {{ name: string, callsign: string, aircraft: string[] }[]} squadrons
 * @property {{ name: string, aircraft: string[] }[]} liveries    by the name of their folder
 * @property {Object<string, string>} usual   the livery that goes first, by type
 */

const text = value => (typeof value === 'string' ? value.trim() : '');
const list = value => (Array.isArray(value) ? value : []);
const texts = value => list(value).map(text).filter(Boolean);
const isSameText = (a, b) => a.toLowerCase() === b.toLowerCase();

/** @param {any} value @returns {Wing} */
export function readWing(value) {
  return {
    squadrons: list(value?.squadrons).map(one => ({ name: text(one?.name), callsign: text(one?.callsign), aircraft: texts(one?.aircraft) }))
      .filter(({ name, callsign }) => name || callsign),
    liveries: list(value?.liveries).map(one => ({ name: text(one?.name), aircraft: texts(one?.aircraft) })).filter(({ name }) => name),
    usual: Object.fromEntries(Object.entries(value?.defaultLiveries ?? {}).map(([type, name]) => [type, text(name)])
      .filter(([, name]) => name)),
  };
}

/** The callsigns of the squadrons that fly a type. @param {Wing | null} wing @param {string} type */
export const callsignsFor = (wing, type) => [...new Set((wing?.squadrons ?? [])
  .filter(({ callsign, aircraft }) => callsign && aircraft.includes(type)).map(({ callsign }) => callsign))];

/** The liveries of the wing for a type, by the name of their folder, the usual one first. @param {Wing | null} wing @param {string} type */
export function wingLiveries(wing, type) {
  if (!wing) return [];
  const usual = Object.hasOwn(wing.usual, type) ? [wing.usual[type]] : [];
  const all = [...usual, ...wing.liveries.filter(({ aircraft }) => aircraft.includes(type)).map(({ name }) => name)];
  return all.filter((name, i) => all.findIndex(other => isSameText(other, name)) === i);
}

/** « Exemple 2 »: the first number that no group has yet. @param {string} callsign @param {string[]} taken  the names of the groups */
export function freeName(callsign, taken) {
  const used = new Set(taken.map(name => name.toLowerCase()));
  for (let number = 1; ; number++) {
    const name = `${callsign} ${number}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** The aircraft that a pilot who ticked none flies: those of the squadron, found by its callsign. */
export const aircraftOf = (wing, callsign) => (callsign
  ? wing?.squadrons.find(one => isSameText(one.callsign, callsign))?.aircraft ?? [] : []);
