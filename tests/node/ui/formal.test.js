import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** The page, the briefing and the triggers say « vous », like the other pages of the family. */
const FILES = ['src/i18n/fr.json', 'src/export/briefing_fr.json', 'data/tables/trigger_recipes.json'];
const FAMILIAR = /(?<![\p{L}-])(tu|toi|te|ton|ta|tes|tienn?e?s?)(?!\p{L})|(?<!\p{L})t[’'](?!-)\p{L}/iu;
/** Orders that only « tu » is given; the first is also what several groups are. */
const ONLY_ORDERS = ['choisis', 'relis', 'prévois', 'remets', 'rends', 'saisis', 'prends', 'mets', 'reviens', 'descends', 'viens'];
/** They are also what a thing does (« il garde ») or its name: orders at the head of a sentence, or with their pronoun. */
const ORDERS = [...ONLY_ORDERS, ...`touche glisse pose ajoute enregistre sauvegarde copie ouvre ferme tape essaie réessaie vérifie regarde
  cherche désigne allonge change retire donne rapproche éloigne annule dis coche décoche déverrouille tourne exporte fais commence demande
  confie enlève lâche signale attaque supprime sélectionne crée corrige recharge déplace clique appuie augmente réduis baisse lance
  zoome`.split(/\s+/)];
/** What follows an order, and seldom a name. */
const NEXT = ' (?:le|la|les|un|une|ce|cette|ces|d’abord|encore|aussi|plutôt|près)\\b| l’';
const HEADS = new RegExp(`(?:^|[.;:?!…][\\s]+)(${ORDERS.join('|')})(?=${NEXT})`, 'iu');
const WITH_PRONOUN = new RegExp(`(?<!\\p{L})(${[...ORDERS, 'tire', 'garde', 'trace', 'passe'].join('|')})-(le|la|les|lui|en|y)(?!\\p{L})`,
  'iu');
const ALONE = new RegExp(`(?<!\\p{L})(${ONLY_ORDERS.slice(1, 5).join('|')})(?!\\p{L})`, 'iu');
/** « Change de côté », « Garde ses charges »: what the AI does, among its options. */
const THINGS = /^(conduct|why)\./;

const isFamiliar = text => FAMILIAR.test(text) || HEADS.test(text) || WITH_PRONOUN.test(text) || ALONE.test(text);

function* textsOf(value, key = '') {
  if (typeof value === 'string') yield [key, value];
  if (value && typeof value === 'object') {
    for (const [name, one] of Object.entries(value)) yield* textsOf(one, key ? `${key}.${name}` : name);
  }
}

test('what is familiar is found, and what only looks like it is not', () => {
  for (const text of ['Touche la carte.', 'Rien ici : touche un symbole.', 'Un lieu où tu veux.', 'Garde-le.', 'C’est à toi.', 'Relis-la.',
    'Prévois des réservoirs.', 'Posé par toi.', 'Il t’attend.', 'Ta ligne', 'La tienne.']) assert.ok(isFamiliar(text), text);
  for (const text of ['Touchez la carte.', 'Il garde son heure.', 'Le tirage pose la défense, et trace la route.', 'Y a-t-il', 'Table',
    'Trois groupes choisis', 'Portée : 12 km']) assert.ok(!isFamiliar(text), text);
});

test('nothing that the page writes says « tu »', () => {
  for (const file of FILES) {
    const all = [...textsOf(JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8')))];
    const french = file.includes('recipes') ? all.filter(([key]) => /\.fr(\.|$)/.test(key)) : all;
    assert.ok(french.length > 20, file);
    const wrong = french.filter(([key, text]) => key !== 'note' && !THINGS.test(key) && isFamiliar(text));
    assert.deepEqual(wrong, [], file);
  }
});
