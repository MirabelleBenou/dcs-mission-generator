/** The tab "Mission": the home page, the order of the generator, the list, or the chosen thing. */
import { homePage } from '../home.js';
import { mode } from '../rp.js';
import { groupOfRef } from '../titles.js';
import { groupPanel } from './group.js';
import { isLifeOpen, lifeFoot, lifePanel } from './life.js';
import { isSeveral } from '../several.js';
import { missionList } from './list.js';
import { severalPanel } from './several.js';
import { targetPanel } from './target.js';

/**
 * @param {{ keeper: import('../keep.js').Keeper, generator: import('./order.js').Generator }} parts
 * @returns {import('../shell.js').Panel}
 */
export function missionPanel({ keeper, generator }) {
  const search = { text: '' }, unfolded = new Set();
  const leave = async app => {
    if (await keeper.mayLeave()) app.closeMission();
  };
  /** Beside the map in read mode, the list stays and a card on the map says what is chosen: « Modifier… » brings its settings. */
  const besideCard = () => mode() !== 'edit' && matchMedia('(min-width: 1024px)').matches;
  const shown = app => {
    if (generator.isOpen) return 'order';
    const chosen = app.session?.selection.get();
    if (!app.store) return 'home';
    if (isLifeOpen(app)) return 'life';
    if (isSeveral(app.session)) return 'several';
    if (!chosen || besideCard()) return 'list';
    if (groupOfRef(app.store.state, chosen)) return 'group';
    return chosen.kind === 'target' ? 'target' : 'list';
  };
  const views = {
    home: (app, page) => homePage(app, page, keeper),
    order: app => generator.render(app),
    life: app => lifePanel(app),
    list: app => missionList(app, { search, unfolded, generator, onClose: () => leave(app) }),
    several: app => severalPanel(app, { search, unfolded }),
    group: app => groupPanel(app, generator),
    target: app => targetPanel(app),
  };
  return {
    id: 'mission',
    icon: 'list',
    shows: app => `${shown(app)} ${app.work?.id ?? ''} ${generator.draws} ${shown(app) === 'group'
      ? groupOfRef(app.store.state, app.session.selection.get()).id : ''}`,
    render: (app, page) => views[shown(app)](app, page),
    foot: app => (generator.isOpen ? generator.foot(app) : isLifeOpen(app) ? lifeFoot(app) : null),
  };
}
