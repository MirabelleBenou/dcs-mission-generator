/** Writes the files that tests/browser opens in Mission Plan and in Mission Map: `node tests/node/export/write_files.js <folder>`. */
import fs from 'node:fs';
import path from 'node:path';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackage, exportPackages } from '../../../src/export/packages.js';
import { exportWork } from '../../../src/export/work.js';
import { saveMiz } from '../../../src/core/miz.js';
import { GOAL, Mission, ROUTE, strike } from './missions.js';

const [, , folder] = process.argv;
const options = { seed: 'files for the browser', createdAt: '2026-01-02T03:04:05.000Z' };

function write(name, file) {
  fs.writeFileSync(path.join(folder, name), JSON.stringify(file, null, 1));
}

for (const intel of ['known', 'exact', 'none']) {
  const { state } = strike();
  write(`work_${intel}.json`, exportWork(state, { ...options, intel }).file);
  write(`layers_${intel}.json`, exportLayers(state, { ...options, intel }).file);
  for (const { flight, file } of exportPackages(state, { ...options, intel }).files) write(`package_${intel}_${flight}.json`, file);
}

write('package_all.json', exportPackage(strike().state, options).file);

const bridge = new Mission({ title: 'COLD HARBOUR' });
bridge.target({ kind: 'bridge', ...GOAL, headingDeg: 160, lengthM: 95 });
bridge.vehicles('red', { x: GOAL.x + 900, y: GOAL.y }, ['ZU-23 Emplacement'], { meta: { role: 'airDefence' } });
write('work_no_flight.json', exportWork(bridge.state, { ...options, side: 'blue', lang: 'en' }).file);

// Where the flights of the strike go, in the metres of the map, to compare with what Mission Plan reads.
write('route.json', ROUTE);
// A mission without a flight, for HQ to put them in.
const host = new Mission();
host.vehicles('blue', { x: 100000, y: 60000 }, ['M-60']);
fs.writeFileSync(path.join(folder, 'host.miz'), await saveMiz(host.state));
