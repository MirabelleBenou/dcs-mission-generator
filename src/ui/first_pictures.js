/**
 * The pictures of « First mission »: our own screens, reduced to a few strokes. They have no word, so that they serve in every language,
 * and take the colours of the theme by their classes: `edge` a frame, `line` a line of text, `full` the full button or what is chosen,
 * `red` and `blue` the sides, `hand` the finger.
 */
const SVG = 'http://www.w3.org/2000/svg';

const box = (x, y, width, height, look = 'edge') => ['rect', { x, y, width, height, rx: 3, class: look }];
const line = (x, y, width, look = 'line') => ['path', { d: `M${x} ${y}h${width}`, class: look }];
const path = (d, look = 'edge') => ['path', { d, class: look }];
/** A finger that touches a place: a ring around it. */
const touch = (x, y) => [['circle', { cx: x, cy: y, r: 9, class: 'hand' }], ['circle', { cx: x, cy: y, r: 3, class: 'full' }]];
const screen = box(1, 1, 198, 118);
/** The panel at the left, the map at the right. */
const page = [screen, path('M84 1v118')];

const PICTURES = {
  start: [...page, line(12, 14, 40, 'title'), box(12, 26, 60, 22, 'chosen'), line(20, 34, 30), line(20, 41, 42),
    box(12, 54, 60, 22), line(20, 62, 34), line(20, 69, 26), box(12, 82, 60, 22), line(20, 90, 26), line(20, 97, 38),
    path('M100 92c18-26 34-8 50-30s28-20 38-34', 'faint'), path('M104 24c20 10 24 34 50 40s22 26 30 44', 'faint'), ...touch(62, 37)],
  ask: [...page, line(12, 14, 34, 'title'), ...[0, 1, 2, 3].map(i => box(12 + i * 16, 24, 13, 13, i ? 'edge' : 'chosen')),
    line(12, 50, 22), box(12, 55, 60, 11), line(12, 76, 28), box(12, 81, 60, 11), box(12, 100, 60, 13, 'full'),
    path('M100 92c18-26 34-8 50-30s28-20 38-34', 'faint'), path('M104 24c20 10 24 34 50 40s22 26 30 44', 'faint'), ...touch(60, 106)],
  edit: [screen, path('M20 96L70 66l46-14', 'route'), path('M116 52l46-22', 'moved'), path('M14 90h12v12H14z', 'blue'),
    path('M162 20l10 10-10 10-10-10z', 'red'), path('M116 42l10 10-10 10-10-10z', 'ghost'),
    ['circle', { cx: 70, cy: 66, r: 4, class: 'edge' }], box(46, 100, 108, 14),
    ...[0, 1, 2, 3, 4].map(i => box(50 + i * 21, 103, 16, 8, i ? 'edge' : 'chosen')), ...touch(162, 30)],
  read: [screen, ...[0, 1, 2, 3].map(i => line(14 + i * 45, 13, 30, i === 2 ? 'title' : 'line')), path('M104 20h30', 'mark'),
    line(14, 36, 46, 'title'), line(14, 48, 168), line(14, 57, 150), box(10, 66, 180, 24, 'chosen'), line(16, 74, 160), line(16, 82, 96),
    line(14, 101, 162), line(14, 110, 120), ...touch(120, 80)],
  save: [box(1, 14, 104, 92), line(12, 28, 48, 'title'), line(12, 42, 80), line(12, 51, 66), line(12, 60, 74), box(36, 82, 60, 15, 'full'),
    path('M112 60h22m-7-7l7 7-7 7', 'arrow'), path('M146 38h16l6 7h30v40h-52z'), path('M165 53h14v24h-14zM169 60h6M169 66h6', 'line'),
    ...touch(84, 90)],
};

/** @param {'start'|'ask'|'edit'|'read'|'save'} step @returns {SVGElement} */
export function pictureOf(step) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 200 120');
  svg.setAttribute('aria-hidden', 'true');                     // the words beside say it all
  svg.append(...PICTURES[step].map(([tag, attributes]) => {
    const shape = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, name === 'class' ? `mg-draw-${value}` : value);
    return shape;
  }));
  return svg;
}
