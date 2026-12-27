/** What the tests of the map need inside the page, that the page does not hand out: a mission from bytes, a terrain from bytes. */
import { openMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groupById, groups } from '../../../src/core/views.js';
import { openTerrain } from '../../../src/terrain/terrain.js';

globalThis.core = { openMiz, createStore, loadTables, groupById, groups, openTerrain };
