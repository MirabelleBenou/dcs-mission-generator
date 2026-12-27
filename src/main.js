/** The page: puts the parts together. A new panel, tool, start or output is a module of src/ui and one line here. */
import { createApp } from './ui/app.js';
import { blankMap } from './ui/home.js';
import { embeddedTexts, useLanguage } from './ui/i18n.js';
import { drawMission } from './ui/map/map.js';
import { buildingTool } from './ui/map/tools/building.js';
import { chooseTool } from './ui/map/tools/choose.js';
import { flightTool } from './ui/map/tools/flight.js';
import { targetTool } from './ui/map/tools/target.js';
import { templateTool } from './ui/map/tools/template.js';
import { unitTool } from './ui/map/tools/unit.js';
import { briefingPanel, missionPanel, settingsPanel, triggersPanel } from './ui/panels.js';
import { sayRefusal } from './ui/refusals.js';
import { language, mapReady, onLanguage, prepareMap } from './ui/rp.js';
import { buildShell } from './ui/shell.js';

const NEXT = 'MG-V0.1.0';
const build = globalThis.MG_BUILD;
const texts = { fr: embeddedTexts('fr'), en: embeddedTexts('en') };

const page = {
  build,
  panels: [missionPanel, triggersPanel, settingsPanel, briefingPanel],
  starts: [{ id: 'generate', icon: 'dice', version: NEXT }, blankMap, { id: 'open', icon: 'folder', version: NEXT }],
  tools: [chooseTool, unitTool, templateTool, buildingTool, targetTool, flightTool],
  outputs: [
    { id: 'miz', icon: 'file', version: NEXT },
    { id: 'missionPlan', icon: 'briefing', version: NEXT },
    { id: 'packages', icon: 'package', version: NEXT },
    { id: 'layers', icon: 'layers', version: NEXT },
  ],
};

prepareMap({ theatres: ['Syria'], texts, pictogram: build.pictogram });
mapReady().then(() => {
  const app = createApp({ sayRefusal });
  useLanguage(language(), texts[language()]);
  const shell = buildShell(app, page);
  drawMission(app);
  onLanguage(code => {
    useLanguage(code, texts[code]);
    shell.render();
  });
  globalThis.missionGenerator = app;       // for the console and the tests of the page
});
