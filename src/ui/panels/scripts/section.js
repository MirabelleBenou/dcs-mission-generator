/**
 * The scripts of the user, in the settings: which files, in what order, and when they load. We give none and name none. What a check saw in
 * a script is said under it.
 */
import { LINES_FILE, textOfUserScript } from '../../../core/triggers/user-scripts.js';
import { el } from '../../dom.js';
import { chooseFile } from '../../files.js';
import { t } from '../../i18n.js';
import { button, note, section, segmented, textField } from '../../kit.js';
import { refusalText, warningText } from '../../refusals.js';
import { listed } from '../triggers/write.js';
import { act, tryTo } from '../run.js';
import { addScripts } from './add.js';
import { sortable } from './sortable.js';

const TIMES = ['start', 'afterLibraries'];

/** @param {import('../../app.js').App} app */
export function scriptsSection(app) {
  const { scripts } = listed(app), files = scripts.filter(({ name }) => name !== LINES_FILE);
  const said = [files.length && t('scripts.count', { n: files.length }), files.length < scripts.length && t('scripts.lines.short')];
  return section({ id: 'settings.scripts', title: t('scripts.title'), summary: said.filter(Boolean).join(', ') || t('scripts.none'),
    open: false, body: () => [
      files.length > 0 && scriptList(app, files),
      button({ label: t('scripts.add'), icon: 'plus', name: 'scripts.add',
        onClick: () => chooseFile('.lua', chosen => addScripts(app, chosen), { many: true }) }),
      linesField(app),
      note(t('scripts.text')),
      note(t('scripts.server')),
    ].filter(Boolean) });
}

// ---- the files

/** The order that a move of one script gives; those that load later always stand after the others. */
function moved(files, from, to) {
  const names = files.map(({ name }) => name), [name] = names.splice(from, 1);
  names.splice(to, 0, name);
  return names;
}

function scriptList(app, files) {
  const move = (from, to) => act(app, 'reorder_files', { names: [...moved(files, from, to), ...linesNow(app)] }, 'op.scriptOrder');
  const rows = files.map((script, i) => scriptRow(app, files, i, move));
  return sortable(el('ol', { class: 'mg-scripts' }, ...rows), move);
}

const linesNow = app => listed(app).scripts.map(({ name }) => name).filter(name => name === LINES_FILE);

function scriptRow(app, files, i, move) {
  const { name, loadAt, problems } = files[i];
  // a script goes past the others that load with it, and no further
  const near = way => files[i + way]?.loadAt === loadAt;
  const step = (way, icon, key) => button({ label: t(key, { name }), icon, iconOnly: true, quiet: true, name: `script.${name}.${icon}`,
    disabled: !near(way), onClick: () => move(i, i + way) });
  return el('li', { class: 'mg-script' },
    el('div', { class: 'mg-script-line' },
      el('span', { class: 'mg-script-grip', 'aria-hidden': 'true', title: t('scripts.drag') }, '⠿'),
      el('b', {}, name), step(-1, 'up', 'scripts.earlier'), step(1, 'down', 'scripts.later'),
      button({ label: t('scripts.remove', { name }), icon: 'trash', iconOnly: true, quiet: true, name: `script.${name}.remove`,
        onClick: () => act(app, 'remove_file', { name }, 'op.removeScript') })),
    segmented({ label: t('scripts.when', { name }), hideLabel: true, name: `script.${name}`, value: loadAt,
      options: TIMES.map(value => ({ value, label: t(`scripts.when.${value}`) })),
      onChange: value => tryTo(app, 'set_file', { name, loadAt: value }, 'op.script') }),
    problems.length > 0 && el('ul', { class: 'mg-warnings' }, ...problems.map(problem => el('li', {}, warningText(problem)))));
}

// ---- a few lines typed here

/** They are a file like the others, which loads after all of them; an empty field takes it away. */
function linesField(app) {
  const { state } = app.store, isThere = listed(app).scripts.some(({ name }) => name === LINES_FILE);
  const write = text => {
    if (!text.trim() && !isThere) return '';
    const op = !text.trim() ? ['remove_file', { name: LINES_FILE }, 'op.removeScript']
      : isThere ? ['set_file', { name: LINES_FILE, text }, 'op.script']
        : ['add_file', { name: LINES_FILE, text, loadAt: 'afterLibraries' }, 'op.addScript'];
    const result = app.store.run(...op);
    return result.ok ? '' : refusalText(result.error);
  };
  return textField({ label: t('scripts.lines'), name: 'scripts.lines', lines: 4, onChange: () => {}, check: write,
    value: isThere ? textOfUserScript(state, LINES_FILE) ?? '' : '' });
}
