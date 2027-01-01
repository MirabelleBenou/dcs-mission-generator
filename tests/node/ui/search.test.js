import { everyEnsemble } from '../../../src/engine/ensembles.js';
import { everyTemplate } from '../../../src/engine/templates.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { loadTables } from '../../../src/core/tables.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { t, useLanguage } from '../../../src/ui/i18n.js';
import { groupText, nothingFound, optionText, pageSearch, wordsOfGroups } from '../../../src/ui/lists.js';
import { localName, typeName } from '../../../src/ui/names.js';
import { FAMILIES } from '../../../src/ui/panels/equipment/jobs.js';
import { familyOf } from '../../../src/ui/panels/equipment/pylons.js';
import { filtered, templatesOf, wordsOfTemplates } from '../../../src/ui/panels/templates/filters.js';
import { examplesIn, found, isNear, rank, soundOf } from '../../../src/ui/search.js';
import { EMPTY, WORDS } from '../../../src/ui/search_words.js';

const tables = loadTables(), { vehicles, statics, aircraft, pylons } = tables;
const texts = Object.fromEntries(['fr', 'en'].map(code => [code, JSON.parse(readFileSync(new URL(`../../../src/i18n/${code}.json`,
  import.meta.url), 'utf8'))]));
const folder = new URL('../../../data/terrain/', import.meta.url), index = JSON.parse(readFileSync(new URL('index.json', folder), 'utf8'));
/** The names of the places of a map. */
async function placesOf(theatre) {
  const { towns, airfields } = await openTerrain(new Uint8Array(readFileSync(new URL(index[theatre].file, folder))));
  return [...towns, ...airfields].map(({ name }) => name);
}
const syria = await placesOf('Syria'), germany = await placesOf('GermanyCW');

/** What the lists of the page hold, in a language: `{ list: [{ key, text }] }`. `key`: the type of DCS, or the name of the thing. */
function listsIn(language) {
  useLanguage(language, texts[language]);
  const typed = (category, { types }, groupOf) => Object.entries(types).map(([key, info]) => (
    { key, text: optionText({ value: key, label: typeName(tables, category, key), group: groupOf(info) }) }));
  const named = names => names.map(name => ({ key: name, text: optionText({ value: name, label: name, group: null }) }));
  return {
    units: typed('vehicle', vehicles, ({ family }) => t(`family.${family}`)),
    buildings: typed('static', statics, ({ role }) => t(`building.${role}`)),
    aircraft: Object.entries(aircraft.types).map(([key, { name, helicopter }]) => ({ key, text: optionText({ value: key,
      label: localName(name) ?? key, group: t(helicopter ? 'order.helicopters' : 'order.planes') }) })),
    templates: ['east', 'nato'].flatMap(side => templatesOf(side, tables, [])).map(({ id, name, role }) => (
      { key: id, text: optionText({ value: id, label: localName(name), group: t(`role.${role}`) }) })),
    weapons: pylons.weapons.map(([clsid, name]) => ({ key: name, family: familyOf(clsid), text: optionText({ value: clsid, label: name,
      group: t(`load.family.${familyOf(clsid)}`) }) })),
    tasks: Object.values(FAMILIES).flat().map(job => ({ key: job, text: t(`job.${job}.ask`) })),
    places: named(syria),
    germany: named(germany),
  };
}

const lists = { fr: listsIn('fr'), en: listsIn('en') };
const keysOf = (query, list, language) => found(query, lists[language][list], ({ text }) => text, language).map(({ key }) => key);
const vehicle = (...families) => key => families.includes(vehicles.types[key].family);
const template = (...roles) => id => roles.includes([...everyTemplate(tables), ...everyEnsemble(tables)].find(one => one.id === id).role);
const like = pattern => key => pattern.test(key);

// ---- each family of words finds all that it should; what comes with it that should not is counted

