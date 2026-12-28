/** The question of the arrival: the page was opened for a planned session, and there is something in progress already. */
import { inMissionPlan } from '../../ready-room/address.js';
import { arrivalAt } from '../../ready-room/arrival.js';
import { el } from '../dom.js';
import { mizOutput } from '../finish.js';
import { t } from '../i18n.js';
import { button, card, note, openWindow } from '../kit.js';
import { theatreName } from '../rp.js';
import { titleOf } from '../titles.js';
import { dayText, depositText, eventText, mapText } from './words.js';

const nameOf = app => titleOf(app) || t('mission.unnamed');
/** In a tab of its own: what is here stays here. @param {string} id  of the deposit */
export const openInMissionPlan = id => open(inMissionPlan(id), '_blank', 'noopener');

/**
 * @param {import('../app.js').App} app
 * @param {import('../keep.js').Keeper} keeper
 * @param {import('../../ready-room/context.js').Context} context
 * @returns {Promise<{ choice: 'fill'|'attach'|'resume'|null, work?: import('../keep.js').Kept }>}  null: the open work stays as it is, and
 *   is for nothing yet
 */
export async function askArrival(app, keeper, context) {
  const { event, myWork } = context, open = app.store && { event: app.store.state.meta.event ?? null };
  const { choices, resumed } = arrivalAt(event, { open, kept: keeper.works().filter(({ id }) => id !== app.work?.id), myWork });
  if (!choices.length) return { choice: 'fill' };
  const choice = await chosen(app, { choices, resumed, context });
  if (choice !== 'new') return { choice, work: resumed };
  if (!app.store) return { choice: 'fill' };
  if (!await savedFirst(app) || !await keeper.mayLeave()) return { choice: null };
  app.closeMission();
  return { choice: 'fill' };
}

function chosen(app, { choices, resumed, context }) {
  const { event, myWork, theatre } = context;
  return new Promise(resolve => {
    const answer = choice => {
      resolve(choice);
      close();
    };
    const isElsewhere = app.store && theatre && app.store.state.theatre !== theatre;
    const cards = {
      missionPlan: () => card({ icon: 'briefing', name: 'arrival.missionPlan', title: t('arrival.missionPlan'),
        text: t('arrival.missionPlan.text', { what: depositText(myWork) }),
        onClick: () => openInMissionPlan(myWork.id) }),
      resume: () => card({ icon: 'file', name: 'arrival.resume', title: t('arrival.resume'),
        text: t('arrival.resume.text', { name: resumed.title || t('mission.unnamed'), day: dayText(resumed.savedAt) }),
        onClick: () => answer('resume') }),
      attach: () => card({ icon: 'check', name: 'arrival.attach', title: t('arrival.attach'),
        text: [t('arrival.attach.text', { name: nameOf(app) }), isElsewhere && t('arrival.attach.map',
          { here: theatreName(app.store.state.theatre), there: mapText(context) })].filter(Boolean).join(' '),
        onClick: () => answer('attach') }),
      new: () => card({ icon: 'plus', name: 'arrival.new', title: t('arrival.new'),
        text: app.store ? t('arrival.new.text', { name: nameOf(app) }) : t('arrival.new.nothing'), onClick: () => answer('new') }),
    };
    const { close } = openWindow({ title: t('arrival.title'), onClose: () => resolve(null), body: [el('p', {}, ...eventText(event)),
      el('div', { class: 'mg-cards mg-cards-wide' }, ...choices.map(choice => cards[choice]()))] });
  });
}

/** The work in progress stays on the device, among the last ones; a file keeps it for good. @returns {Promise<boolean>} may one go on? */
function savedFirst(app) {
  return new Promise(resolve => {
    const goOn = () => {
      resolve(true);
      close();
    };
    const { close } = openWindow({ title: t('arrival.save', { name: nameOf(app) }), onClose: () => resolve(false),
      body: [note(t('arrival.save.text'))], actions: [
        button({ label: t('arrival.save.no'), name: 'arrival.noSave', onClick: goOn }),
        button({ label: t('arrival.save.yes'), name: 'arrival.save', icon: 'finish', primary: true, onClick: async () => {
          await mizOutput.run(app);
          goOn();
        } })] });
  });
}
