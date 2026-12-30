/**
 * The tables of data/tables/: countries, units, statics, theatres, weather, and those of the generator. In the page the build has put them
 * in
 * `globalThis.MG_DATA`; in Node they are read from the repository, so a program that uses them runs from its root.
 */

const FOLDER = 'data/tables/';
let loaded = null;

/**
 * @returns {Readonly<Record<string, object>>} one table per file, by its name in camel case: `countries`, `vehicles`, `serviceYears`…
 */
export function loadTables() {
  loaded ??= Object.freeze(
    Object.fromEntries(
      Object.entries(globalThis.MG_DATA ?? readFolder())
        .filter(([path]) => path.startsWith(FOLDER))
        .map(([path, table]) => [camelCase(path.slice(FOLDER.length, -'.json'.length)), table]),
    ),
  );
  return loaded;
}

function camelCase(name) {
  return name.replace(/_(\w)/g, (_, letter) => letter.toUpperCase());
}

function readFolder() {
  const fs = globalThis.process.getBuiltinModule('node:fs');
  if (!fs.existsSync(FOLDER)) throw new Error(`${FOLDER} is not here: run from the root of the repository`);
  return Object.fromEntries(
    fs
      .readdirSync(FOLDER)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => [FOLDER + name, JSON.parse(fs.readFileSync(FOLDER + name, 'utf8'))]),
  );
}

/** What the tables know of a type of a category, or null. */
export function typeInfo(tables, category, type) {
  const { vehicles, ships, statics, aircraft } = tables,
    table = { vehicle: vehicles, ship: ships, static: statics, plane: aircraft, helicopter: aircraft }[category];
  const info = table && Object.hasOwn(table.types, type) ? table.types[type] : null;
  if (!info || (category !== 'plane' && category !== 'helicopter')) return info;
  return info.helicopter === (category === 'helicopter') ? info : null;
}

/** The modules of DCS that hold some of the ground types: without them, DCS puts another unit there and says nothing. */
export const MODULES = ['wwii', 'supercarrier'];

/** The ground types that every DCS has, and those of these modules: `{ [type]: info }`. */
export function vehicleTypes(tables, modules = []) {
  return Object.fromEntries(Object.entries(tables.vehicles.types).filter(([, { module }]) => !module || modules.includes(module)));
}

/** The entry of a country by its DCS name, or null. */
export function countryInfo(tables, name) {
  return Object.hasOwn(tables.countries.countries, name) ? tables.countries.countries[name] : null;
}

/** Can this country have this type? True as well for a type that the tables do not know: they cannot tell. */
export function countryHas(tables, country, category, type) {
  if (category === 'ship') return shipOf(tables.ships, country, type);
  const owned = countryInfo(tables, country),
    [names, ids] = category === 'vehicle' ? [tables.countries.vehicles, owned?.vehicles] : [tables.countries.aircraft, owned?.aircraft];
  const place = names.indexOf(type);
  return !ids || place < 0 || category === 'static' || ids.includes(place);
}

/** The countries of `ships.json` name their ships by their place in its list. One that is not there, a task force, has them all. */
function shipOf({ types, countries }, country, type) {
  const place = Object.keys(types).indexOf(type);
  return place < 0 || !Object.hasOwn(countries, country) || countries[country].includes(place);
}
