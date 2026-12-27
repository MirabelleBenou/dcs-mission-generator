/** The Route Planner says « vous » in French; our page says « tu », everywhere. */
const PHRASES = [[/vous créez et modifiez vos/g, 'tu crées et modifies tes'], [/les vôtres/g, 'les tiens'],
  [/(?<!\p{L})vos(?!\p{L})/gu, 'tes']];
/** The orders that are not made by taking a letter away. */
const IRREGULAR = { choisissez: 'choisis', saisissez: 'saisis', réessayez: 'réessaie' };
const NOT_ORDERS = ['assez', 'chez', 'nez', 'rez', 'rendez'];

/** « Touchez la carte » : « Touche la carte ». @param {string} text */
export function familiar(text) {
  return PHRASES.reduce((said, [formal, ours]) => said.replace(formal, ours), text)
    .replace(/(?<!\p{L})(\p{L}+)ez(-en)?(?!\p{L})/gu, (order, stem, more = '') => {
      const word = `${stem}ez`, small = word.toLowerCase();
      if (NOT_ORDERS.includes(small)) return order;
      const said = IRREGULAR[small] ?? `${stem.toLowerCase()}e${more && 's'}`;
      return (word === small ? said : said[0].toUpperCase() + said.slice(1)) + more;
    });
}
