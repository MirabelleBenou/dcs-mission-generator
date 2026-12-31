/**
 * What the DCS editor wrote in real missions, against what we write for the same thing: each task is taken away, put back from what we had
 * read of it, and compared key by key. The missions are not in this repository (MG_PRIVATE_MISSIONS); nothing they contain may show, not
 * even in a failure.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { get, isTable, list, toJS } from '../../../src/core/lua.js';
import { deedOf, entriesOf } from '../../../src/core/entries.js';
import { JOBS, entryView, jobOf } from '../../../src/core/jobs.js';
import { radiosOf, settingsOf } from '../../../src/core/equipment.js';
import { stockView } from '../../../src/core/stocks.js';
import { isAircraft, isPlayer } from '../../../src/core/kinds.js';
import { openMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { indexOf } from '../../../src/core/walk.js';
import { tables } from './helpers.js';

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';
const files = folder ? fs.readdirSync(folder).filter((name) => name.endsWith('.miz')) : [];
const states = async () => Promise.all(files.map(async (name) => openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name))))));
const groupsOf = (state) => indexOf(state.docs.mission.root).all.filter(({ category }) => category !== 'static');
const pointsOf = (table) => list(get(table, 'route', 'points'));

/** What we write and older missions lack: the editor fills it in when the panel of the task is opened. */
const FILLED_IN = {
  orbit: ['altitudeEdited', 'speedEdited'],
  fac: ['designation', 'datalink', 'number', 'callname', 'frequency', 'modulation'],
  tacan: ['unitId'],
  switchWaypoint: ['fromWaypointIndex'],
};
/** Real missions hold these tasks: the others were read in the files of the DCS editor, and are still to be seen. */
const SEEN = ['orbit', 'hold', 'cap', 'cas', 'sead', 'tanker', 'awacs', 'fac', 'icls', 'setFrequency',
  'tacan', 'switchWaypoint', 'engageGroup'];
/** An orbit between two points at the last one, a target that is gone, something after what never ends: the author may, and we say no. */
const REFUSED = ['FEW_POINTS', 'NOT_FOUND', 'NEVER_REACHED'];

const keysOf = (value, at = '') =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, inside]) => keysOf(inside, `${at}.${/^\d+$/.test(key) ? '#' : key}`))
    : [`${at.slice(1)}: ${typeof value}`];

test('a task that is written again from what we read of it has the form that the DCS editor gave it', { skip }, async (t) => {
  const seen = {},
    wrong = [];
  for (const state of await states()) {
    for (const { table, category } of groupsOf(state)) {
      const groupId = get(table, 'groupId'),
        onRoute = pointsOf(table).flatMap((point, index) => entriesOf(point).map((entry, taskIndex) => ({ entry, index, taskIndex }))),
        started = isTable(get(table, 'tasks')) ? list(get(table, 'tasks')).map((entry) => ({ entry, index: 0 })) : [];
      for (const { entry, index, taskIndex } of [...onRoute, ...started]) {
        const job = jobOf(entry, category);
        if (!job) continue;
        const { params } = entryView(entry, category),
          store = createStore(state, { terrain: null, tables });
        if (taskIndex !== undefined) assert.ok(store.run('remove_task', { groupId, index, taskIndex }).ok);
        const place = taskIndex === undefined ? {} : { position: taskIndex },
          put = store.run('add_task', { groupId, index, task: job, ...(Object.keys(params).length && { params }), ...place });
        seen[job] ??= { again: 0, refused: 0 };
        if (!put.ok) {
          seen[job].refused++;
          if (!REFUSED.includes(put.error.code)) wrong.push(`${job}: ${put.error.code} ${put.error.params.field ?? ''}`);
          continue;
        }
        seen[job].again++;
        const written = entriesOf(pointsOf(indexOf(store.state.docs.mission.root).groups.get(groupId).table)[index])[put.taskIndex],
          [theirs, ours] = [entry, written].map((one) => keysOf(toJS(deedOf(one).params)));
        for (const key of theirs) if (!ours.includes(key)) wrong.push(`${job}: we lack ${key}`);
        const more = ours.filter((key) => !theirs.includes(key) && !(FILLED_IN[job] ?? []).includes(key.split(':')[0]));
        wrong.push(...more.map((key) => `${job}: we add ${key}`));
      }
    }
  }
  assert.deepEqual([...new Set(wrong)], []);
  assert.deepEqual(Object.keys(seen).sort(), [...SEEN].sort());
  for (const [job, { again, refused }] of Object.entries(seen)) t.diagnostic(`${job}: ${again} written again, ${refused} refused`);
  t.diagnostic(
    `never seen: ${Object.keys(JOBS)
      .filter((job) => !seen[job])
      .join(', ')}`,
  );
});

