/** Hands the bricks and the map to the tests of the browser. */
import { el } from '../../src/ui/dom.js';
import { embeddedTexts, useLanguage } from '../../src/ui/i18n.js';
import {
  button, confirmLoss, drawFoldAll, message, numberField, openWindow, section, segmented, select, textField,
} from '../../src/ui/kit.js';
import {
  layers, leaflet, map, mode, onMode, onTap, overlay, prepareMap, setMode, showOnMap, symbol, symbolKinds, toDcs, toLatLng, toMgrs,
} from '../../src/ui/rp.js';

useLanguage('fr', embeddedTexts('fr'));
const host = el('div', { id: 'bricks' });
document.querySelector('.mg-panel').replaceChildren(host);

globalThis.parts = {
  host, el, heard: [],
  kit: { button, confirmLoss, drawFoldAll, message, numberField, openWindow, section, segmented, select, textField },
  rp: { layers, leaflet, map, mode, onMode, onTap, overlay, setMode, showOnMap, symbol, symbolKinds, toDcs, toLatLng, toMgrs,
    prepare: () => prepareMap({ theatres: ['Syria'], texts: { fr: embeddedTexts('fr'), en: embeddedTexts('en') }, pictogram: '' }) },
};
