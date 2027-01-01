/** The window where a template is chosen: ours, which never change, and those of the user, which are made here. */
import { loadTables } from '../../../core/tables.js';
import { copyOf, emptyTemplate, isOwnId, readTemplates } from '../../../core/templates-own.js';
import { isEnsemble } from '../../../core/ensembles.js';
import { findEnsemble } from '../../../engine/ensembles.js';
import { LEVELS, everyTemplate, inUse, isFlotilla, resolveTemplate, workOut } from '../../../engine/templates.js';
import { el, rewrite } from '../../dom.js';
import { ensembleFrom, isEnsembleTemplate } from '../../ensembles.js';
import { bytesOf, chooseFile } from '../../files.js';
import { t } from '../../i18n.js';
import { nothingFound } from '../../lists.js';
import { button, moveByKey, note, openWindow, segmented, select } from '../../kit.js';
import { localName } from '../../names.js';
import { refusalText } from '../../refusals.js';
import { templateName } from '../../titles.js';
import { composition } from '../../words.js';
import { airRow } from './air.js';
import { Editor, giveTemplates, planUnits } from './editor.js';
import { ourEnsembleDetail, ownEnsembleDetail } from './ensemble_detail.js';
import { FAMILIES, PERIODS, filtered, rolesOf, templatesOf, wordsOfTemplates } from './filters.js';
import { planOf } from './plan.js';
import { Preview } from './preview.js';
import { keepOwn, newOwn, ownTemplates, takeIn } from './shelf.js';
import { ensembleUnits } from './units.js';
import { categoryBar, firstCategory } from '../../categories.js';

const FAMILY_OF_SIDE = { red: 'east', blue: 'nato' };
const SIDE_OF_FAMILY = { east: 'red', nato: 'blue' };
const narrow = matchMedia('(max-width: 719.98px)');

/**
 * @typedef {{ template: string|null, level: string, layout: string }} Choice  `template`: the id of one of ours, or of one of the user
 */

/** @param {Choice & { year: number, side: 'blue'|'red', onChoose: (chosen: Choice) => void,
 *   onAir?: (kind: 'awacs'|'tanker') => void, onCircle?: () => void }} options  `onAir`: takes a radar aircraft or a tanker instead;
 *   `onCircle`: goes to the map, where a circle gathers what an ensemble is made of */
export const openTemplates = options => new Templates(options);

class Templates {
  constructor({ template, level, layout, year, side, sideByHand, onChoose, onAir, onCircle }) {
    Object.assign(this, { year, side, sideByHand, onChoose, onCircle, tables: loadTables(), draft: null, preview: null, in3d: false });
    this.wanted = { period: 'year', year, role: '', text: '' };
    this.chosen = { template, level, layout };
    this.family = this.familyOf(template) ?? FAMILY_OF_SIDE[side];
    if (template) this.serve(this.family);
    this.editor = new Editor({ side, onChange: own => this.changed(own), onOpen: own => this.openOwn(own),
      onGone: () => this.show('own') });
    this.filters = el('div', { class: 'mg-template-filters' });
    this.list = el('div', { class: 'mg-template-list', role: 'radiogroup', 'aria-label': t('templates.title'),
      onkeydown: event => this.moveInList(event) });
    this.said = el('div', { class: 'mg-note mg-template-said', role: 'status' });
    this.mine = el('div', { class: 'mg-row' });
    this.detail = el('div', { class: 'mg-template-detail', onkeydown: event => this.family === 'own' && this.editor.undoByKey(event) });
    this.place = button({ label: t('templates.place'), primary: true, onClick: () => this.take() });
    const air = onAir && airRow(kind => { this.window.close(); onAir(kind); });
    this.window = openWindow({ title: t('templates.title'), wide: true, onClose: () => this.preview?.close(), actions: [this.place],
      body: [el('div', { class: 'mg-templates' }, el('div', {}, air, this.filters, this.mine, this.said, this.list), this.detail)] });
    // one that is asked for is shown, even when the year of the mission would leave it out
    if (template && !this.listed().some(({ id }) => id === template)) this.wanted.period = this.templates()
      .find(({ id }) => id === template)?.periods?.[0] ?? 'year';
    this.drawFilters();
    this.drawAll();
  }

