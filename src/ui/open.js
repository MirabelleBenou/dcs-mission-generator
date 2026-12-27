/** Opening a .miz: read here, on the device; nothing changes in the file. */
import { openMiz } from '../core/miz.js';
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';
import { groups } from '../core/views.js';
import { bytesOf, chooseFile } from './files.js';
import { t } from './i18n.js';
import { message } from './kit.js';
import { sayRefusal } from './refusals.js';
import { knowsTheatre } from './rp.js';

/**
 * The start "Open a .miz", also behind the button of the bar.
 * @param {import('./keep.js').Keeper} keeper
 * @returns {import('./home.js').Start}
 */
export const openFile = keeper => ({
  id: 'open',
  icon: 'folder',
  run: app => chooseFile('.miz', async file => {
    if (!app.store || await keeper.mayLeave()) await openMission(app, file);
  }),
});

async function openMission(app, file) {
  message(t('open.reading'));
  const bytes = await bytesOf(file);
  try {
    const state = await openMiz(bytes);
    if (!knowsTheatre(state.theatre)) return sayRefusal({ code: 'THEATRE_WITHOUT_MAP', params: { theatre: state.theatre } });
    app.openMission(createStore(state, { terrain: app.terrain, tables: loadTables() }), { fileName: file.name.replace(/\.miz$/i, '') });
    message(t('open.done', { n: groups(state).length }), { kind: 'done' });
  } catch (error) {
    if (typeof error.code !== 'string') throw error;
    // a file cut short has lost the end, where an archive says what it holds; its first letters still say that it was one
    sayRefusal(error.code === 'NOT_A_ZIP' && isCutArchive(bytes) ? { code: 'DAMAGED', params: {} } : error);
  }
}

const isCutArchive = ([first, second]) => first === 0x50 && second === 0x4b;                      // « PK »
