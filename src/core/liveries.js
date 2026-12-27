/** The liveries that DCS brings, by type. A player may have others: a name that is not here is said, never refused. */

/**
 * The liveries of a type: `[{ id, name, countries }]`, those of the country first when one is given. `id` is what the mission holds;
 * `countries`, the names of those that the DCS editor offers it to, empty for all. An empty list for a type that we know nothing of.
 */
export function liveriesOf(tables, type, country) {
  const { types, countries } = tables.liveries,
    own = Object.hasOwn(types, type) ? types[type] : [];
  const all = own.map((entry) => {
    const [id, name, codes] = [entry].flat();
    return { id, name: name || id, countries: codes ? codes.split(' ').map((code) => countries[code]) : [] };
  });
  if (!country) return all;
  const isHis = (livery) => livery.countries.includes(country);
  return [...all.filter(isHis), ...all.filter((livery) => !isHis(livery))];
}

/** What to say of a livery: DCS shows the plain colours of a type, without a word, in the place of one that is not there. */
export function liveryWarnings(tables, type, livery, ref) {
  if (!livery || !Object.hasOwn(tables.liveries.types, type)) return [];
  // the folders of the game are not told apart by their capitals
  if (liveriesOf(tables, type).some(({ id }) => id.toLowerCase() === livery.toLowerCase())) return [];
  return [{ code: 'LIVERY_UNKNOWN', params: { type, livery }, refs: [ref] }];
}

/**
 * The livery of an aircraft when nobody chose one, or undefined when we know none: without it, the DCS editor would write the first that it
 * offers, and a Mi-24P of the joint task force leaves in the colours of Azerbaijan.
 */
export function defaultLivery(tables, type, { country, side }) {
  const { types, countries, defaults } = tables.liveries,
    own = Object.hasOwn(defaults, type) ? defaults[type] : null;
  if (!own) return undefined;
  const code = Object.keys(countries).find((key) => countries[key] === country),
    [his, others] = side === 'red' ? ['RED', 'BLUE'] : ['BLUE', 'RED'];
  const place = own[code] ?? own['*'] ?? own[his] ?? own[others];
  return place === undefined ? undefined : [types[type][place]].flat()[0];
}
