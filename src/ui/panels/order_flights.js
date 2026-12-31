/** « Autres vols de l’IA »: those that serve no flight of players in particular, one attack more for instance, or that serve them all. */
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, section } from '../kit.js';
import { isOpen, keepOpen } from '../rp.js';
import { flightsThere, heldCards, settingOf } from './asked.js';
import { isOther, placesOf, withoutFlight } from './cards.js';
import { withAi } from './cast.js';
import { withFoes } from './cover.js';
import { aiText, flightTitle } from './order_card.js';
import { aiFields } from './order_players.js';
import { postFields, postsText } from './order_posts.js';

const MOST_FLIGHTS = 4;
const foldOf = n => `order.other.${n}`;

/** The two boxes alone when the user put the flights in the mission himself: the draw is made for these, and adds no other to them. */
export function othersPart(app, order, change) {
  const { flights, side } = order, { state } = app.store ?? {};
  const partOf = (texts, body) => section({ id: 'order.others', title: t('order.others'), open: false,
    summary: [...texts, ...postsText(order)].join(' · ') || t('order.flights.none'), body: [...body, ...postFields(app, order, change)] });
  if (state && flightsThere(state, side).length) return partOf([], []);
  const held = state ? heldCards(order, state) : [];
  const setting = settingOf(state, order), places = placesOf(flights, isOther), set = changes => change(withFoes(state, order, changes));
  const textOf = index => `${aiText(flights[index])}, ${t(`order.role.${flights[index].role}.short`)}`;
  const remove = (index, n) => {
    for (let i = n; i < places.length; i++) keepOpen(foldOf(i), i + 1 < places.length && isOpen(foldOf(i + 1), false));
    set({ flights: withoutFlight(flights, index) });
  };
  return partOf(places.map(textOf), [
    note(t('order.others.text')),
    places.length > 0 && el('div', { class: 'mg-flights' }, ...places.map((index, n) => section({ id: foldOf(n), open: false,
      title: flightTitle(flights, index), summary: aiText(flights[index]), body: () => [
        ...aiFields(app, flights, { index, setting, set, held }),
        button({ label: t('order.removeFlight'), icon: 'trash', quiet: true, name: `order.removeFlight.${index}`,
          onClick: () => remove(index, n) })] }))),
    places.length < MOST_FLIGHTS && button({ label: t('order.addOther'), icon: 'plus', name: 'order.addOther', onClick: () => {
      keepOpen(foldOf(places.length), true);
      set({ flights: withAi(flights, 'strike', { setting, tables: loadTables() }) });
    } }),
  ].filter(Boolean));
}
