/** The tab "Mission": the home page, the order of the generator, the list, or the chosen thing. */
import { homePage } from '../home.js';
import { groupOfRef } from '../titles.js';
import { groupPanel } from './group.js';
import { missionList } from './list.js';
import { targetPanel } from './target.js';

/**
 * @param {{ keeper: import('../keep.js').Keeper, generator: import('./order.js').Generator }} parts
 * @returns {import('../shell.js').Panel}
 */
export function missionPanel({ keeper, generator }) {
  const search = { text: '' };
  const leave = async app => {
    if (await keeper.mayLeave()) app.closeMission();
  };
  const shown = app => {
    if (generator.isOpen) return 'order';
    const chosen = app.session?.selection.get();
    if (!chosen) return app.store ? 'list' : 'home';
    if (groupOfRef(app.store.state, chosen)) return 'group';
    return chosen.kind === 'target' ? 'target' : 'list';
  };
  const views = {
    home: (app, page) => homePage(app, page, keeper),
    order: app => generator.render(app),
    list: app => missionList(app, { search, generator, onClose: () => leave(app) }),
    group: app => groupPanel(app),
    target: app => targetPanel(app),
  };
  return {
    id: 'mission',
    icon: 'list',
    shows: app => `${shown(app)} ${app.work?.id ?? ''} ${shown(app) === 'group' ? groupOfRef(app.store.state, app.session.selection.get()).id : ''}`,
    render: (app, page) => views[shown(app)](app, page),
    foot: app => (generator.isOpen ? generator.foot(app) : null),
  };
}
