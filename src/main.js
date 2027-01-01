/** The page: puts the parts together. A new panel, tool, start or output is a module of src/ui and one line here. */
import { loadTables } from './core/tables.js';
import { createApp } from './ui/app.js';
import { buildAssistant } from './ui/assistant/panel.js';
import { layersOutput, missionPlanOutput, mizOutput, packageOutput, packagesOutput } from './ui/finish.js';
import { briefingOutput } from './ui/hand_over.js';
import { blankMap } from './ui/home.js';
import { followEvent } from './ui/event.js';
import { handInSection } from './ui/hand_in.js';
import { embeddedTexts, useLanguage } from './ui/i18n.js';
import { keepWork } from './ui/keep.js';
import { followDrawings } from './ui/map/drawings.js';
import { drawMission } from './ui/map/map.js';
import { followProfile } from './ui/map/profile.js';
import { buildingTool } from './ui/map/tools/building.js';
import { chooseTool } from './ui/map/tools/choose.js';
import { flightTool } from './ui/map/tools/flight.js';
import { targetTool } from './ui/map/tools/target.js';
import { supportTool } from './ui/map/tools/support.js';
import { templateTool } from './ui/map/tools/template.js';
import { unitTool } from './ui/map/tools/unit.js';
import { pageSearch } from './ui/lists.js';
import { openFile } from './ui/open.js';
import { briefingPanel } from './ui/panels/briefing.js';
import { missionPanel } from './ui/panels/mission.js';
import { createGenerator } from './ui/panels/order.js';
import { pickTarget } from './ui/panels/equipment/target.js';
import { settingsPanel } from './ui/panels/settings.js';
import { triggersPanel } from './ui/panels/triggers/panel.js';
import { sayRefusal } from './ui/refusals.js';
import { language, mapReady, onLanguage, onSymbols, onUnits, prepareMap, units } from './ui/rp.js';
import { searchBy } from './ui/rp_lists.js';
import { buildShell } from './ui/shell.js';
import { followTerrain } from './ui/terrain.js';
import { trainingOutput } from './ui/training.js';
import { useUnits } from './ui/units.js';
import { view3d } from './ui/view3d/command.js';
import { createReadyRoom } from './ui/ready_room.js';

const USUAL_THEATRE = 'Syria';
const build = globalThis.MG_BUILD;
const texts = { fr: embeddedTexts('fr'), en: embeddedTexts('en') };
const index = globalThis.MG_DATA['data/terrain/index.json'], others = Object.keys(index).filter(theatre => theatre !== USUAL_THEATRE);
const bare = Object.keys(loadTables().bareMaps.maps);
// read before anything else touches the address
const room = createReadyRoom({ location, history, fetch: (...what) => fetch(...what) });

prepareMap({ theatres: [USUAL_THEATRE, ...others], bare, texts, pictogram: build.pictogram });
searchBy(pageSearch);
mapReady().then(async () => {
  useLanguage(language(), texts[language()]);
  useUnits(units());
  const app = createApp({ sayRefusal, pickTarget });
  const terrain = followTerrain(app, { index, bare, usual: USUAL_THEATRE });
  const keeper = keepWork(app), generator = createGenerator(app, terrain);
  const event = followEvent(app, { room, keeper, generator });
  const shell = buildShell(app, {
    build,
    status: [terrain, keeper, event],
    handIn: opened => handInSection(opened, room),
    panels: [missionPanel({ keeper, generator }), triggersPanel, settingsPanel, briefingPanel],
    starts: [generator.start, blankMap, openFile(keeper)],
    tools: [chooseTool, unitTool, templateTool, buildingTool, targetTool, flightTool, supportTool],
    outputs: [mizOutput, briefingOutput, missionPlanOutput, packageOutput, layersOutput, trainingOutput, packagesOutput],
    commands: [view3d(app, point => shell.tapGround(point))],
  });
  followDrawings(app);                // first: a mission that opens is shown whole, with its drawings
  drawMission(app, shell.tapGround);
  followProfile(app);
  const assistant = buildAssistant(app, terrain), renderAll = () => [shell, assistant].forEach(part => part.render());
  onLanguage(code => {
    useLanguage(code, texts[code]);
    renderAll();
  });
  onUnits(() => {
    useUnits(units());
    renderAll();
  });
  onSymbols(shell.render);
  await keeper.start();
  shell.render();
  event.arrive();
  globalThis.missionGenerator = app;       // for the console and the tests of the page
});
