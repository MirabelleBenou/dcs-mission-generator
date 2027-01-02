/**
 * The options of a tool on one line, from 1024 px on. What has no room gives way: the sentence first, which the tooltip of the name then
 * says, the pictures of the buttons that have a word next, and the buttons after them, the last first, under « … »: the main one stays,
 * and so does one with `mg-stays`. When even that is not enough, the line wraps as on a phone.
 */
import { el } from './dom.js';
import { t } from './i18n.js';
import { button } from './kit.js';

const WIDE = '(min-width: 1024px)';

/** Another theme brings another font, now or once it is read: the line that is shown is fitted again, though the bar kept its width. */
let shown = null;
const again = () => shown?.isConnected && fitOnOneLine(shown);
const sizes = new ResizeObserver(again), themes = new MutationObserver(again);

function follow(line) {
  if (line === shown) return;
  shown = line;
  sizes.disconnect();
  sizes.observe(line.querySelector('.mg-tool-name') ?? line.firstElementChild ?? line);       // these stay in the line whatever happens
  for (const element of [document.documentElement, document.body]) themes.observe(element, { attributeFilter: ['data-theme'] });
}

/** @param {HTMLElement | null} line  `.mg-tool-options`; what an earlier call moved is put back first */
export function fitOnOneLine(line) {
  if (!line || line.hidden) return;
  follow(line);
  const old = line.querySelector('.mg-tool-more');
  if (old) old.replaceWith(...old.querySelector('.mg-tool-menu').children);
  line.classList.remove('mg-one-line', 'mg-no-text', 'mg-no-icons');
  if (!matchMedia(WIDE).matches) return;
  line.classList.add('mg-one-line');
  const isTooLong = () => line.scrollWidth > line.clientWidth;
  if (!isTooLong()) return;
  line.classList.add('mg-no-text');
  const [name, text] = ['.mg-tool-name', '.mg-tool-text'].map(one => line.querySelector(`:scope > ${one}`));
  if (name && text) name.title = text.textContent;
  if (!isTooLong()) return;
  line.classList.add('mg-no-icons');
  if (!isTooLong()) return;
  const isLast = child => child.matches('.mg-counter, .mg-button:not([aria-pressed=true], .mg-primary, .mg-stays)');
  const last = [...line.children].filter(isLast), menu = menuOf();
  line.append(menu.element);
  while (isTooLong() && last.length) menu.list.prepend(last.pop());
  if (!isTooLong() && menu.list.children.length) return;
  menu.element.replaceWith(...menu.list.children);
  line.classList.remove('mg-one-line', 'mg-no-text', 'mg-no-icons');
}

function menuOf() {
  const list = el('div', { class: 'mg-tool-menu', hidden: true });
  const open = isOpen => {
    list.hidden = !isOpen;
    more.setAttribute('aria-expanded', String(isOpen));
  };
  const more = button({ label: t('tools.more'), icon: 'more', iconOnly: true, name: 'tools.more', onClick: () => {
    open(list.hidden);
    if (!list.hidden) (list.querySelector('button:not(:disabled)') ?? more).focus();
  } });
  more.setAttribute('aria-expanded', 'false');
  const element = el('span', { class: 'mg-tool-more', onkeydown: event => {
    if (event.key !== 'Escape' || list.hidden) return;
    event.stopPropagation();                                   // one step at a time: the thing in hand stays
    open(false);
    more.focus();
  }, onfocusout: ({ relatedTarget }) => {
    if (relatedTarget && !element.contains(relatedTarget)) open(false);
  } }, more, list);
  return { element, list };
}
