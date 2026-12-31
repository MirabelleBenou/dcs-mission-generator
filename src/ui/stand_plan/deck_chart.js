/** The drawing of a deck, from its outline in metres: the same thing as the plan of an airfield, one unit for a metre, the bow up. */
import { t } from '../i18n.js';

const SVG = 'http://www.w3.org/2000/svg';
const LABELS = { ISLAND: 'island', LIFT: 'lift', 'SKI-JUMP': 'skiJump', CATAPULT: 'catapult', CATAPULTS: 'catapults', 'WIRES 1–4': 'wires',
  SUPERSTRUCTURE: 'superstructure' };

function shape(tag, attributes, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text) element.textContent = text;
  return element;
}

const pointsOf = path => path.map(([ahead, starboard]) => `${starboard},${-ahead}`).join(' ');

/**
 * @param {Object} plan  one of `tables.decks.plans`
 * @returns {{ drawing: SVGElement, S: number, OX: number, OY: number, outline: { x: number, y: number }[] }}
 */
export function drawnDeck({ outline, runway, lifts, lines, pads, island, labels }) {
  const area = (name, path) => shape('polygon', { class: `mg-deck-${name}`, points: pointsOf(path) });
  const drawing = shape('g', { class: 'mg-deck' });
  drawing.append(area('hull', outline), ...(runway ? [area('runway', runway)] : []), ...lifts.map(path => area('lift', path)),
    ...lines.map(([kind, path]) => shape('polyline', { class: `mg-deck-line mg-deck-${kind}`, points: pointsOf(path) })),
    ...pads.map(([ahead, starboard, r]) => shape('circle', { class: 'mg-deck-line', cx: starboard, cy: -ahead, r })),
    ...island.map(path => area('island', path)),
    ...labels.map(([text, [ahead, starboard], anchor]) => shape('text', { x: starboard, y: -ahead + 2, 'text-anchor': anchor },
      LABELS[text] ? t(`deckPlan.${LABELS[text]}`) : text)));
  return { drawing, S: 1, OX: 0, OY: 0, outline: outline.map(([x, y]) => ({ x, y })) };
}
