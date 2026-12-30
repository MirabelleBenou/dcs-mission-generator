/** Beside the aircraft: its stations in a list, or, for the one that is chosen, what DCS takes there, by family, with a search. */
import { weaponInfo } from '../../../core/loadouts.js';
import { loadTables } from '../../../core/tables.js';
import { el, rewrite } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, moveByKey } from '../../kit.js';
import { nothingFound } from '../../lists.js';
import { found } from '../../search.js';
import { listText } from '../../words.js';
import { kilos, massOf } from './carried.js';
import { isTooHeavy } from './load_fields.js';
import { FAMILY_NAMES, outcomeOf, weaponsFor } from './pylons.js';
import { listName, pointName } from './weapon_names.js';

const massText = kg => (Number.isFinite(kg) ? kilos(kg) : '');
const byKey = event => moveByKey(event, [...event.currentTarget.querySelectorAll('button:not(:disabled)')]);

export class Points {
  /**
   * @param {{ onPoint: (station: string | null) => void, onWeapon: (outcome: Object, station: string) => void }} options
   * @typedef {{ type: string, load: import('./carried.js').Load, stations: string[], station: string | null, twin: string | null,
   *   wrong: Record<string, string>, view: import('./views.js').View | null }} Now  `twin`: the station that follows the chosen one, if any
   */
  constructor({ onPoint, onWeapon }) {
    Object.assign(this, { onPoint, onWeapon, query: '', family: null, shown: undefined });
    this.head = el('div', { class: 'mg-point-head' });
    this.list = el('div', { class: 'mg-point-list', onkeydown: byKey });
    this.element = el('div', { class: 'mg-points' }, this.head, this.list);
  }

  /** @param {Now} now */
  draw(now) {
    const isAnother = this.shown !== now.station;
    this.now = now;
    if (isAnother) Object.assign(this, { shown: now.station, query: '', family: null });
    if (now.station === null) {
      this.head.replaceChildren(el('h3', {}, t('load.window.points')));
      rewrite(this.list, this.stationRows());
    } else {
      this.weapons = weaponsFor({ ...now, pylons: now.load.pylons });
      if (isAnother) this.head.replaceChildren(...this.weaponHead());
      const here = now.load.pylons[now.station];
      this.about.textContent = [here ? t('load.window.here', { weapon: pointName(here) }) : t('load.window.free'),
        now.twin && t('load.window.twin', { station: now.twin })].filter(Boolean).join(' ');
      this.removed.replaceChildren(...now.removal ? [el('span', {}, `⚠ ${now.removal.text}`),
        button({ label: t('undo'), icon: 'undo', name: 'load.removed.undo', onClick: now.removal.undo })] : []);
      this.trouble.textContent = now.wrong[now.station] ? `⚠ ${now.wrong[now.station]}` : '';
      rewrite(this.list, this.weaponRows());
    }
    // where the list scrolls by itself; on a phone the head of the station comes first, and says what is there
    const here = isAnother && this.list.querySelector('[aria-pressed="true"]');
    if (here) this.list.scrollTop = here.offsetTop - this.list.offsetTop - this.list.clientHeight / 2;
  }

  /** From the keyboard, the choice goes on in the list. */
  focus() {
    (this.list.querySelector('[aria-pressed="true"]') ?? this.list.querySelector('button'))?.focus();
  }

  search() {
    this.element.querySelector('[name="weapon.search"]')?.focus({ preventScroll: true });
  }

  stationRows() {
    const { load: { pylons }, stations, wrong, view } = this.now;
    return stations.map(station => {
      const clsid = pylons[station], isHidden = view && !view.stations[station];
      return el('button', { type: 'button', class: clsid ? 'mg-point mg-has' : 'mg-point', name: `point.${station}`,
        onclick: event => {
          this.onPoint(station);
          if (event.detail === 0) this.focus();
        } },
      el('b', { 'aria-label': t('load.pylon', { station }) }, station),
      el('span', {}, clsid ? listName(clsid) : t('load.pylon.empty'), isHidden && el('small', {}, t('load.window.unseen')),
        wrong[station] && el('small', { class: 'mg-warned' }, `⚠ ${wrong[station]}`)),
      el('span', { class: 'mg-kg' }, clsid ? massText(weaponInfo(loadTables(), clsid)?.massKg) : ''));
    });
  }

