/** Why a group is where it is: the reasons of the generator, each in a sentence. */
import { el } from './dom.js';
import { t } from './i18n.js';
import { distanceText, heightText } from './units.js';
import { anyTypeName, spoken } from './words.js';

/** How the values of a reason are written, by their name. */
const WRITTEN = {
  place: name => ({ place: name, ofPlace: spoken().of(name) }),
  base: name => ({ base: name, ofBase: spoken().of(name) }),
  wanted: name => ({ wanted: name }),
  airfield: name => ({ airfield: name, ofAirfield: spoken().of(name) }),
  distanceM: metres => ({ distance: distanceText(metres) }),
  lengthM: metres => ({ length: distanceText(metres) }),
  widthM: metres => ({ width: distanceText(metres) }),
  rangeM: metres => ({ range: distanceText(metres) }),
  heightM: metres => ({ height: heightText(metres) }),
  headingDeg: deg => ({ towards: spoken().towards(deg), heading: spoken().heading(deg) }),
};

/** @param {{ code: string, params?: Object }} reason */
export function whyText({ code, params = {} }) {
  const values = Object.assign({ ...params }, ...Object.entries(params).map(([name, value]) => WRITTEN[name]?.(value) ?? {}));
  const variant = code === 'WEAPON_RANGE' && !params.coversObjective ? '.short' : code === 'ON_THE_ROAD' && params.network === 'main'
    ? '.main' : '';
  return t(`why.${code}${variant}`, values);
}

/** @param {{ code: string, params?: Object }[]} reasons */
export const whyList = reasons => el('ul', { class: 'mg-why' }, ...reasons.map(reason => el('li', {}, whyText(reason))));

/** What the generator could not do, or wants the players to know. @param {{ role: string, code: string, params?: Object }} refused */
export const drawnText = ({ role, code, params = {} }) => t(`draw.${code}`,
  { ...params, role: t(`draw.role.${role}`), type: params.type && anyTypeName(params.type),
    ...(params.distanceM !== undefined && { distance: distanceText(params.distanceM) }) });