  familyOf(id) {
    if (!id) return null;
    return isOwnId(id) ? 'own' : (everyTemplate(this.tables).find(template => template.id === id) ?? findEnsemble(id, this.tables))?.family;
  }

  // ---- what there is

  /** Those of the user, with the one that has no unit yet. */
  owns() {
    const kept = ownTemplates();
    return this.draft && !kept.some(({ id }) => id === this.draft.id) ? [this.draft, ...kept] : kept;
  }

  templates() {
    return templatesOf(this.family, this.tables, this.owns());
  }

  listed() {
    return filtered(this.templates(), this.wanted, this.tables);
  }

  // ---- what is done

  take() {
    const { template, level, layout } = this.chosen;
    this.window.close();
    this.onChoose({ template, level, layout, side: this.side });
  }

  /** A family is that of a side: unless the author chose the side, it goes with the family. */
  serve(family) {
    if (!this.sideByHand) this.side = SIDE_OF_FAMILY[family] ?? this.side;
  }

  show(family) {
    this.family = family;
    this.serve(family);
    if (!rolesOf(this.templates()).includes(this.wanted.role)) this.wanted.role = '';
    this.drawFilters();
    this.drawAll();
  }

  pick(id, byHand = false) {
    this.chosen = { ...this.chosen, template: id, layout: 'A' };
    this.drawAll();
    if (byHand && narrow.matches) this.detail.scrollIntoView({ block: 'start' });
  }

  filter(change) {
    Object.assign(this.wanted, change);
    // the roles count the templates of the period
    if (change.period && this.roles?.isConnected) this.roles.replaceWith(this.roleBar(rolesOf(this.templates())));
    this.drawAll();
  }

  set(change) {
    Object.assign(this.chosen, change);
    this.drawDetail();
  }

  /** Shows one of the user; what is new is kept as soon as it has a unit. */
  openOwn(own) {
    if (isEnsemble(own) || own.units.length) keepOwn(own);
    else this.draft = own;
    Object.assign(this.wanted, { role: '', text: '' });
    this.chosen.template = own.id;
    this.show('own');
    if (narrow.matches) this.detail.scrollIntoView({ block: 'start' });
  }

  changed(own) {
    this.draft = own.units.length ? null : own;
    this.drawAll();
  }

  openFile() {
    chooseFile('.json', async file => {
      try {
        const { templates, broken } = readTemplates(new TextDecoder().decode(await bytesOf(file)), this.tables), added = takeIn(templates);
        if (added.length) this.openOwn(added[0]);
        const done = added.length ? t('templates.added', { n: added.length }) : templates.length > 0 && t('templates.addedNone');
        this.say(done, ...broken.map(({ name, reason }) => t('templates.broken', { name, reason: refusalText(reason) })));
        if (broken.length && narrow.matches) this.said.scrollIntoView({ block: 'center' });
      } catch (error) {
        if (!error.code) throw error;
        this.say(refusalText(error));
      }
    });
  }

  /** What became of a file, a line for each thing. */
  say(...lines) {
    rewrite(this.said, lines.filter(Boolean).map(line => el('p', {}, line)));
  }

  // ---- the list

  drawFilters() {
    const { family, wanted, year } = this, roles = rolesOf(this.templates());
    const search = el('input', { type: 'search', name: 'templates.search', placeholder: t('templates.search'),
      'aria-label': t('templates.search'), autocomplete: 'off', oninput: () => this.filter({ text: search.value }) });
    search.value = wanted.text;
    rewrite(this.filters, [
      segmented({ label: t('templates.family'), hideLabel: true, value: family, name: 'templates.family',
        options: FAMILIES.map(value => ({ value, label: t(`templates.${value}`) })), onChange: value => this.show(value) }),
      family !== 'own' && segmented({ label: t('templates.period'), hideLabel: true, value: wanted.period, name: 'templates.period',
        onChange: period => this.filter({ period }), options: PERIODS.map(value => (
          { value, label: value === 'year' ? t('templates.period.year', { year: String(year) }) : t(`templates.period.${value}`) })) }),
      this.templates().length > 0 && el('div', { class: 'mg-field' }, search),
      roles.length > 1 && this.roleBar(roles),
    ]);
  }