  weaponHead() {
    const { station, stations } = this.now, at = stations.indexOf(station);
    const go = (icon, label, step) => button({ icon, label: t(label), iconOnly: true, quiet: true, name: `points.${icon}`,
      disabled: !stations[at + step], onClick: () => this.onPoint(stations[at + step]) });
    const search = el('input', { type: 'search', name: 'weapon.search', 'aria-label': t('load.window.search'), autocomplete: 'off',
      placeholder: t('load.window.search'), oninput: () => {
        this.query = search.value;
        rewrite(this.list, this.weaponRows());
      }, onkeydown: event => this.fromSearch(event) });
    this.about = el('p', { class: 'mg-note' });
    this.trouble = el('p', { class: 'mg-warned', role: 'status' });
    this.removed = el('div', { class: 'mg-removed', role: 'status' });
    const families = FAMILY_NAMES.filter(name => this.weapons.some(({ family }) => family === name));
    const chips = [null, ...families].map(name => el('button', { type: 'button', class: 'mg-family', name: `family.${name ?? 'all'}`,
      'aria-pressed': String(name === null), onclick: () => {
        this.family = name;
        chips.forEach(chip => chip.setAttribute('aria-pressed', String(chip.name === `family.${name ?? 'all'}`)));
        rewrite(this.list, this.weaponRows());
      } }, t(`load.family.${name ?? 'all'}`)));
    return [el('div', { class: 'mg-point-title' },
      button({ icon: 'back', label: t('load.window.back'), quiet: true, name: 'points.all', onClick: () => this.onPoint(null) }),
      el('h3', {}, t('load.pylon', { station })), go('up', 'load.window.before', -1), go('down', 'load.window.after', 1)),
    this.removed, this.trouble, this.about, search,
    families.length > 1 && el('div', { class: 'mg-families', role: 'group', 'aria-label': t('load.window.families'), onkeydown: byKey },
      ...chips)].filter(Boolean);
  }

  /** Enter takes the first weapon that answers; the arrow goes down to it. */
  fromSearch(event) {
    const first = this.list.querySelector('.mg-weapon:not(:disabled)');
    if (!first || !['Enter', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'ArrowDown') first.focus();
    else if (this.query.trim()) first.click();
  }

  weaponRows() {
    const { station, type, load, twin } = this.now, now = load.pylons[station], { family, query } = this;
    const all = this.weapons.filter(one => !family || one.family === family);
    const some = found(query, all, one => `${one.name} ${t(`load.family.${one.family}`)}`, language());
    const none = !query.trim() && el('button', { type: 'button', class: 'mg-weapon', name: 'weapon.none', 'aria-pressed': String(!now),
      onclick: () => this.onWeapon(outcomeOf({ type, pylons: load.pylons, station, clsid: '', twin }), station) },
    el('span', {}, t('load.pylon.empty')));
    if (!some.length) return [none, el('p', { class: 'mg-note' }, nothingFound([all.map(({ name }) => name)]))];
    return [none, ...some.flatMap((one, i) => [one.family !== some[i - 1]?.family && el('h4', {}, t(`load.family.${one.family}`)),
      this.weaponRow(one, one.clsid === now)])];
  }

  weaponRow({ clsid, name, massKg, outcome }, isHere) {
    const said = isHere ? [] : this.saidOf(outcome);
    return el('button', { type: 'button', class: 'mg-weapon', name: `weapon.${clsid}`, 'aria-pressed': String(isHere), disabled: !outcome,
      onclick: () => this.onWeapon(outcome, this.now.station) },
    el('span', {}, name, ...said.map(text => el('small', { class: 'mg-warned' }, text))), el('span', { class: 'mg-kg' }, massText(massKg)));
  }

  /** What a weapon would do beside its own station. */
  saidOf(outcome) {
    const { type, load, twin, station } = this.now;
    if (!outcome) return [t('load.window.never')];
    const others = names => names.filter(name => name !== twin || !outcome.isTwinned);
    const left = others(outcome.left), come = others(outcome.come);
    const listed = (names, pylons, key) => listText(names.map(name => t(key, { station: name, weapon: pointName(pylons[name]) })));
    return [left.length > 0 && t('load.window.empties', { list: listed(left, load.pylons, 'load.window.off') }),
      come.length > 0 && t('load.window.brings', { list: listed(come, outcome.pylons, 'load.window.at') }),
      twin && !outcome.isTwinned && t('load.window.alone', { station }),
      isTooHeavy(massOf(type, { ...load, pylons: outcome.pylons })) && `⚠ ${t('load.heavy.short')}`].filter(Boolean);
  }
}
