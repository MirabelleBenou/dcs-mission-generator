/** Small helpers to build elements. Text always enters the page as text, never as HTML. */

/**
 * @param {string} tag
 * @param {Object<string, *>} [attributes]  `onclick: fn` listens; `true` writes an empty attribute; `false`, `null` and `undefined`
 *   write nothing
 * @param {...(Node|string|null|undefined|false)} children
 * @returns {HTMLElement}
 */
export function el(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return element;
}

/** Writes the children of an element again; the button or the field that had the focus, known by its name, keeps it. */
export function rewrite(element, children) {
  const { activeElement } = document, name = element.contains(activeElement) ? activeElement.getAttribute('name') : '';
  element.replaceChildren(...children.filter(Boolean));
  if (name) element.querySelector(`[name="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
}

// Line icons on a 24 × 24 grid, one per notion: a new notion takes a new drawing, never that of another one (tests/node/ui/icons.test.js).
const ICONS = {
  back: 'M15 5l-7 7 7 7',
  assistant: 'M4 4h16v12h-9l-4 4v-4H4zM12 6.5l1.1 2.4 2.4 1.1-2.4 1.1-1.1 2.4-1.1-2.4L8.5 10l2.4-1.1z',
  blank: 'M4 5h16v14H4zM12 9v6M9 12h6',
  bridge: 'M2 16h20M5 16v4M19 16v4M3 16a9 9.5 0 0 1 18 0M7.5 16V7.8M12 16V6.5M16.5 16V7.8',
  briefing: 'M4 5h16v11H4zM8 20h8M12 16v4',
  arrows: 'M12 3l3 4H9zM12 21l3-4H9zM3 12l4-3v6zM21 12l-4-3v6z',
  building: 'M4 20V9l8-5 8 5v11zM10 20v-6h4v6',
  cap: 'M8 8h8a4.5 4.5 0 0 1 0 9H8a4.5 4.5 0 0 1 0-9zM13 5l3 3-3 3',
  centre: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 10.5a1.5 1.5 0 1 0 .01 0',
  check: 'M5 13l5 5 9-11',
  choose: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  circle: 'M12 4a8 8 0 1 0 .01 0M12 9v6M9 12h6',
  close: 'M6 6l12 12M18 6L6 18',
  column: 'M4.5 17H2V8.5A2.5 2.5 0 0 1 4.5 6h7A2.5 2.5 0 0 1 14 8.5V17H9.5M14 10h4l4 3.5V17h-1.5M15.5 17H14'
    + 'M7 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM18 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  lift: 'M3 5h15M10.5 5v3M4 8.5h9.5a5.5 5.5 0 0 1 5.5 5.5v1H9a5 5 0 0 1-5-5zM7 15v3M14 15v3M4 18.5h14M19 11l3-3',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  dice: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01',
  down: 'M6 9l6 6 6-6',
  escort: 'M5 13l7-7 7 7M5 19l7-7 7 7',
  eye: 'M2 12c3-5 6.3-7 10-7s7 2 10 7c-3 5-6.3 7-10 7s-7-2-10-7zM12 9a3 3 0 1 0 .01 0',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5',
  finish: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  flight: 'M12 3v18M12 9l9 6M12 9l-9 6M12 18l4 3M12 18l-4 3',
  folder: 'M3 7h6l2 2h10v10H3z',
  heading: 'M12 3l5 9-5-2.5L7 12zM12 3v18',
  info: 'M12 3.5a8.5 8.5 0 1 0 .01 0M12 11v5.5M12 7.5h.01',
  layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
  life: 'M12 6L3 19h18zM12 6V3l4 1.5-4 1.5M9.5 19l2.5-5 2.5 5',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3M12 14v3',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  minus: 'M6 12h12',
  north: 'M12 2l4 10-4 10-4-10zM8 12h8',
  overview: 'M3 5h18v14H3zM10 10h4v4h-4zM3 5l4 3M21 5l-4 3M3 19l4-3M21 19l-4-3',
  package: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  plus: 'M12 6v12M6 12h12',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h3',
  pan: 'M12 20V5M5.5 11.5L12 5l6.5 6.5',
  plan: 'M5 3h14v18H5zM9 14.5a1.5 1.5 0 1 0 .01 0M9 14.5V12h6V9.5M15 6.5a1.5 1.5 0 1 0 .01 0',
  radar: 'M5 4a9.2 9.2 0 0 0 12.5 12.5zM11 10.5L15.5 6M16 5.5h.01M9 15.5L6.5 21M4 21h9M18.5 2.5a5 5 0 0 1 3 3',
  several: 'M4 4h7v7H4zM4 15h7v5H4zM15 4h5v7h-5zM14 17l3 3 5-6',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  tank: 'M5.5 14.5h13a3 3 0 0 1 0 6h-13a3 3 0 0 1 0-6zM5 14.5l1.5-3.5h11l1.5 3.5M8.5 11V6.5h6V11M14.5 8H22M7 17.5h.01'
    + 'M12 17.5h.01M17 17.5h.01',
  target: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 2v5M12 17v5M2 12h5M17 12h5',
  template: 'M12 4l3 6H9zM6 14l3 6H3zM18 14l3 6h-6z',
  time: 'M12 4a8 8 0 1 0 .01 0M12 8v4l3 2',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  training: 'M12 5l10 4.5L12 14 2 9.5zM6.5 11.5V16c1.5 1.7 3.3 2.5 5.5 2.5s4-.8 5.5-2.5v-4.5M22 9.5V15',
  triggers: 'M13 3L5 14h6l-1 7 8-11h-6z',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3',
  unit: 'M12 4l6 15-6-4-6 4z',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.6-1.8M12 14v3',
  up: 'M6 15l6-6 6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  wind: 'M12 21V4M6 10l6-6 6 6',
  view3d: 'M3 7.5A3 3 0 1 1 6 12a3 3 0 1 1-3 4M13 7v10h2.5a5 5 0 0 0 0-10z',
};
const SVG = 'http://www.w3.org/2000/svg';

/** The names of icon(). */
export const iconNames = () => Object.keys(ICONS);

/** A shape of a drawing, or the drawing. @param {string} tag @param {Object<string, *>} attributes @param {...(Node|false)} children */
export function shape(tag, attributes, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children.filter(Boolean));
  return element;
}

/** An icon at the size and in the colour of the text around it. @param {string} name */
export function icon(name) {
  if (!Object.hasOwn(ICONS, name)) console.error(`no icon ${name}`);      // the tests fail; the user only sees a button without a picture
  return shape('svg', { viewBox: '0 0 24 24', class: 'mg-icon', 'aria-hidden': 'true' }, shape('path', { d: ICONS[name] ?? '' }));
}
