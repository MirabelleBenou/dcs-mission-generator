/** The files that the user chose, put in the mission as they are: all of them, or none, in one step of undo. */
import { scriptsOf } from '../../../core/triggers/user-scripts.js';
import { loadTables } from '../../../core/tables.js';
import { bytesOf } from '../../files.js';
import { t } from '../../i18n.js';
import { message } from '../../kit.js';
import { refusalText, warningText } from '../../refusals.js';

const LUA = /\.lua$/i;

/** A name that DCS and every system can hold: the letters that are not plain give way to « _ ». */
export function plainName(name) {
  const stem = name.replace(LUA, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_ .()-]+/g, '_');
  return `${stem.replace(/^[^A-Za-z0-9_]+/, '') || 'script'}.lua`;
}

/**
 * A script that the user put before, and gives again, takes the place of the old one. One that has the name of a file of the mission takes
 * another name: nothing of the mission is lost.
 * @param {import('../../app.js').App} app
 * @param {File[]} files
 */
export async function addScripts(app, files) {
  const { store } = app, texts = await Promise.all(files.map(async file => new TextDecoder().decode(await bytesOf(file))));
  const ours = new Set(scriptsOf(store.state, loadTables()).map(({ name }) => name));
  const operations = files.map(({ name }, i) => ({ op: ours.has(plainName(name)) ? 'set_file' : 'add_file',
    input: { name: plainName(name), text: texts[i] } }));
  const result = runUnderFreeNames(store, operations);
  if (!result.ok) return message(refusalText(result.error), { kind: 'error' });
  const [warning] = result.warnings, names = operations.map(({ input }) => input.name).join(', ');
  const again = operations.every(({ op }) => op === 'set_file');
  return message(warning ? `⚠ ${warningText(warning)}` : t(again ? 'scripts.replaced' : 'scripts.added', { names, n: operations.length }),
    { kind: warning ? 'info' : 'done' });
}

/** The core says which name is free; each file can be refused for its name once. */
function runUnderFreeNames(store, operations) {
  for (let left = operations.length; ; left--) {
    const result = store.run('apply_batch', { label: 'op.addScript', operations }, 'op.addScript');
    const { index, code, params } = result.error?.params ?? {};
    if (result.ok || code !== 'NAME_TAKEN' || left < 0) return result;
    operations[index].input.name = params.free;
  }
}
