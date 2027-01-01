/**
 * The lists of the Route Planner, where the page changes what they do: the rule of the search, and the buttons of categories. One of the
 * three files that use its names (rp.js says why).
 */

/* global I18N, SR_MIN, SR_ROWS, srItems, srNorm, srSearch, tbmShow, tbmOpen, tbmPlace, tbmFilter, tbmFirst, tbmOff,
   tbmSetActive, tbmClose */

import { categoryBar, firstCategory } from './categories.js';
import { el } from './dom.js';
import { language } from './i18n.js';

/**
 * Every list of the page that has a search, and the search of the map, answer by our rule; what answers best is the one that Enter takes.
 * @typedef {{ label: string, group: string|null, value: string }} Option
 * @param {{ rank: (query: string, texts: string[]) => number[], textOf: (option: Option) => string,
 *   noOption: (options: Option[]) => string }} by  `rank`: Infinity for what does not answer; `noOption`: what is said when none does
 */
export function searchBy({ rank, textOf, noOption }) {
  listCategories();
  const showAll = tbmShow;
  // a line of another category than the one that holds; « Choisir… » has none
  const isOut = (list, i) => Boolean(list.category && list.sel.options[i].dataset.category
    && list.sel.options[i].dataset.category !== list.category);
  const hideHeads = list => list.heads.forEach(({ li, from, to }) => li.classList.toggle('tbm-off', list.lis.slice(from, to + 1)
    .every(line => line.classList.contains('tbm-off'))));
  tbmShow = list => {
    const query = list.q?.value.trim();
    if (!query) {
      const result = showAll(list);
      if (list.category) {
        list.lis.forEach((line, i) => isOut(list, i) && line.classList.add('tbm-off'));
        hideHeads(list);
      }
      offerElsewhere(list, '', 0);
      return result;
    }
    const options = [...list.sel.options].map((option, i) => (
      { label: option.label, note: option.getAttribute('data-right'), value: option.value, group: list.grp[i] }));
    const isKept = i => list.lis[i].hasAttribute('data-keep');
    const all = rank(query, options.map(textOf)).map((one, i) => (
      isKept(i) || options[i].value === '' || (list.cat && options[i].group && options[i].group !== list.cat) ? Infinity : one));
    // nothing in the category that holds: what is typed is looked for in all of them
    const here = all.map((one, i) => (isOut(list, i) ? Infinity : one)), ranks = here.some(one => one < Infinity) ? here : all;
    list.lis.forEach((line, i) => line.classList.toggle('tbm-off', !isKept(i) && ranks[i] === Infinity));
    hideHeads(list);
    const best = Math.min(...ranks), n = ranks.filter(one => one < Infinity).length;
    // nothing is said to be missing when a way elsewhere answers
    const ways = offerElsewhere(list, query, n);
    if (!n) list.empty = ways ? '' : noOption(options.filter(({ value }) => value !== ''));
    return { q: query, n, first: n ? ranks.indexOf(best) : -1 };
  };
  srSearch = query => {
    if (query.trim().length < SR_MIN) return null;
    const places = srItems(), ranks = rank(query, places.map(({ name }) => name)), typed = srNorm(query).trim();
    const byName = new Intl.Collator(language()).compare, isAhead = ({ nn }) => Number(!nn.startsWith(typed));
    const all = places.map((place, i) => ({ ...place, rank: ranks[i] })).filter(place => place.rank < Infinity);
    if (!all.length) I18N[language()]['sr.none'] = noOption(places.map(({ name }) => ({ label: name, group: null, value: name })));
    return all.sort((a, b) => a.rank - b.rank || isAhead(a) - isAhead(b) || a.kind - b.kind || byName(a.name, b.name)).slice(0, SR_ROWS);
  };
}

/** What is typed is somewhere else than in this list: a button for each way there, above its lines. */
function offerElsewhere(list, query, found) {
  if (!list.sel.elsewhere || !list.panel) return 0;
  list.ways?.remove();
  const ways = query ? list.sel.elsewhere(query, found) : [];
  list.ways = ways.length ? el('div', { class: 'mg-elsewhere' }, ...ways.map(({ label, run }) => el('button', { type: 'button',
    class: 'tbm-cat', onpointerdown: event => event.preventDefault(), onmousedown: event => event.preventDefault(), onclick: () => {
      tbmClose(false);
      run();
    } }, label))) : null;
  if (list.ways) list.panel.insertBefore(list.ways, list.list);
  return ways.length;
}

/** The buttons of categories in an open list that has them (`categories` of `select`), under its search. */
function listCategories() {
  const open = tbmOpen, place = tbmPlace;
  tbmOpen = list => {
    list.category = '';
    open(list);
    if (list.panel && list.sel.categories) addCategories(list);
  };
  // with its buttons a list takes all the height that there is: its lines would be few under them
  tbmPlace = (list, keepDir) => {
    place(list, keepDir);
    if (!list.cats || !list.sel.categories) return;
    const { panel, btn, up } = list, { top, bottom } = btn.getBoundingClientRect();
    const height = window.visualViewport?.height ?? window.innerHeight;
    panel.style.maxHeight = `${Math.min(height - 16, 720)}px`;
    const wanted = up ? top - 4 - panel.offsetHeight : bottom + 4;
    panel.style.top = `${Math.max(8, Math.min(wanted, height - 8 - panel.offsetHeight))}px`;
  };
}

function addCategories(list) {
  const { key, list: all, start } = list.sel.categories, seen = new Map();
  for (const { value, dataset } of list.sel.options) if (dataset.category) seen.set(value, dataset.category);
  const counts = [...seen.values()];
  const categories = all.map(one => ({ ...one, count: counts.filter(id => id === one.id).length }));
  list.category = firstCategory(key, categories, start());
  const row = categoryBar({ key, name: `${list.sel.name}.category`, categories, value: list.category, onChange: id => {
    list.category = id;
    tbmFilter(list);
  } });
  // the keys of the list are not those of the buttons; Escape still closes it
  row.addEventListener('keydown', event => {
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      (list.q ?? list.list).focus();
    }
    if (event.key !== 'Escape') event.stopPropagation();
  });
  // the keyboard goes from the search to the buttons
  list.q?.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.shiftKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    row.querySelector('[tabindex="0"]').focus();
  }, { capture: true });
  list.panel.insertBefore(row, list.list);
  list.cats = row;
  row.style.top = `${list.bar?.offsetHeight ?? 0}px`;
  tbmShow(list);
  delete list.up;
  tbmPlace(list);
  const at = list.sel.selectedIndex;
  tbmSetActive(list, at >= 0 && !tbmOff(list, at) ? at : tbmFirst(list, 1), 'center');
}
