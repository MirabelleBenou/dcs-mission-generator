/**
 * The window where a flight is armed: the aircraft from the front with what hangs under it, a list for the station that is touched, and the
 * mass at take-off, which follows. Each choice is given at once, one step of undo each: the window can be closed at any time.
 */
import { loadoutsFor, loadoutsOf, stationsOf, weaponInfo } from '../../../core/loadouts.js';
import { loadTables, typeInfo } from '../../../core/tables.js';
import { roleOf } from '../../../core/tasks.js';
import { clock, groupById } from '../../../core/views.js';
import { el, icon, rewrite } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, note, openWindow, segmented, select, tick } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { redo, undo } from '../../undo.js';
import { composition, listText } from '../../words.js';
import { kilos, loadsOf, notAboardText, readyMade, weaponsText } from './carried.js';
import { copyToOthers, LEAST_FUEL } from './copy.js';
import { Craft } from './craft.js';
import { countFields, fuelField, giver, massScale } from './load_fields.js';
import { Points } from './points.js';
import { twinOf, unknownIn, wrongWith } from './pylons.js';
import { alike } from './scope.js';
import { mirrorOf, viewOf } from './views.js';
import { pointName } from './weapon_names.js';

const ALL = 'all', NONE = 'none';
let now = null, isSymmetric = true;                          // the window that is open; the choice holds from one flight to the next
const watched = new WeakSet();

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function openLoad(app, group) {
  if (!watched.has(app)) {
    watched.add(app);
    app.onChange(what => ['state', 'mission'].includes(what) && now?.app === app && now.draw());
  }
  now = new LoadWindow(app, group);
}

class LoadWindow {
  constructor(app, group) {
    const chosen = app.session.selection.get(), loads = loadsOf(app, group), one = chosen?.kind === 'unit' ? chosen.id : null;
    Object.assign(this, { app, groupId: group.id, session: app.session, station: null, told: {} });
    this.unitId = one ?? (alike(loads.map(({ pylons }) => pylons)) ? null : group.units[0].id);
    [{ type: this.type }] = one ? group.units.filter(({ id }) => id === one) : group.units;
    this.stations = stationsOf(loadTables(), this.type) ?? [];
    this.view = viewOf(this.type);
    const names = this.stations.map(({ station }) => station);
    this.craft = new Craft({ view: this.view, stations: names, credit: credit(),
      onPoint: (station, isByKey) => this.open(station === this.station ? null : station, isByKey) });
    this.points = new Points({ onPoint: station => this.open(station), onWeapon: (outcome, station) => this.arm(outcome, station) });
    this.top = el('div', { class: 'mg-load-top' });
    this.mass = el('div', { class: 'mg-load-mass' });
    this.foot = el('div', { class: 'mg-load-foot' });
    this.rest = el('div', { class: 'mg-load-rest' }, this.top, this.points.element, this.foot);
    this.element = el('div', { class: 'mg-load' }, el('div', { class: 'mg-load-craft' }, this.craft.element, this.mass), this.rest);
    this.back = button({ label: t('undo'), icon: 'undo', iconOnly: true, name: 'load.undo', onClick: () => undo(app) });
    this.again = button({ label: t('redo'), icon: 'redo', iconOnly: true, name: 'load.redo', onClick: () => redo(app) });
    this.window = openWindow({ title: t('load.window.title', { name: group.name, what: composition(group) }), wide: true, onClose: () => {
      now = null;
      removeEventListener('keydown', this.stepBack, true);
      document.querySelector('.mg-panel [name="load.open"]')?.focus({ preventScroll: true });       // the sheet was written again since
    }, body: [this.element], actions: [this.back, this.again, el('span', { class: 'mg-grow' }),
      button({ label: t('load.window.done'), primary: true, name: 'load.done', onClick: () => this.window.close() })] });
    this.draw();
    this.stepBack = event => this.onEscape(event);
    addEventListener('keydown', this.stepBack, true);
    // the keyboard starts on the aircraft, not on the button that closes
    this.craft.cells.values().next().value?.focus({ preventScroll: true });
  }

