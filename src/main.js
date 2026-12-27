/** The page: puts the parts together. A new panel, tool, start or output is a module of src/ui and one line here. */
import { createApp } from './ui/app.js';
import { layersOutput, missionPlanOutput, mizOutput, packagesOutput } from './ui/finish.js';
import { blankMap } from './ui/home.js';
import { embeddedTexts, useLanguage } from './ui/i18n.js';
import { keepWork } from './ui/keep.js';
import { openFile } from './ui/open.js';
import { briefingPanel } from './ui/panels/briefing.js';
import { missionPanel } from './ui/panels/mission.js';
import { createGenerator } from './ui/panels/order.js';
import { settingsPanel } from './ui/panels/settings.js';
import { triggersPanel } from './ui/panels/triggers.js';
import { sayRefusal } from './ui/refusals.js';
import { language, mapReady, onLanguage, prepareMap } from './ui/rp.js';
import { buildShell } from './ui/shell.js';
import { followTerrain } from './ui/terrain.js';

const NEXT = 'MG-V0.1.0';
const USUAL_THEATRE = 'Syria';
const build = globalThis.MG_BUILD;
const texts = { fr: embeddedTexts('fr'), en: embeddedTexts('en') };

prepareMap({ theatres: [USUAL_THEATRE], texts, pictogram: build.pictogram });
mapReady().then(async () => {
  useLanguage(language(), texts[language()]);
  const app = createApp({ sayRefusal });
  const keeper = keepWork(app), generator = createGenerator(app);
  const terrain = followTerrain(app, { index: globalThis.MG_DATA['data/terrain/index.json'], usual: USUAL_THEATRE });
  const shell = buildShell(app, {
    build,
    status: [terrain, keeper],
    panels: [missionPanel({ keeper, generator }), triggersPanel, settingsPanel, briefingPanel],
    starts: [generator.start, blankMap, openFile(keeper)],
    tools: ['choose', 'unit', 'template', 'building', 'target', 'flight'].map(id => ({ id, icon: id, version: NEXT })),
    outputs: [mizOutput, missionPlanOutput, packagesOutput, layersOutput],
  });
  onLanguage(code => {
    useLanguage(code, texts[code]);
    shell.render();
  });
  await keeper.start();
  shell.render();
  globalThis.missionGenerator = app;       // for the console and the tests of the page
});
