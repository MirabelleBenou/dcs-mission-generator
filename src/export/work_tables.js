/** The tables of the Briefing Generator: the radio plan, the airfields and the targets, from the picture of the mission. */
import { loadTables } from '../core/tables.js';
import { idOf } from './dice.js';
import { supportLabel } from './support.js';

/** The Briefing Generator shows this many frequencies on the first page of its long form. */
const ON_OVERVIEW = 6;
const UHF_FROM_MHZ = 225;
const ARTICLE = /^(l’|l[ea]s? |the )/;

const capital = (text) => text && text[0].toUpperCase() + text.slice(1);
/** « Le site SA-8 »: as the first cell of a table says it, « Site SA-8 ». */
export const asTitle = (text) => capital(text.replace(ARTICLE, ''));

// ---------------------------------------------------------------- airfields

const named = (names) => [...new Set(names.filter(Boolean))];

/** The bases that the flights leave from or land on. */
const basesOf = ({ flights }) =>
  [...new Map(flights.flatMap((f) => [f.base, f.landsAt]).filter((base) => base?.name).map((base) => [base.id, base])).values()];
const factsOf = ({ theatre }, { id }) => loadTables().airfields.theatres[theatre]?.[id] ?? {};

/** With the pads. The runways are those that there are: which one is in use, DCS says it on the day. */
export function fieldsOf(picture) {
  const { flights } = picture,
    pads = named(flights.flatMap((f) => [f.pad, f.landsOnPad]));
  const bases = basesOf(picture).map((base) => {
    const { icao = '', runways = [], towerMhz } = factsOf(picture, base);
    return { icao, name: base.name, isFarp: false, rwy: runways.join(', '), atc: Boolean(towerMhz) };
  });
  return [...bases, ...pads.map((name) => ({ icao: '', name, isFarp: true, rwy: '', atc: false }))];
}

// ---------------------------------------------------------------- radio

/**
 * The frequencies that somebody has to know, those of the players first, and the channels of their aircraft: those that have one of these
 * frequencies, a name, or another frequency than the one that DCS puts there by itself. The others mean nothing to anybody.
 * @returns {{ plan: { items: object[], aircraftPlans: object[] }, names: string[] }}  `names`: those that somebody gave to channels
 */
export function radioPlanOf(picture, words, seed) {
  const posts = postsOf(picture),
    items = frequenciesOf(picture, words).map((item, i) => ({
      id: idOf(seed, `radio ${i}`),
      label: words.typeset(item.label),
      frequency: item.mhz.toFixed(3),
      modulation: item.modulation,
      showOnOverview: i < ON_OVERVIEW,
    }));
  const planned = ({ shown, mhz, modulation, name = '', isUsual }) => {
    const item = items.find((one) => one.frequency === mhz.toFixed(3) && one.modulation === modulation);
    if (item && !name) return [{ channel: shown, mode: 'item', itemId: item.id }];
    if (isUsual && !name) return [];
    return [{ channel: shown, mode: 'custom', itemId: '', label: name, frequency: mhz.toFixed(3), modulation }];
  };
  const used = (radios) => radios.map(({ name, channels }) => ({ name, channels: channels.flatMap(planned) }));
  const aircraftPlans = posts.map(({ aircraft, radios }) => ({
    aircraft,
    image: '',
    radios: used(radios).filter(({ channels }) => channels.length),
  }));
  const names = posts.flatMap(({ radios }) => radios.flatMap(({ channels }) => channels.map(({ name }) => name))).filter(Boolean);
  return { plan: { items, aircraftPlans }, names: [...new Set(names)] };
}

/** That of everybody, those of the players, those of the AI that the briefing tells, the towers in the band of the flights there. */
function frequenciesOf(picture, words) {
  const { flights, team, wing, support } = picture,
    withThem = (team?.members ?? []).filter(({ crew }) => crew === 'ai'),
    ofAi = new Map([...withThem, ...wing].map((flight) => [flight.id, flight])),
    tuned = (list, labelOf) => list.filter((f) => f.frequencyMhz)
      .map((f) => ({ label: labelOf(f.name), mhz: f.frequencyMhz, modulation: f.modulation }));
  const towers = basesOf(picture).flatMap((base) => {
    const { towerMhz } = factsOf(picture, base),
      users = flights.filter((f) => f.base?.id === base.id || f.landsAt?.id === base.id),
      [vhf, uhf] = towerMhz ?? [],
      mhz = users.every((f) => f.frequencyMhz >= UHF_FROM_MHZ) ? uhf ?? vhf : vhf ?? uhf;
    return mhz ? [{ label: words.say('work.tower', { ofBase: words.of(base.name), base: base.name }), mhz, modulation: 'AM' }] : [];
  });
  return [
    ...(team?.commonMhz ? [{ label: words.say('work.common'), mhz: team.commonMhz, modulation: 'AM' }] : []),
    ...tuned(flights, (name) => name),
    ...tuned([...ofAi.values()], (flight) => words.say('work.byAi', { flight })),
    ...support.filter(({ mhz }) => mhz !== null)
      .map((one) => ({ label: supportLabel(one, words), mhz: one.mhz, modulation: one.modulation })),
    ...towers,
  ];
}

/** The radios of each type of aircraft, once when all the flights have them the same; else each flight that differs has its own. */
function postsOf({ flights }) {
  const posts = [];
  for (const { name: flight, sets } of flights) {
    for (const { type, model, radios } of sets) {
      const same = posts.filter((post) => post.type === type);
      if (same.some((post) => JSON.stringify(post.radios) === JSON.stringify(radios))) continue;
      posts.push({ type, radios, aircraft: same.length ? `${model} (${flight})` : type });
    }
  }
  return posts;
}

// ---------------------------------------------------------------- targets

/** The objective, then what the flights of the side go for beside it, as far as they are told: each with those that go for it. */
export function targetsOf({ objective, intel, team, wing }, words, theObjective) {
  const precision = (own) => (own || intel === 'exact' ? '' : words.say('work.precision')),
    rows = [];
  if (objective) {
    const { place, radiusM, ours } = objective,
      within = words.say('work.within', { radius: words.distance(radiusM) });
    rows.push({ nature: theObjective, position: place.mgrs ?? '', remarks: [intel === 'none' && !ours ? within : precision(ours)] });
  }
  for (const { name, target } of [...(team?.members ?? []), ...wing]) {
    if (!target?.place.mgrs) continue;
    const nature = words.ofThing(target.thing, 'the', { system: target.system }),
      known = rows.find((row) => row.nature === nature && row.position === target.place.mgrs);
    if (!known) rows.push({ nature, position: target.place.mgrs, remarks: [name, precision(false)] });
    else if (known.remarks[0] !== name && known.nature !== theObjective) known.remarks.unshift(name);
  }
  return rows.map(({ nature, position, remarks }, i) => ({
    ...{ num: `T${i + 1}`, nature: asTitle(nature), position },
    remark: words.typeset(remarks.filter(Boolean).join(' · ')),
  }));
}