const SAMS = ['samLong', 'samMedium', 'samShort'];
/** `[language, what is typed, the list, what should come, how many others come with it]` */
const FAMILY_CASES = [
  // the column, the tanks, the guns, the missiles
  ['fr', 'convoi', 'templates', like(/convoy|escort/), 0],
  ['en', 'convoy', 'templates', like(/convoy|escort/), 0],
  ['fr', 'blindés', 'units', vehicle('tank', 'carrier'), 0],
  ['en', 'armor', 'units', vehicle('tank', 'carrier'), 0],
  ['fr', 'char', 'units', vehicle('tank'), 0],
  ['fr', 'tank', 'units', vehicle('tank'), 6],                 // the types that DCS calls « tank », for fuel
  ['fr', 'DCA', 'units', vehicle('aaa'), 0],
  ['fr', 'canon', 'units', vehicle('aaa'), 0],
  ['fr', 'DCA', 'templates', id => template('guns')(id) || /air-defence/.test(id), 0],
  ['en', 'AAA', 'units', vehicle('aaa'), 0],
  ['fr', 'missile', 'units', vehicle('sam'), 0],
  ['fr', 'sol-air', 'units', vehicle('sam'), 0],
  ['fr', 'sol air', 'templates', template(...SAMS), 0],
  ['fr', 'missile', 'weapons', (name, { family }) => ['airToAir', 'missiles'].includes(family) || /missile|530/i.test(name), 0],
  ['en', 'surface-to-air missile', 'templates', template(...SAMS), 0],
  // the other vehicles
  ['fr', 'obusier', 'units', like(/^(M-109|SAU |SpGH_Dana|T155_Firtina|PLZ05|L118_Unit|LeFH|M2A1-105)/), 0],
  ['fr', 'soldat', 'units', key => vehicle('infantry')(key) || /Igla manpad$|Soldier stinger/.test(key), 0],
  ['fr', 'MANPADS', 'units', like(/Igla|[Ss]tinger|manpad/), 0],
  ['fr', 'PC', 'units', key => vehicle('command')(key) || /\bcp$|CC 9S/.test(key), 0],
  ['fr', 'jeep', 'units', like(/HMMWV|Hummer|Land_Rover|UAZ|Willys|Kubelwagen/), 0],
  ['en', 'howitzer', 'templates', template('artillery'), 0],
  // the Russian names, in any spelling
  ['fr', 'Chilka', 'units', like(/Shilka/), 0],
  ['fr', 'Chtourm', 'weapons', like(/Shturm/), 0],
  ['fr', 'Chtourm', 'units', () => false, 1],                  // a gun of 1943, a letter away: nothing better is there
  ['fr', 'Toungouska', 'units', like(/Tunguska/), 0],
  ['fr', 'Smertch', 'units', like(/Smerch/), 0],
  ['fr', 'Ouragan', 'units', like(/Uragan/), 0],
  ['fr', 'Akatsia', 'units', like(/Akatsia/), 0],
  ['en', 'Akatsiya', 'units', like(/Akatsia/), 0],
  ['en', 'Shilka', 'units', like(/Shilka/), 0],
  // the names of the West and those of the East
  ['fr', 'SA-8', 'units', like(/^Osa/), 0],
  ['fr', 'Osa', 'units', like(/^Osa/), 0],
  ['fr', 'Gecko', 'templates', like(/sa8/), 0],
  ['fr', 'Kub', 'units', like(/^Kub /), 0],
  ['fr', 'SA-6', 'units', like(/^Kub /), 0],
  ['en', 'Dvina', 'units', like(/S_75M|SNR_75/), 2],           // the lorry of its missiles, and its trailer
  ['en', 'SA-10', 'units', like(/^S-300/), 0],
  ['en', 'Tor', 'units', like(/^Tor |^CHAP_TorM2$/), 0],         // CHAP_TorM2 is found by the name of DCS
  ['fr', 'Hind', 'aircraft', like(/^Mi-24/), 0],
  ['fr', 'Fishbed', 'aircraft', like(/^MiG-21/), 0],
  ['en', 'Phantom', 'aircraft', like(/^F-4E/), 0],
  ['en', 'Flanker', 'aircraft', like(/^(Su-(27|30|33)|J-11)/), 0],
  // what is hung under an aircraft
  ['fr', 'bidon', 'weapons', like(/\btank|PTB/i), 0],
  ['fr', 'antichar', 'weapons', like(/ATGM/), 0],
  ['fr', 'antiradar', 'weapons', like(/\bARM\b|HARM|Sidearm/), 0],
  ['fr', 'fumigène', 'weapons', like(/smoke\b/i), 0],
  ['fr', 'leurre', 'weapons', like(/chaff/i), 0],
  ['fr', 'brouilleur', 'weapons', like(/\bECM\b|jam/i), 0],
  ['fr', 'guidée laser', 'weapons', like(/laser.guided|LGB\b/i), 0],
  ['en', 'dummy', 'weapons', like(/practice|inert\b|captive/i), 0],
  // what a flight does
  ['fr', 'protéger', 'tasks', like(/^escort$/), 0],
  ['fr', 'atterrir', 'tasks', like(/^land$/), 0],
  ['fr', 'antiradar', 'tasks', like(/^sead$/), 0],
  ['fr', 'patrouille', 'tasks', like(/^(cap|sweep|orbit)$/), 0],
  ['en', 'airlift', 'tasks', like(/^(pickUp|dropOff|waitForTransport)$/), 0],
  // the buildings and the places
  ['fr', 'entrepôt', 'buildings', key => ['depot'].includes(statics.types[key].role) || /Depot/.test(key), 0],
  ['fr', 'essence', 'buildings', key => statics.types[key].role === 'fuel', 0],
  ['fr', 'héliport', 'buildings', like(/FARP$|SINGLE/), 4],    // the tent, the fuel, the ammunition and the post of a FARP
  ['fr', 'Lattaquié', 'places', like(/^Latakia/), 0],
  ['fr', 'Hmeimim', 'places', like(/^(Bassel|Jablah)/), 0],
  ['en', 'Antioch', 'places', like(/^Antakya/), 0],
  ['fr', 'Francfort', 'germany', like(/Frankfurt/), 0],
  ['fr', 'Hanovre', 'germany', like(/^Hannover/), 0],
  ['fr', 'Brême', 'germany', like(/^Bremen\b|Bremen$/), 0],
  ['fr', 'Hambourg', 'germany', like(/^Hamburg/), 0],
  ['fr', 'Cologne', 'germany', like(/^Cologne/), 0],
  ['fr', 'Köln', 'germany', like(/^Cologne/), 0],
  ['fr', 'Lübeck', 'germany', like(/Lubeck/), 0],
  ['fr', 'cathédrale de Cologne', 'germany', like(/^Cologne Cathedral/), 0],
  ['fr', 'porte de Brandebourg', 'germany', like(/^Brandenburg Gate/), 0],
  ['fr', 'Strasbourg', 'germany', like(/[Ss]trasbourg/), 0],
  ['en', 'Hanover', 'germany', like(/^Hannover/), 0],
  // accents, hyphens, plurals, and a wrong letter
  ['fr', 'depot', 'templates', id => template('depot')(id) || /base-supply$/.test(id), 0],
  ['fr', 'mi24', 'aircraft', like(/^Mi-24/), 0],
  ['fr', 'sa 8', 'templates', like(/sa8/), 0],
  ['fr', 'F18', 'aircraft', like(/A-18/), 0],
  ['fr', 'artilerie', 'units', vehicle('artillery'), 0],
  ['fr', 'helicopetre', 'aircraft', key => aircraft.types[key].helicopter, 0],
  ['fr', 'convio', 'templates', like(/convoy|escort/), 0],
  ['en', 'artilery', 'templates', template('artillery'), 0],
];

