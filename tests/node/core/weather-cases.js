/** What `set_weather` refuses of the winds and of a dynamic weather: the part of cases.js that is about them. */
export const LOW_NEAR = { kind: 'low', pos: { x: 100000, y: -200000 } };
const west = { fromDeg: 270, speedKmh: 20 };

export const WEATHER_REFUSED = [
  ['set_weather', 'MISSING_FIELD', { mode: 'dynamic' }],
  ['set_weather', 'NO_WIND_IN_DYNAMIC', { baseWind: west }, [['set_weather', { mode: 'dynamic', centres: [LOW_NEAR] }]]],
  ['set_weather', 'TWO_GROUND_WINDS', { baseWind: west, winds: [{ altM: 0, ...west }] }],
  ['set_weather', 'WIND_OUT_OF_REACH', { baseWind: { ...west, groundM: 1500 }, winds: [{ altM: 2000, ...west }] }],
  ['set_weather', 'NOT_FOUND', { baseWind: { ...west, airbaseId: 999 } }],
  ['set_weather', 'NO_TERRAIN_DATA', { baseWind: { ...west, airbaseId: 16 } }],
];