/** What is kept and shown by its DCS name, and that no operation writes. */
const KEPT = ['EPLRS', 'EWR', 'ActivateICLS', 'SetImmortal', 'SetInvisible', 'Option 21'];

test('everything that a real group is told is read, or shown under its DCS name', { skip }, async () => {
  const kept = new Set();
  for (const state of await states()) {
    for (const { table, category } of groupsOf(state)) {
      for (const entry of pointsOf(table).flatMap(entriesOf)) {
        const { task, option, dcs } = entryView(entry, category);
        if (!task && !option) kept.add(dcs);
      }
    }
  }
  assert.deepEqual(
    [...kept].filter((name) => !KEPT.includes(name)),
    [],
  );
});

test('an option that changes leaves every other task of the flight to the byte', { skip }, async () => {
  for (const state of await states()) {
    const flights = groupsOf(state).filter(({ table, category }) => category === 'plane' && entriesOf(pointsOf(table)[0]).length > 3);
    for (const { table } of flights.slice(0, 40)) {
      const groupId = get(table, 'groupId'),
        store = createStore(state, { terrain: null, tables });
      const done = store.run('set_ai_option', { groupId, option: 'rtbOnBingo', value: 'no' });
      assert.ok(done.ok);
      const after = entriesOf(pointsOf(indexOf(store.state.docs.mission.root).groups.get(groupId).table)[0]);
      // a table that nobody touched is the same object, and keeps its text
      const lost = entriesOf(pointsOf(table)[0]).filter((entry) => !after.includes(entry));
      assert.ok(lost.length <= 1, `${lost.length} tasks changed`);
    }
  }
});

/** Yes or no in the first versions of the module, a choice of three since. */
const CHANGED_SORT = ['UseReferenceAircraft'];

test(
  'the radios and the settings of real aircraft are those of our tables, and one that we do not know can be changed',
  { skip },
  async (t) => {
    const strange = new Set(),
      unknown = new Set();
    for (const state of await states()) {
      const store = createStore(state, { terrain: null, tables });
      for (const { table } of groupsOf(state).filter(({ category }) => isAircraft(category))) {
        for (const unit of list(get(table, 'units'))) {
          const type = get(unit, 'type'),
            has = (field) => (isTable(get(unit, field)) ? toJS(get(unit, field)) : {}),
            settings = new Map(settingsOf(tables, type).map(({ id, usual }) => [id, usual]));
          if (!tables.aircraft.types[type]) continue;
          if (Object.keys(has('Radio')).length > radiosOf(tables, type).length) strange.add(`${type}: more radios than we know`);
          if (isTable(get(unit, 'Radio')) && !isPlayer(get(unit, 'skill'))) strange.add(`${type}: radios without a player`);
          for (const [id, value] of Object.entries(has('AddPropAircraft'))) {
            if (settings.has(id) && typeof value !== typeof settings.get(id) && !CHANGED_SORT.includes(id))
              strange.add(`${type}: ${id} is a ${typeof value}`);
            if (settings.has(id) || unknown.has(`${type} ${id}`)) continue;
            unknown.add(`${type} ${id}`);
            const same = store.run('set_aircraft_options', { unitIds: [get(unit, 'unitId')], options: { [id]: value } });
            assert.ok(same.ok, `${type}: ${same.error?.code}`);
          }
        }
      }
    }
    assert.deepEqual([...strange], []);
    t.diagnostic(`${unknown.size} settings that our tables do not know`);
  },
);

test('the stocks of real airfields are read, open to those who come during the game or not', { skip }, async () => {
  const airports = (await states()).map(({ docs }) => get(docs.warehouses.root, 'airports'));
  const views = airports.flatMap((table) => table.keys.map((id) => get(table, id)).filter(isTable)).map(stockView);
  for (const open of [true, false]) assert.ok(views.some(({ dynamicSpawn }) => dynamicSpawn === open));
});