let foundInAll = 0, othersInAll = 0;
for (const [language, query, list, isExpected, others] of FAMILY_CASES) {
  test(`${language}, ${list}: « ${query} »`, () => {
    const all = lists[language][list], come = found(query, all, ({ text }) => text, language);
    assert.deepEqual(all.filter(one => isExpected(one.key, one) && !come.includes(one)).map(({ key }) => key), [], 'not found');
    const strange = come.filter(one => !isExpected(one.key, one)).map(({ key }) => key);
    foundInAll += come.length;
    othersInAll += strange.length;
    assert.ok(strange.length <= others, `${strange.length} that should not come: ${strange.slice(0, 12).join(' | ')}`);
  });
}
after(() => console.log(`# searches: ${FAMILY_CASES.length}, ${foundInAll} things found, ${othersInAll} that should not be`));

// ---- the words themselves

for (const language of ['fr', 'en']) {
  test(`${language}: each word that is written finds something, and each thing it should find is in a list`, () => {
    const all = Object.values(lists[language]).flat(), isThere = query => found(query, all, ({ text }) => text, language).length > 0;
    for (const { typed, found: names } of [...WORDS.both, ...WORDS[language]]) {
      assert.deepEqual([...typed, ...names].filter(name => !isThere(name)), []);
    }
  });

  test(`${language}: a word that is nothing here finds nothing anywhere`, () => {
    for (const query of ['banane', 'xylophone', 'zzz', 'qwerty', 'bonsoir', 'SA-99', 'T-1000', 'saxophone']) {
      for (const list of Object.keys(lists[language])) assert.deepEqual(keysOf(query, list, language), [], `${query} in ${list}`);
    }
  });
}

test('no word is in two lines of a language, and none is one of those that are left out', () => {
  for (const language of ['fr', 'en']) {
    const typed = [...WORDS.both, ...WORDS[language]].flatMap(line => line.typed);
    assert.deepEqual(typed.filter((word, i) => typed.indexOf(word) !== i || EMPTY[language].includes(word)), []);
  }
});

// ---- the rule

const search = (query, all) => found(query, all, text => text, 'fr');

test('every word must be found; those that name nothing do not count, unless alone', () => {
  const all = ['Dépôt de carburant', 'Dépôt de munitions', 'Desert'];
  assert.deepEqual(search('dépôt de carburant', all), [all[0]]);
  assert.deepEqual(search('carburant dépôt', all), [all[0]]);
  assert.deepEqual(search('dépôt leopard', all), []);
  assert.deepEqual(search('de', all), all);
  assert.deepEqual(search('  ', all), all);
});

