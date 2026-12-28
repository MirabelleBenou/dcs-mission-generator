/** What one aircraft has, given to the others of its flight: all that can pass, and in words what cannot. */
import { typeInfo, loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { message } from '../../kit.js';
import { number } from '../../words.js';
import { act } from '../run.js';
import { fittingsIn, loadsOf, radiosIn } from './carried.js';

export const LEAST_FUEL = .05;               // an aircraft without fuel falls: the core refuses less
const LABEL = 'op.copyEquipment', MOST_SAID = 3;

const idsOf = units => units.map(({ id }) => id), isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What there is to copy, in pieces that can go one without the other: `pieces`, that some of the others have not yet, each with its name
 * in `said`; `write`: the operations for those that go.
 * @typedef {{ pieces: { said: string, what?: any }[], write: (pieces: { said: string, what?: any }[]) => Object[] }} Share
 */
/** @type {Record<string, (app: Object, group: Object, unit: Object, others: Object[]) => Share[]>} */
const COPIES = {
  load(app, group, { id, type }, others) {
    const { pylons, fuelKg, flare, chaff, gunPct } = loadsOf(app, group).find(({ unitId }) => unitId === id);
    const full = typeInfo(loadTables(), group.category, type)?.fuelKg, fuelShare = Math.min(1, Math.max(LEAST_FUEL, fuelKg / full));
    // what the user allowed for one is allowed for the others
    return full ? [{ pieces: [{ said: t('flight.load') }], write: () => [{ op: 'set_payload', input: { unitIds: idsOf(others), pylons,
      fuelShare, flare, chaff, gun: gunPct, evenIfTooHeavy: true } }] }] : [];
  },
  livery: (app, group, { livery }, others) => [{ pieces: [{ said: t('livery.title') }],
    write: () => others.map(({ id }) => ({ op: 'set_unit', input: { unitId: id, livery: livery ?? '' } })) }],
  radio(app, group, unit, others) {
    const players = others.filter(({ player }) => player), theirs = players.map(other => radiosIn(app, group, other));
    if (!unit.player || !players.length) return [];
    return radiosIn(app, group, unit).map(({ radio, name, first, channels }) => ({
      pieces: channels.filter((one, i) => !theirs.every(radios => isSame(radios.find(other => other.radio === radio)?.channels[i], one)))
        .map(what => ({ what, said: t('equipment.copy.channel', { radio: name ?? t('radio.number', { radio }),
          channel: what.channel - 1 + first, mhz: number(what.mhz) }) })),
      write: pieces => [{ op: 'set_radio', input: { unitIds: idsOf(players), radio, channels: pieces.map(({ what }) => what) } }],
    }));
  },
  fittings(app, group, unit, others) {
    const theirs = others.map(other => fittingsIn(app, group, other));
    return [{
      pieces: Object.entries(fittingsIn(app, group, unit)).filter(([id, value]) => !theirs.every(own => isSame(own[id], value)))
        .map(what => ({ what, said: t('equipment.copy.setting', { name: what[0] }) })),
      write: pieces => [{ op: 'set_aircraft_options', input: { unitIds: idsOf(others),
        options: Object.fromEntries(pieces.map(({ what }) => what)) } }],
    }];
  },
};

/**
 * What would be done, and what a mission of DCS can hold but our operations refuse: a channel out of the bands of its radio, a setting that
 * no table knows. One of these does not keep the rest from passing.
 * @param {(keyof typeof COPIES)[]} what
 * @returns {{ operations: Object[], left: string[] }}  `left`: in words
 */
export function whatPasses(app, group, unit, what) {
  const others = group.units.filter(({ id }) => id !== unit.id), operations = [], left = [];
  const can = tried => app.store.run('apply_batch', { label: LABEL, operations: tried, dryRun: true }).ok;
  for (const { pieces, write } of what.flatMap(name => COPIES[name](app, group, unit, others))) {
    const isWhole = pieces.length > 0 && can(write(pieces)), passing = isWhole ? pieces : pieces.filter(piece => can(write([piece])));
    if (passing.length) operations.push(...write(passing));
    left.push(...pieces.filter(piece => !passing.includes(piece)).map(({ said }) => said));
  }
  return { operations, left };
}

/** Copies, in one step of undo, and says what is left. */
export function copyToOthers(app, group, unit, what) {
  const { operations, left } = whatPasses(app, group, unit, what);
  if (operations.length && !act(app, 'apply_batch', { label: LABEL, operations }, LABEL)) return;
  const more = left.length - MOST_SAID, list = [...left.slice(0, MOST_SAID), more > 0 && t('cited.more', { n: more })].filter(Boolean)
    .join(', ');
  if (left.length) message(`⚠ ${t(operations.length ? 'equipment.copy.left' : 'equipment.copy.nothing', { list })}`);
  else if (!operations.length) message(t('equipment.copy.already'));
}
