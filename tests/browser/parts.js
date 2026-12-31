/** Hands the bricks and the map to the tests of the browser. */
import { el } from '../../src/ui/dom.js';
import { embeddedFile } from '../../src/ui/embedded.js';
import { embeddedTexts, useLanguage } from '../../src/ui/i18n.js';
import {
  button, confirmLoss, drawFoldAll, message, numberField, openWindow, section, segmented, select, textField,
} from '../../src/ui/kit.js';
import {
  addLayerFile, layers, leaflet, map, mode, onMode, onTap, onTheme, overlay, prepareMap, setMode, setTheatre, showOnMap, symbol,
  symbolKinds, theatre, theatres, theme, toDcs, toLatLng, toMgrs,
} from '../../src/ui/rp.js';

useLanguage('fr', embeddedTexts('fr'));
const host = el('div', { id: 'bricks' });
document.querySelector('.mg-panel').replaceChildren(host);

globalThis.parts = {
  host, el, embeddedFile, heard: [],
  kit: { button, confirmLoss, drawFoldAll, message, numberField, openWindow, section, segmented, select, textField },
  rp: { addLayerFile, layers, leaflet, map, mode, onMode, onTap, onTheme, overlay, setMode, setTheatre, showOnMap, symbol, symbolKinds,
    theatre, theatres, theme, toDcs, toLatLng, toMgrs,
    prepare: () => prepareMap({ theatres: ['Syria'], bare: [], pictogram: '',
      texts: { fr: embeddedTexts('fr'), en: embeddedTexts('en') } }) },
};
