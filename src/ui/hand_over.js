/**
 * « Open in the Briefing Generator »: Mission Plan opens in another tab, says that it is ready, and is given the work file. The three
 * messages and who may send them are those of `formats/README.md` of Mission Plan, « Send a work file from another page ».
 */
import { saveWork, withoutProjection, workOf } from './finish.js';
import { el } from './dom.js';
import { t } from './i18n.js';
import { button, message, note, openWindow } from './kit.js';
import { missionPlanFrom } from './mission_plan.js';
import { titleOf } from './titles.js';

const WAIT_MS = 20000;
const [READY, WORK, RECEIVED] = ['ready', 'work', 'received'].map(what => `dcs-mission-plan-${what}`);

/** Called in the gesture of the user, or the browser opens nothing. @param {import('./app.js').App} app */
export function openInBriefing(app) {
  const { address, isNear } = missionPlanFrom(location), { origin } = new URL(address), says = stateWindow(app, address);
  if (!isNear) return says(globalThis.open(address) ? 'byHand' : 'blocked');
  let opened = null, work = null;
  const hear = async ({ source, origin: from, data }) => {
    if (!opened || source !== opened || from !== origin) return;
    if (data?.type === READY) {
      const name = titleOf(app) || t('mission.unnamed'), text = JSON.stringify(await work);
      opened.postMessage({ type: WORK, name, text }, origin);
    } else if (data?.type === RECEIVED) end(data.ok === true ? 'received' : 'refused');
  };
  const end = state => {
    clearTimeout(timer);
    // a first opening may be slow: what comes after the wait is still taken, as long as the window says that nothing came
    if (says(state) || state === 'received') globalThis.removeEventListener('message', hear);
  };
  globalThis.addEventListener('message', hear);
  const timer = setTimeout(() => end('silent'), WAIT_MS);
  opened = globalThis.open(`${address}#recevoir=bg`);
  if (!opened) return end('blocked');
  work = workOf(app);
}

const FAILED = ['blocked', 'silent', 'refused', 'byHand'];

/**
 * What happens, from the click on: the user may close it, and then hears of the end by a message.
 * @returns {(state: string) => boolean}  tells a state; true when the window is closed
 */
function stateWindow(app, address) {
  const text = el('p', { role: 'status' }), more = el('div', {});
  let isClosed = false;
  const save = button({ label: t('handOver.save'), icon: 'file', name: 'handOver.save', onClick: () => saveWork(app) });
  save.hidden = true;
  const { close } = openWindow({ title: t('handOver.open'), body: [text, more], onClose: () => { isClosed = true; },
    actions: [save, button({ label: t('kit.close'), onClick: () => close() })] });
  const says = state => {
    const hasFailed = FAILED.includes(state);
    text.textContent = t(`handOver.${state}`);
    save.hidden = !hasFailed;
    more.replaceChildren(...(hasFailed ? [note(t('handOver.byFile')), state === 'blocked' && linkTo(address)].filter(Boolean)
      : [note(t(state === 'received' ? 'handOver.asks' : 'handOver.wait'))]));
    if (isClosed && hasFailed) message(`${text.textContent} ${t('handOver.elsewhere')}`);
    else if (isClosed) message(text.textContent, { kind: 'done' });
    return isClosed;
  };
  says('opening');
  return says;
}

const linkTo = address => el('p', {}, el('a', { href: address, target: '_blank', rel: 'noopener' }, t('handOver.link')));

/** For the tab of the briefing. @param {import('./app.js').App} app */
export function handOverButton(app) {
  const missing = withoutProjection(app);
  if (missing) return null;
  return el('div', { class: 'mg-row' }, button({ label: t('handOver.open'), icon: 'plan', name: 'handOver',
    onClick: () => openInBriefing(app) }));
}

/** @type {import('./finish.js').Output} */
export const briefingOutput = { id: 'briefing', icon: 'briefing', missing: withoutProjection, run: openInBriefing };