  /** Escape closes what is open in the window before the window: the list of a station, or who drew the aircraft. */
  onEscape(event) {
    const credits = this.element.querySelector('[name="load.credit"][aria-expanded="true"]');
    if (event.key !== 'Escape' || !this.element.isConnected || !(credits || this.station !== null)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const { station } = this;
    if (credits) credits.click();
    else {
      this.open(null);
      this.craft.cells.get(station)?.focus({ preventScroll: true });
    }
  }

  /** What is on the screen, out of the mission: also after an undo, or when the flight has gone. */
  draw() {
    const { app } = this, group = app.session === this.session && app.store ? groupById(app.store.state, this.groupId) : null;
    if (!group || (this.unitId !== null && !group.units.some(({ id }) => id === this.unitId))) return this.window?.close();
    const loads = loadsOf(app, group), mine = loads.filter(({ unitId }) => this.unitId === null || unitId === this.unitId), [load] = mine;
    const info = typeInfo(loadTables(), group.category, this.type), said = el('p', { class: 'mg-refusal', role: 'alert' });
    Object.assign(this, { group, loads, load, info, said, give: giver(app, mine.map(({ unitId }) => unitId)),
      isSame: alike(mine.map(({ pylons }) => pylons)) });
    const scale = massScale(this.type, load);
    this.mass.replaceChildren(scale.element, el('div', {}, said));
    rewrite(this.top, this.topFields());
    rewrite(this.foot, [this.massesLine(), fuelField({ info, load, give: this.give, scale }),
      ...countFields({ type: this.type, info, load, give: this.give })]);
    this.back.disabled = !app.store.canUndo;
    this.again.disabled = !app.store.canRedo;
    return this.drawPoints();
  }

  drawPoints() {
    const { load, station, stations, type, view, craft, points } = this, { pylons } = load, wrong = this.wrongPoints();
    const twin = station && isSymmetric ? this.twinOf(station) : null, names = stations.map(one => one.station);
    this.element.classList.toggle('mg-one-point', station !== null);
    craft.draw({ pylons, chosen: station, twin, wrong });
    // a list that is written again stays where it was
    const scrolled = [points.list, this.rest].map(element => [element, element.scrollTop]), isAnother = points.shown !== station;
    points.draw({ type, load, stations: names, station, twin, wrong, view, removal: this.removalHere() });
    if (!isAnother) for (const [element, top] of scrolled) element.scrollTop = top;
  }

  // ---- the stations

  twinOf(station) {
    return this.view?.stations[station] ? mirrorOf(this.view, station) : twinOf(this.stations, station);
  }

  open(station, isByKey = false) {
    this.station = station;
    this.rest.scrollTop = 0;
    this.drawPoints();
    if (isByKey) this.points.focus();
    // with a mouse, what is typed next looks for a weapon; a finger would only bring the keyboard up
    else if (station !== null && matchMedia('(pointer: fine)').matches) this.points.search();
  }

  /** What the last choice took away, as long as the aircraft is as it left it. */
  removalHere() {
    const { removal, station, load: { pylons } } = this;
    if (removal?.station !== station || JSON.stringify(Object.entries(pylons).sort()) !== removal.after) return null;
    return { text: removal.text, undo: () => undo(this.app) };
  }

  /** What is said of a station: what the last choice did there, and what the editor of DCS would not have, in a file that came with it. */
  wrongPoints() {
    const { type, load: { pylons } } = this, wrong = this.stations.length ? wrongWith(type, pylons) : null;
    // what was said holds as long as the station is as the choice left it
    const told = Object.fromEntries(Object.entries(this.told).filter(([station, { clsid }]) => (pylons[station] ?? '') === clsid)
      .map(([station, { text }]) => [station, text]));
    const unknown = Object.fromEntries(unknownIn(type, pylons).map(station => [station, t('load.window.unknown')]));
    return { ...told, ...unknown, ...(wrong?.params.station && { [wrong.params.station]: refusalText(wrong) }) };
  }

  arm(outcome, station) {
    const twin = isSymmetric ? this.twinOf(station) : null, isOther = name => name !== twin || !outcome.isTwinned;
    const tell = (names, key) => names.filter(isOther).map(name => [name, { clsid: outcome.pylons[name] ?? '',
      text: name in outcome.because ? t(key, { station: outcome.because[name] }) : t('load.window.refused') }]);
    this.told = Object.fromEntries([...tell(outcome.left, 'load.window.emptied'), ...tell(outcome.come, 'load.window.brought')]);
    const before = this.load.pylons, clsid = outcome.pylons[station];
    const gone = outcome.left.filter(name => isOther(name) && before[name]);
    this.removal = gone.length ? { station, after: JSON.stringify(Object.entries(outcome.pylons).filter(([, id]) => id).sort()),
      text: removedText(gone, before, clsid) } : null;
    const why = this.take({ pylons: outcome.pylons });
    // too heavy: the reason says what was refused
    if (why && clsid) this.said.textContent = t('load.window.notTaken', { weapon: pointName(clsid), why });
    if (why) this.removal = null;
    this.drawPoints();
    if (this.removal) this.rest.scrollTop = 0;
  }

  /** Gives something, and says under the mass why it cannot be. */
  take(input) {
    const { said } = this, why = this.give(input, () => said);
    said.textContent = why;
    return why;
  }

  // ---- around the aircraft

  topFields() {
    const { group, loads, app, unitId, load } = this, isOneType = group.units.every(({ type }) => type === this.type);
    const ready = readyMade(this.type, load);
    const names = group.units.map(({ id }, i) => ({ value: String(id), label: String(i + 1) }));
    const one = group.units.find(({ id }) => id === unitId), hasTwins = this.stations.some(({ station }) => this.twinOf(station));
    return [
      group.units.length > 1 && isOneType && segmented({ label: t('equipment.for'), name: 'load.window.for', value: String(unitId ?? ALL),
        options: [{ value: ALL, label: t('equipment.all') }, ...names], onChange: value => {
          this.unitId = value === ALL ? null : Number(value);
          this.told = {};
          this.draw();
        } }),
      this.fromField(),
      ready?.notAboard && note(`${notAboardText(ready)}.`),
      hasTwins && tick({ label: t('load.window.symmetric'), name: 'load.symmetric', value: isSymmetric, onChange: on => {
        isSymmetric = on;
        this.drawPoints();
      } }),
      one && isOneType && !alike(loads.map(({ unitId: _id, ...load }) => load)) && button({ label: t('equipment.copy.load'), icon: 'copy',
        name: 'load.window.copy', onClick: () => copyToOthers(app, group, one, ['load']) }),
      unitId === null && !this.isSame && note(t('load.window.differ')),
    ];
  }

  /** « Partir de… »: what is ready for the role of the flight and for its year, the rest, what another aircraft has, or nothing. */
  fromField() {
    const { app, group, type, load, loads } = this, year = Number(clock(app.store.state).date.slice(0, 4));
    const all = loadoutsOf(loadTables(), type), suited = loadoutsFor(loadTables(), type, roleOf(group.task)), ready = readyMade(type, load);
    const isFirst = one => one.from <= year && suited.includes(one), option = one => ({ value: one.id,
      label: one.from > year ? `${one.name[language()]} (${t('load.from', { year: String(one.from) })})` : one.name[language()] });
    const others = group.units.map((unit, i) => ({ unit, n: i + 1, has: loads.find(({ unitId }) => unitId === unit.id) }))
      .filter(({ unit, has }) => unit.type === type && !alike([has.pylons, load.pylons]));
    const isEmpty = !Object.keys(load.pylons).length, value = isEmpty ? NONE : ready?.id ?? '';
    const from = {
      [NONE]: () => ({ pylons: {} }),
      ...Object.fromEntries(all.map(({ id }) => [id, () => ({ loadout: id })])),
      ...Object.fromEntries(others.map(({ unit, has }) => [`unit.${unit.id}`, () => ({ pylons: has.pylons, flare: has.flare,
        chaff: has.chaff, gun: has.gunPct, fuelShare: Math.min(1, Math.max(LEAST_FUEL, has.fuelKg / this.info.fuelKg)) })])),
    };
    return select({ label: t('load.window.from'), name: 'load.from', value, onChange: chosen => {
      this.told = {};
      return chosen in from ? this.take(from[chosen]()) : '';
    }, options: [
      ...(value ? [] : [{ value: '', label: t('load.window.own') }]),
      { value: NONE, label: t('load.pylon.empty') },
      { group: t('load.window.suited'), options: all.filter(isFirst).toReversed().map(option) },
      { group: t('load.others'), options: all.filter(one => !isFirst(one)).map(option) },
      { group: t('load.window.flight'), options: others.map(({ unit, n, has }) => ({ value: `unit.${unit.id}`,
        label: t('load.window.unit', { n, what: weaponsText(type, has) }) })) },
    ].filter(({ options }) => !options || options.length) });
  }

  /** The mass, piece by piece, as the editor of DCS adds it. */
  massesLine() {
    const { emptyKg, roundsKg } = loadTables().pylons.types[this.type] ?? {}, { pylons, fuelKg, gunPct } = this.load;
    const stores = Object.values(pylons).reduce((sum, clsid) => sum + (weaponInfo(loadTables(), clsid)?.massKg ?? NaN), 0);
    if (!Number.isFinite(emptyKg + stores)) return note(t('load.window.unweighed'));
    const masses = [['empty', emptyKg], ['stores', stores], ['fuel', fuelKg], ['rounds', roundsKg * gunPct / 100]];
    return el('dl', { class: 'mg-masses' }, ...masses.filter(([name, kg]) => name !== 'rounds' || kg > 0)
      .map(([name, kg]) => el('div', {}, el('dt', {}, t(`load.window.mass.${name}`)), el('dd', {}, kilos(kg)))));
  }
}

/** « Retiré : GBU-12 des pylônes 3 et 11… », by weapon, and the weapon that took their place. */
function removedText(stations, before, clsid) {
  const byName = new Map();
  for (const station of stations) {
    const name = pointName(before[station]);
    byName.set(name, [...byName.get(name) ?? [], station]);
  }
  const list = listText([...byName].map(([weapon, at]) => t('load.window.removedFrom', { weapon, n: at.length, stations: listText(at) })));
  return clsid ? t('load.window.removed', { list, weapon: pointName(clsid) }) : t('load.window.removedToo', { list });
}

/** Who drew the aircraft, behind a small « i »: the drawings are lent with that. */
function credit() {
  const text = el('p', { hidden: true }, t('load.window.credit'));
  const sign = el('button', { type: 'button', name: 'load.credit', 'aria-expanded': 'false', 'aria-label': t('load.window.credit.open'),
    onclick: () => {
      text.hidden = !text.hidden;
      sign.setAttribute('aria-expanded', String(!text.hidden));
    } }, icon('info'));
  return el('div', { class: 'mg-credit' }, text, sign);
}