test('a number is whole, unless nothing has it: SA-1 is not SA-11 when there is one', () => {
  assert.deepEqual(search('sa-1', ['SA-1', 'SA-10', 'SA-11']), ['SA-1']);
  assert.deepEqual(search('sa-1', ['SA-8', 'SA-10', 'SA-11']), ['SA-10', 'SA-11']);
  assert.deepEqual(search('t-5', ['T-55', 'T-72']), ['T-55']);
});

test('what is weaker is only there when nothing better is: the middle of a word, then one wrong letter', () => {
  assert.deepEqual(search('char', ['Char T-55', 'Surcharge']), ['Char T-55']);
  assert.deepEqual(search('charge', ['Char T-55', 'Surcharge']), ['Surcharge']);
  assert.deepEqual(search('leopart', ['Leopard', 'Leopart']), ['Leopart']);
  assert.deepEqual(search('leopart', ['Leopard', 'Marder']), ['Leopard']);
});

test('a letter may be wrong, missing, too many, or have changed places, in a word of six letters or more', () => {
  for (const typed of ['leopart', 'leoprd', 'leopaard', 'leopadr']) {
    assert.deepEqual(search(typed, ['Leopard 1A3', 'Merkava']), ['Leopard 1A3'], typed);
  }
  assert.deepEqual(search('leapart', ['Leopard 1A3']), []);
  assert.deepEqual(search('tigar', ['Tiger I']), []);
  assert.equal(isNear('abcdef', 'ghijkl'), false);
});

test('a Russian name sounds the same to a French and to an English ear', () => {
  for (const [a, b] of [['chtourm', 'shturm'], ['smertch', 'smerch'], ['koub', 'kub'], ['akatsia', 'akatsiya'], ['pechora', 'petchora']]) {
    assert.equal(soundOf(a), soundOf(b));
  }
  assert.notEqual(soundOf('shilka'), soundOf('silka'));
});

test('a name answers before it is typed to its end, and what is typed in full comes first', () => {
  assert.deepEqual(search('conv', ['Colonne logistique', 'Dépôt']), ['Colonne logistique']);
  const [prefix, whole, none] = rank('tor', ['Tornado', 'Tor (SA-15)', 'Buk'], 'fr');
  assert.ok(whole < prefix && none === Infinity);
});

// ---- the groups of the mission, and when nothing answers

const group = (name, category, ...types) => ({ name, category, units: types.map(type => ({ type })) });

test('a group is found by its name, by its vehicles and by what they are', () => {
  useLanguage('fr', texts.fr);
  const all = [group('KOBRA', 'vehicle', 'T-55', 'T-55'), group('Convoi nord', 'vehicle', 'Ural-375'),
    group('Vol 1', 'helicopter', 'Mi-24P')];
  const names = query => found(query, all, groupText, 'fr').map(({ name }) => name);
  for (const [query, name] of [['kobra', 'KOBRA'], ['chars', 'KOBRA'], ['colonne', 'Convoi nord'], ['camion', 'Convoi nord'],
    ['Hind', 'Vol 1'], ['hélico', 'Vol 1']]) assert.deepEqual(names(query), [name], query);
});

test('when nothing answers, three examples are given, and each of them finds something there', () => {
  for (const language of ['fr', 'en']) {
    useLanguage(language, texts[language]);
    for (const [list, all] of Object.entries(lists[language])) {
      const examples = examplesIn([all.map(({ text }) => text.split(' ; ')[0])]);
      assert.equal(examples.length, 3);
      for (const example of examples) assert.ok(keysOf(example, list, language).length, `${list}: ${example}`);
    }
    const any = { period: 'coldWar', year: 1985, role: '', text: '' }, east = templatesOf('east', tables, []);
    for (const text of examplesIn(wordsOfTemplates(east, tables))) assert.ok(filtered(east, { ...any, text }, tables).length, text);
    const groups = [group('KOBRA', 'vehicle', 'T-55')];
    for (const example of ['KOBRA', 'T-55', t('family.tank')]) assert.ok(nothingFound(wordsOfGroups(groups)).includes(example));
    // a whole kind of a list can be searched: its title is one of the examples
    const said = pageSearch.noOption(['2 x 9M120 Ataka (AT-9)', 'B-8V20A - 20 x S-8KOM', 'S-24B'].map((label, i) => (
      { label, group: i ? 'Rockets' : 'Missiles' })));
    for (const example of ['9M120 Ataka', 'Rockets']) assert.ok(said.includes(example), said);
    assert.equal(nothingFound([[]]), t('search.nothingAtAll'));
  }
});