  /** The roles, as buttons: each says how many templates of the period it has. */
  roleBar(found) {
    // the ensembles are a sort of their own: they come first, where they are seen
    const roles = found.toSorted((a, b) => (b === 'ensemble') - (a === 'ensemble'));
    const inPeriod = filtered(this.templates(), { ...this.wanted, role: '', text: '' }, this.tables);
    const categories = roles.map(id => ({ id, label: t(`role.${id}`), count: inPeriod.filter(({ role }) => role === id).length }));
    this.wanted.role = firstCategory('templates', categories, this.wanted.role);
    this.roles = categoryBar({ key: 'templates', name: 'templates.role', categories, value: this.wanted.role, label: t('templates.role'),
      all: t('templates.role.any'), onChange: role => this.filter({ role }) });
    return this.roles;
  }

  drawMine() {
    const own = this.family === 'own', kept = own ? ownTemplates() : [];
    this.mine.hidden = !own;
    this.say();
    rewrite(this.mine, !own ? [] : [
      button({ label: t('templates.new'), icon: 'plus', name: 'templates.new',
        onClick: () => this.openOwn(emptyTemplate(newOwn(t('templates.new.name')))) }),
      this.onCircle && button({ label: t('templates.fromMap'), icon: 'map', name: 'templates.fromMap', onClick: () => {
        this.window.close();
        this.onCircle();
      } }),
      button({ label: t('templates.openFile'), icon: 'folder', name: 'templates.openFile', onClick: () => this.openFile() }),
      kept.length > 1 && button({ label: t('templates.exportAll'), name: 'templates.exportAll',
        onClick: () => giveTemplates(kept, t('templates.title')) }),
    ]);
  }

  drawAll() {
    const items = this.listed(), focused = this.list.contains(document.activeElement);
    if (!items.some(({ id }) => id === this.chosen.template)) Object.assign(this.chosen, { template: items[0]?.id ?? null, layout: 'A' });
    this.drawMine();
    this.list.replaceChildren(...items.map(item => this.row(item)));
    if (!items.length) this.list.append(note(this.whyNone()));
    if (focused) this.list.querySelector('[aria-checked=true]')?.focus();
    this.drawDetail();
  }

  /** The search, when it is what leaves nothing; or the period and the role. */
  whyNone() {
    const { wanted, tables } = this, others = filtered(this.templates(), { ...wanted, text: '' }, tables);
    if (others.length) return nothingFound(wordsOfTemplates(others, tables));
    return t(this.family === 'own' && !this.templates().length ? 'templates.own.none' : 'templates.none');
  }

  row(template) {
    const { id, name, role, own } = template, checked = id === this.chosen.template, from = own && this.fromOf(id);
    return el('button', { type: 'button', role: 'radio', class: 'mg-template', 'data-template': id, 'aria-checked': String(checked),
      tabindex: checked ? 0 : -1, onclick: () => this.pick(id, true) }, this.pictureOf(template),
    el('span', {}, el('b', {}, localName(name)), el('small', {}, from || (role ? t(`role.${role}`) : t('templates.own.made')))));
  }

  fromOf(id) {
    const from = this.owns().find(own => own.id === id)?.from, name = from && templateName(from);
    return name ? t('templates.from', { name }) : '';
  }

  /** A picture is made once for each template of ours; those of the user change. */
  pictureOf(template) {
    this.pictures ??= new Map();
    const draw = () => planOf(this.unitsOf(template, 'normal', 'A'), { side: this.side, small: true });
    if (template.own) return draw();
    if (!this.pictures.has(template.id)) this.pictures.set(template.id, draw());
    return this.pictures.get(template.id);
  }

  unitsOf(template, level, layout) {
    const { year, side } = this;
    if (isEnsembleTemplate(template)) return ensembleUnits(ensembleFrom(template, { level, year, side }), side);
    return workOut(template, { level, layout, year, side }, this.tables).units;
  }

  moveInList(event) {
    const rows = [...this.list.querySelectorAll('[data-template]')], next = rows.length ? moveByKey(event, rows) : -1;
    if (next >= 0) this.pick(rows[next].dataset.template);
  }

  // ---- the chosen one

