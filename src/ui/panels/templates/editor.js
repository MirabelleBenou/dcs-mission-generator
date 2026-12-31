/** A template of the user, open to be changed. Each change is kept at once, and can be undone as long as the window is open. */
import { loadTables, vehicleTypes } from '../../../core/tables.js';
import {
  PARTS, addUnit, removeUnit, setPart, templatesFile, turnUnit,
} from '../../../core/templates-own.js';
import { LEVELS } from '../../../engine/templates.js';
import { el } from '../../dom.js';
import { fileName, giveFile } from '../../files.js';
import { t } from '../../i18n.js';
import { button, confirmLoss, dial, note, notice, numberField, segmented, select, textField } from '../../kit.js';
import { typeOptions } from '../../map/place.js';
import { typeName } from '../../names.js';
import { refusalText } from '../../refusals.js';
import { composition } from '../../words.js';
import { listenToPlan, placeText } from './hands.js';
import { planOf } from './plan.js';
import { areKept, forgetOwn, keepOwn, newOwn } from './shelf.js';
import { unitCategories } from '../../sorts.js';

const FIRST_TYPE = 'vehicle T-72B';

const categoryOf = ({ part }) => (part === 'static' ? 'static' : 'vehicle');
/** The units as plan.js draws them. @param {import('../../../core/templates-own.js').OwnTemplate} own */
export const planUnits = own => own.units.map(unit => ({ type: unit.type, category: categoryOf(unit), x: unit.ahead, y: unit.right,
  headingDeg: unit.headingDeg }));

/** Hands a file with these templates to the user. @param {import('../../../core/templates-own.js').OwnTemplate[]} list */
export const giveTemplates = (list, name) => giveFile(`${fileName(name, 'mission-generator')}.json`, templatesFile(list),
  'application/json');

export class Editor {
  /**
   * @param {{ side: 'blue'|'red', onChange: (own: Object) => void, onOpen: (own: Object) => void, onGone: () => void }} parts
   *   `onChange`: to be drawn again; `onOpen`: another one is to be shown; `onGone`: this one is no more
   */
  constructor({ side, onChange, onOpen, onGone }) {
    Object.assign(this, { side, onChange, onOpen, onGone, own: null, adding: FIRST_TYPE });
  }

  /** Shows a template. Its past stays as long as it is the same one. */
  open(own) {
    if (this.own?.id !== own.id) Object.assign(this, { past: [], future: [], chosen: 0, said: '' });
    this.own = own;
  }

  get unit() {
    return this.own.units[this.chosen];
  }

  // ---- changes

  /** @param {() => Object} make  the template after the change, or a refusal that is said @param {number} [chosen] */
  change(make, chosen = this.chosen) {
    try {
      const next = make();
      this.past.push(this.own);
      this.future = [];
      this.take(next, chosen);
    } catch (error) {
      if (!error.code) throw error;
      this.said = refusalText(error);
      this.onChange(this.own);
    }
  }

  take(next, chosen) {
    this.own = next;
    this.chosen = Math.max(0, Math.min(chosen, next.units.length - 1));
    this.said = '';
    if (next.units.length) keepOwn(next);
    else forgetOwn(next.id);
    this.onChange(next);
  }

  travel(from, to) {
    if (!from.length) return;
    to.push(this.own);
    this.take(from.pop(), this.chosen);
  }

  undo() {
    this.travel(this.past, this.future);
  }

  redo() {
    this.travel(this.future, this.past);
  }

  pick(index) {
    this.chosen = index;
    this.said = '';
    this.onChange(this.own);
  }

  add() {
    const [category, ...type] = this.adding.split(' '), part = category === 'static' ? 'static' : this.partOfNext();
    this.change(() => addUnit(this.own, { type: type.join(' '), part }, loadTables(), this.chosen), this.own.units.length);
  }

  /** A new vehicle goes with the chosen one. */
  partOfNext() {
    return this.unit && this.unit.part !== 'static' ? this.unit.part : PARTS[0];
  }

  /** The last unit stays: a template without any could not be kept. */
  remove() {
    if (this.own.units.length > 1) this.change(() => removeUnit(this.own, this.chosen));
  }

  async drop() {
    const { id, name } = this.own;
    const sure = await confirmLoss({ title: t('templates.delete.title', { name }), text: t('templates.delete.text'),
      verb: t('templates.delete') });
    if (!sure) return;
    forgetOwn(id);
    this.onGone();
  }

  // ---- what is shown

  /** Its name and its level. */
  settings() {
    const { own } = this;
    return [
      textField({ label: t('templates.name'), value: own.name, name: 'templates.name',
        check: name => (name.trim() ? '' : t('templates.name.empty')),
        onChange: name => this.change(() => ({ ...own, name: name.trim() })) }),
      segmented({ label: t('templates.level'), value: own.level, name: 'templates.level',
        options: LEVELS.map(value => ({ value, label: t(`level.${value}`) })), onChange: level => this.change(() => ({ ...own, level })) }),
      note(t('templates.level.own')),
      !areKept() && notice({ title: t('templates.notKept.title'), text: t('templates.notKept.text') }),
    ];
  }

