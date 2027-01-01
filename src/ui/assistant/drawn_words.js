/**
 * What a draw has put, for somebody who decides on it: who flies and from where, what they will face, site by site. The short lines say
 * it; the long ones hold everything that stands there. No DOM.
 */
import { rangeOf } from '../../core/budget.js';
import { groupById, groups } from '../../core/views.js';
import { loadTables } from '../../core/tables.js';
import { siteOf } from '../../engine/clean.js';
import { isDrawn, lastForm, redrawnIn, settingOf } from '../panels/asked.js';
import { roleFor } from '../panels/cast.js';
import { countText } from '../panels/counted.js';
import { baseTitle, typeName } from '../names.js';
import { groupTitle, objectiveOf, templateName } from '../titles.js';
import { hasText, t } from '../i18n.js';
import { composition, listText } from '../words.js';
import { baseNameOf, roleInDraw } from './summary.js';
import { fromBase, titled } from './wording.js';
import { kindOfSlot } from '../../engine/names.js';

const says = (name, params) => t(`assistant.says.${name}`, params);
const said = (label, detail) => ({ label, detail });
/** What stands around the objective is its defence; a column or a patrol goes its own way. */
const AROUND = ['objective', 'airDefence', 'close'];

/**
 * @param {{ base: object, state: object }} draft @param {{ tables: object }} env
 * @returns {{ short: import('./wording.js').Line[], long: import('./wording.js').Line[] }}
 */
export function drawnWords({ base, state }, env) {
  const form = lastForm(state), column = form?.column?.groupId, objective = objectiveOf(state)?.ref;
  const isOfDraw = (group) => isDrawn(group) || group.id === column, all = groups(state).filter(isOfDraw);
  const isNew = (group) => groupById(base, group.id)?.units !== group.units;
  const flights = all.filter(({ meta }) => meta.role === 'flight').sort((a, b) => Number(!a.players) - Number(!b.players));
  const others = all.filter((group) => !flights.includes(group)), isOurs = ({ side }) => side === form.side;
  const ours = sitesOf(others.filter(isOurs)), foes = sitesOf(others.filter((group) => !isOurs(group)));
  const fresh = all.filter((group) => isNew(group) && (group.id === column || redrawnIn(state)(group)));
  // what somebody touched or locked outlives a draw: when it goes away, it was taken away, and it has a name
  const left = groups(base).filter((group) => isDrawn(group) && !groupById(state, group.id)), isFree = redrawnIn(base);
  const former = left.filter(isFree), own = left.filter((group) => !isFree(group)), count = countText(fresh);
  const level = says('enemy', { level: t(`level.${form.difficulty}`).toLowerCase() });
  const textOf = (group) => flightText(state, group, { form, isThere: Boolean(groupById(base, group.id)), ...env });
  const isAbout = (site) => site.some(({ id }) => objective?.kind === 'group' && objective.id === id);
  return {
    short: [
      ...flights.map((group) => said(says('flights'), textOf(group))),
      ...ours.map((site) => said(t('list.role.friendly'), siteName(site))),
      ...foesText(state, foes, isAbout).map((text) => said(level, text)),
      ...own.map((group) => said(t('op.delete'), titled(groupTitle(group), composition(group)))),
      former.length > 0 && said(null, says('redrawn', { count: countText(former) || t('count.groups', { n: former.length }) })),
    ].filter(Boolean),
    long: [...[...foes, ...ours].map((site) => said(siteName(site), madeOf(site))).filter(({ label, detail }) => label !== detail),
      count && said(null, t('order.placed', { count }))].filter(Boolean),
  };
}

/** Groups that were put together are one site, its main one first. */
function sitesOf(some) {
  const sites = new Map();
  for (const group of some) sites.set(siteOf(group), [...(sites.get(siteOf(group)) ?? []), group]);
  return [...sites.values()].map((site) => site.sort((a, b) => Number(Boolean(a.meta.set)) - Number(Boolean(b.meta.set))));
}

/** By the template that it comes from, or else by what it is there for: never by the code that the draw names its groups with. */
function siteName([main]) {
  const { category, meta: { template, role } } = main, own = template && templateName(template);
  if (own || ['plane', 'helicopter', 'ship'].includes(category)) return own || composition(main);
  return hasText(`list.role.${role}`) ? t(`list.role.${role}`) : groupTitle(main);
}
/** « 4 × T-55, 1 × Ural-375 », whatever the groups that they are in. */
const madeOf = (site) => [...new Map(site.map((group) => [group.category, site.filter(({ category }) => category === group.category)]))]
  .map(([category, some]) => composition({ category, units: some.flatMap(({ units }) => units) })).join(', ');

/** « 4 × OH-58D, attaque, de Minakh ». */
function flightText(state, group, { form, isThere, tables }) {
  const card = form.flights.find(({ placed }) => placed === group.id);
  const role = roleInDraw(state, group, card && roleFor(card, settingOf(state, form), tables));
  const from = baseNameOf(state, tables, group);
  return [composition(group), role && t(`order.role.${role}.short`), from && fromBase(baseTitle(from)),
    !group.players && t('order.crew.ai'), isThere && says('there')].filter(Boolean).join(', ');
}

/** The objective with all that defends it, then the others one by one. */
function foesText(state, sites, isAbout) {
  const around = sites.filter(([{ meta }]) => AROUND.includes(meta.role)), goal = objectiveOf(state);
  const arms = armsOf([...around, ...sites.filter((site) => isAbout(site) && !around.includes(site))].flat());
  // without an objective there is nothing to defend: each site is said for itself
  const rest = goal ? sites.filter((site) => !isAbout(site) && !(around.includes(site) && armsOf(site).n)) : sites;
  const first = goal && [goal.title, arms.n ? says('defended', { n: arms.n, arms: listText(arms.names) }) : says('undefended')].join(', ');
  return [first, ...rest.map((site) => {
    const own = armsOf(site), [{ meta }] = site;
    if (meta.role === 'fighters') return says('fighters', { made: madeOf(site) });
    // whoever makes the mission is told which column is not the one to stop
    const what = kindOfSlot(meta.slot ?? '') === 'decoy' ? says('decoy', { what: siteName(site) }) : siteName(site);
    return own.n ? says('with', { what, arms: listText(own.names) }) : what;
  })].filter(Boolean);
}

/** What fires at who flies, and how many of each: « 2 × ZSU-23-4 Shilka ». */
function armsOf(some) {
  const tables = loadTables(), count = new Map();
  const isArm = (type) => ['sam', 'aaa'].includes(tables.vehicles.types[type]?.family) && rangeOf([{ type }], tables) > 0;
  const types = some.filter(({ category }) => category === 'vehicle').flatMap(({ units }) => units.map(({ type }) => type)).filter(isArm);
  types.forEach((type) => count.set(type, (count.get(type) ?? 0) + 1));
  return { n: types.length, names: [...count].map(([type, n]) => `${n} × ${typeName(tables, 'vehicle', type)}`) };
}
