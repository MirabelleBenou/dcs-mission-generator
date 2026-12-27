import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { familiar } from '../../../src/ui/familiar.js';

test('an order becomes familiar, whatever its verb; the rest of the sentence stays', () => {
  const said = {
    'Touchez la carte pour poser le point.': 'Touche la carte pour poser le point.',
    '— touchez le premier pour fermer': '— touche le premier pour fermer',
    'sélectionnez la valeur et copiez-la à la main.': 'sélectionne la valeur et copie-la à la main.',
    'Aucun groupe — créez-en un ci-dessous.': 'Aucun groupe — crées-en un ci-dessous.',
    'Vérifiez la connexion, puis réessayez.': 'Vérifie la connexion, puis réessaie.',
    'Choisissez « Réf. », saisissez une heure.': 'Choisis « Réf. », saisis une heure.',
    'En mode Dessin, vous créez et modifiez vos propres calques.': 'En mode Dessin, tu crées et modifies tes propres calques.',
    'Il y a assez de places chez les autres.': 'Il y a assez de places chez les autres.',
  };
  for (const [formal, ours] of Object.entries(said)) assert.equal(familiar(formal), ours);
});

test('our own texts never say « vous »', () => {
  const texts = JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8'));
  for (const [key, text] of Object.entries(texts)) {
    assert.equal(familiar(text), text, key);
    assert.doesNotMatch(text, /(?<!\p{L})(vous|votre)(?!\p{L})/iu, key);
  }
});