  plan() {
    const { own, chosen, side } = this, plan = planOf(planUnits(own), { side, chosen });
    plan.classList.add('mg-plan-own');
    for (const [name, value] of Object.entries({ tabindex: 0, role: 'application', name: 'templates.plan',
      'aria-label': t('templates.plan.own') })) plan.setAttribute(name, value);
    const line = el('p', { class: 'mg-plan-said', role: 'status' }, this.said || (this.unit ? placeText(this.unit) : t('templates.start')));
    listenToPlan(plan, { own, chosen, tables: loadTables(), onPick: index => this.pick(index), onRemove: () => this.remove(),
      onMoved: (next, index) => this.change(() => next, index), say: text => { line.textContent = text; } });
    const step = (label, icon, list, run) => button({ label: t(label), icon, iconOnly: true, name: `templates.${label}`,
      disabled: !list.length, onClick: run });
    return el('div', {}, plan, el('div', { class: 'mg-plan-line' }, line,
      step('undo', 'undo', this.past, () => this.undo()), step('redo', 'redo', this.future, () => this.redo())));
  }

  /** Ctrl+Z in the window is about the template; in a field, about what is typed. */
  undoByKey(event) {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !['y', 'z'].includes(key) || event.target.closest('input')) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) this.redo();
    else this.undo();
  }

  /** The chosen unit, one more, and what can be done with the whole. `editable`: not while it is seen in 3D. */
  controls(editable) {
    const { own } = this;
    return [
      editable && this.unit && this.unitFields(),
      editable && this.addFields(),
      own.units.length > 0 && note(t('templates.units', { n: own.units.length }) + ' ' + compositionOf(own)),
      editable && own.units.length > 0 && note(t('templates.above.own')),
      el('div', { class: 'mg-row' },
        button({ label: t('templates.export'), name: 'templates.export', disabled: !own.units.length,
          onClick: () => giveTemplates([own], own.name) }),
        button({ label: t('templates.duplicate'), name: 'templates.duplicate', disabled: !own.units.length,
          onClick: () => this.onOpen({ ...own, ...newOwn(own.name) }) }),
        button({ label: t('templates.delete'), name: 'templates.delete', onClick: () => this.drop() })),
    ];
  }

  unitFields() {
    const { own, unit, chosen } = this, tables = loadTables();
    const turn = deg => this.change(() => turnUnit(own, chosen, deg));
    const number = numberField({ label: t('templates.heading'), name: 'templates.heading', bare: true, min: 0, max: 359, unit: '°',
      value: Math.round(unit.headingDeg) % 360, onChange: turn });
    const arrow = dial({ label: t('heading.turn'), name: 'templates.dial', value: unit.headingDeg, onChange: turn,
      onTurn: deg => { number.querySelector('input').value = deg; } });
    const units = own.units.map((one, i) => ({ value: String(i), label: `${i + 1} · ${typeName(tables, categoryOf(one), one.type)}` }));
    return el('div', { class: 'mg-template-unit' },
      select({ label: t('templates.unit'), name: 'templates.unit', value: String(chosen), options: units,
        onChange: value => this.pick(Number(value)) }),
      el('div', { class: 'mg-heading-field' }, number, arrow),
      unit.part !== 'static' && !own.moving && this.partField(),
      button({ label: t('templates.remove'), icon: 'trash', name: 'templates.remove', disabled: own.units.length < 2,
        onClick: () => this.remove() }));
  }

  partField() {
    const { own, unit, chosen } = this, all = new Set([...PARTS, ...own.units.map(({ part }) => part)]);
    all.delete('static');
    const nameOf = part => (PARTS.includes(part) ? t(`part.${part}`) : t('part.other', { n: Number(part.slice('part'.length)) }));
    return select({ label: t('templates.part'), name: 'templates.part', value: unit.part,
      options: [...all].map(value => ({ value, label: nameOf(value) })),
      onChange: part => this.change(() => setPart(own, chosen, part)) });
  }

  addFields() {
    const tables = loadTables(), named = (category, groups) => groups.map(({ group, options }) => (
      { group, options: options.map(({ value, label }) => ({ value: `${category} ${value}`, label })) }));
    const options = [...named('vehicle', typeOptions(vehicleTypes(tables), ({ family }) => t(`family.${family}`))),
      ...named('static', typeOptions(tables.statics.types, ({ role }) => t(`building.${role}`)))];
    return el('div', { class: 'mg-template-add' },
      select({ label: t('templates.add.type'), name: 'templates.type', value: this.adding, options, search: true,
        categories: unitCategories({ buildings: true }),
        onChange: value => { this.adding = value; } }),
      button({ label: t('templates.add'), icon: 'plus', name: 'templates.add', onClick: () => this.add() }));
  }
}

/** « 4 × T-55, 1 × Entrepôt ». */
function compositionOf(own) {
  return ['vehicle', 'static'].map(category => composition({ category, units: own.units.filter(unit => categoryOf(unit) === category) }))
    .filter(Boolean).join(', ');
}
