/** What must be true of the files of any mission: nothing hidden comes out, and every sentence is sound. */
import assert from 'node:assert/strict';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackages } from '../../../src/export/packages.js';
import { mgrsOf, toLatLon } from '../../../src/export/projection.js';
import { exportWork } from '../../../src/export/work.js';

/** What never happens in a sentence of either language, then what never happens in French. */
export const FAULTS = [
  /undefined|null|NaN|\[object|[{}]/,
  / {2}|\u00a0{2}|\u00a0 | \u00a0/,
  /[ \u00a0][.,)]|[.,]{2}|\(\s|: *\./,
];
export const FRENCH_FAULTS = [
  /(?<!\p{L})(de|à) les?(?!\p{L})/iu,
  /(?<!\p{L})(de|le|la) ([aeiouàâéèêëîïôû]|y[^aeiouy])/iu,
  /(?<!\p{L})d’([^aeiouyàâéèêëîïôûh]|y[aeiouy])/iu,
  /(?<!\p{L})(au|du) (l’|la |les )/iu,
  /[^\u00a0][:;?!%](?!\/)/,
  /\b[01] [\p{L} ’-]*(chars|blindés|armes|appareils|installations|véhicules|radars|navires|fantassins)\b/u,
];

/** Fails on a sentence that is badly made, or on two lines with the same key. */
export function assertSound({ lang, sections }, what) {
  const lines = sections.flatMap((s) => s.lines);
  assert.equal(new Set(lines.map((line) => line.key)).size, lines.length, `${what}: two lines with the same key`);
  for (const { text } of lines) {
    for (const fault of [...FAULTS, ...(lang === 'fr' ? FRENCH_FAULTS : [])]) assert.doesNotMatch(text, fault, what);
    assert.match(text, /^[\p{Lu}\p{N}].*\.$/u, what);
  }
}

/** The four outputs, without the warnings, which are for whoever makes the mission. */
export function outputsOf(state, options) {
  const all = { seed: 'a seed', ...options };
  return [exportWork, exportPackages, exportLayers, writeBriefing].map((write) => {
    const { warnings, ...output } = write(state, all);
    return output;
  });
}

/** Every number and every text of a value, those of the JSON texts inside it too. */
export function contentsOf(value, found = { numbers: [], texts: [] }) {
  if (typeof value === 'number') found.numbers.push(value);
  else if (typeof value === 'string') {
    // a weapon of DCS is « {R-60} »: only a brace before a quote, or before another one, opens a JSON text
    if (/^\{["}]/.test(value)) contentsOf(JSON.parse(value), found);
    else found.texts.push(value);
  } else if (value && typeof value === 'object') {
    for (const [key, inside] of Object.entries(value)) {
      found.texts.push(key);
      contentsOf(inside, found);
    }
  }
  return found;
}

/** Fails if a file says where one of these groups is, how it is called or which number it has. */
export function assertKeeps(state, output, hidden) {
  const { numbers, texts } = contentsOf(output),
    text = texts.join('\n').toLowerCase().replaceAll('\u00a0', ' '),
    // the lines about a flight have its number in their key, and a unit of the enemy may have the same one
    flights = new Set(groups(state).filter((g) => g.players).map((g) => g.id));
  for (const group of hidden) {
    for (const [name, id] of [[group.name, group.id], ...group.units.map((u) => [u.name, u.id])]) {
      assert.ok(!text.includes(name.toLowerCase()), `the name ${name}`);
      assert.ok(flights.has(id) || (!numbers.includes(id) && !text.includes(String(id))), `the id ${id}`);
    }
    for (const unit of [group, ...group.units]) {
      const { lat, lon } = toLatLon(state.theatre, unit),
        said = (value, within) => numbers.some((n) => Math.abs(n - value) < within);
      assert.ok(!said(unit.x, 0.5) || !said(unit.y, 0.5), `the metres of ${unit.name}`);
      assert.ok(!said(lat, 5e-6) || !said(lon, 5e-6), `the latitude of ${unit.name}`);
      for (const digits of [3, 4, 5])
        assert.ok(!text.includes(mgrsOf(state.theatre, unit, digits).toLowerCase()), `the MGRS of ${unit.name}`);
    }
  }
}