  drawDetail() {
    const { template } = this.chosen, own = template && isOwnId(template) && this.owns().find(({ id }) => id === template);
    const ours = template && !own && findEnsemble(template, this.tables);
    this.place.disabled = !template || Boolean(own && !isEnsemble(own) && !own.units.length);
    const back = button({ label: t('templates.toList'), icon: 'back', quiet: true, onClick: () => this.toList() });
    back.classList.add('mg-template-back');
    const shown = !template ? null : ours ? this.ourEnsemble(ours) : isEnsemble(own) ? this.ownEnsemble(own)
      : own ? this.ownDetail(own) : this.ourDetail(template);
    rewrite(this.detail, !shown ? []
      : [back, ...shown.settings, this.viewField(), this.in3d ? this.previewBox() : shown.plan(), ...shown.below]);
    if (shown && this.in3d) this.preview.show(shown.units, this.side);
  }

  /** On a phone, the list is above. */
  toList() {
    const row = this.list.querySelector('[aria-checked=true]');
    row.scrollIntoView({ block: 'center' });
    row.focus({ preventScroll: true });
  }

  viewField() {
    return segmented({ label: t('templates.view'), hideLabel: true, name: 'templates.view', value: this.in3d ? '3d' : 'above',
      options: ['above', '3d'].map(value => ({ value, label: t(`templates.view.${value}`) })), onChange: value => {
        this.in3d = value === '3d';
        this.drawDetail();
      } });
  }

  previewBox() {
    this.preview ??= new Preview();
    return this.preview.element;
  }

  ourEnsemble(ours) {
    const { year, side, in3d } = this;
    return ourEnsembleDetail(ours, { level: this.chosen.level, year, side, in3d, onLevel: level => this.set({ level }) });
  }

  ownEnsemble(own) {
    const { side, in3d } = this;
    return ownEnsembleDetail(own, { side, in3d, onOpen: next => this.openOwn(next), onChange: () => this.drawAll(),
      onGone: () => this.show('own') });
  }

  ownDetail(own) {
    const { editor } = this;
    editor.open(own);
    this.chosen.level = own.level;
    return { settings: editor.settings(), units: planUnits(own), plan: () => editor.plan(), below: editor.controls(!this.in3d) };
  }

  ourDetail(id) {
    const { level, layout } = this.chosen, { year, side, tables } = this, item = everyTemplate(tables).find(one => one.id === id);
    const group = resolveTemplate(id, { level, layout, year, side }, tables), { spacingFrom } = item.layouts.find(one => one.id === layout);
    const make = () => this.openOwn(copyOf(resolveTemplate(id, { level, layout, year, side }, tables), newOwn(localName(item.name))));
    // what is said under the plan: the view in 3D is not seen from above
    const said = [!this.in3d && t('templates.above'), spacingFrom.every(source => source === 'assumed') && t('templates.assumed')]
      .filter(Boolean);
    return {
      units: group.units,
      settings: [
        segmented({ label: t('templates.level'), value: level, name: 'templates.level', onChange: value => this.set({ level: value }),
          options: LEVELS.map(value => ({ value, label: t(`level.${value}`) })) }),
        segmented({ label: t('templates.layout'), value: layout, name: 'templates.layout', onChange: value => this.set({ layout: value }),
          options: item.layouts.map(({ id: value, name }) => ({ value, label: capital(localName(name)) })) }),
      ],
      plan: () => planOf(group.units, { side }),
      below: [
        !inUse(item, year) && el('p', {}, `⚠ ${t('templates.notInUse', { year: String(year) })}`),
        el('div', { class: 'mg-plan-line' },
          el('p', {}, el('b', {}, t('templates.units', { n: group.units.length })), ' ', localName(item.levels[level].asks)),
          !isFlotilla(item) && button({ label: t('templates.copy'), icon: 'copy', name: 'templates.copy', onClick: make })),
        note(composition({ category: isFlotilla(item) ? 'ship' : 'vehicle', units: group.units })),
        item.real && note(t('templates.real', { text: localName(item.real) })),
        said.length > 0 && note(said.join(' ')),
      ],
    };
  }
}

const capital = text => text[0].toUpperCase() + text.slice(1);
