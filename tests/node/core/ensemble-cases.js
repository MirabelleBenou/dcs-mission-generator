/** The cases of `place_ensemble`, for cases.js: an ensemble that is put, and an input for each of its refusals. */
const at = (x, y) => ({ x, y });
const NOWHERE = at(0, 900000),
  LAKE = at(-12000, 52500),
  WOOD = at(-25500, 62000),
  FREE = at(1000, 2000),
  SEA = at(-340000, 0);
const waypoint = { pos: at(-10000, 65000) };
const guards = { category: 'vehicle', side: 'red', country: 'USSR', name: 'Guards', units: [{ type: 'T-55', pos: FREE }] };
const withGroup = (given) => ({ groups: [{ ...guards, ...given }] });
/** An ensemble with something of each kind: a pad and its truck, a column, a building, a ship, two zones and a layer. */
export const CAMP = {
  groups: [
    { ...guards, name: 'Camp', category: 'static', site: 0, units: [{ type: 'FARP', pos: FREE }], radio: { callsignId: 3, mhz: 131.5 } },
    {
      ...guards,
      name: 'Camp',
      site: 0,
      units: [{ type: 'ATZ-10', pos: at(1000, 2080), headingDeg: 270, skill: 'High' }],
      settings: { hiddenOnMap: true, spawnChancePct: 60 },
    },
    {
      ...guards,
      site: 1,
      units: [{ type: 'T-55', pos: at(2000, 2000), livery: 'winter' }, { type: 'T-55', pos: at(1960, 2000) }],
      route: [{ pos: at(5000, 2000), formation: 'Vee' }],
      orders: { alarm: 2 },
      lateActivation: true,
      template: { id: 'east-tanks', level: 'normal', points: 4 },
    },
    { ...guards, name: 'Stores', category: 'static', country: 'Syria', units: [{ type: 'Warehouse', pos: at(1300, 2300), dead: true }] },
    { ...guards, name: 'In the lake', units: [{ type: 'T-55', pos: LAKE }], evenIfBadGround: true },
    {
      ...guards,
      name: 'Patrol',
      category: 'ship',
      side: 'blue',
      country: 'USA',
      units: [{ type: 'PERRY', pos: SEA }],
      speedKmh: 20,
      orders: { roe: 4 },
    },
  ],
  zones: [
    { name: 'Camp', pos: FREE, radiusM: 300, color: '#ff000040', properties: { what: 'camp' } },
    { name: 'Gate', corners: [at(0, 0), at(100, 0), at(100, 100), at(0, 100)], hidden: true },
  ],
  drawings: [{ id: 'Camp', name: 'Camp', to: 'red', items: [{ type: 'point', name: 'Well', lat: 35, lon: 37 }] }],
};

const DISPERSED_AT_SEA = withGroup({ units: [{ type: 'REZKY', pos: SEA }], category: 'ship', orders: { dispersalS: 9 } });

export const ENSEMBLE_REFUSED = [
  ['place_ensemble', 'UNKNOWN_TYPE', withGroup({ units: [{ type: 'T-1000', pos: FREE }] })],
  ['place_ensemble', 'UNKNOWN_COUNTRY', withGroup({ country: 'Atlantis' })],
  ['place_ensemble', 'TYPE_NOT_IN_COUNTRY', withGroup({ units: [{ type: 'Hawk ln', pos: FREE }] })],
  ['place_ensemble', 'COUNTRY_ON_OTHER_SIDE', withGroup({ side: 'blue' })],
  ['place_ensemble', 'BAD_GROUND', withGroup({ units: [{ type: 'T-55', pos: WOOD }] })],
  ['place_ensemble', 'BAD_GROUND', withGroup({ units: [{ type: 'FARP Tent', pos: LAKE }], category: 'static' })],
  ['place_ensemble', 'OUTSIDE_THEATRE', withGroup({ units: [{ type: 'T-55', pos: NOWHERE }], evenIfBadGround: true })],
  ['place_ensemble', 'OUTSIDE_THEATRE', { groups: [], zones: [{ name: 'Far', pos: NOWHERE, radiusM: 10 }] }],
  ['place_ensemble', 'HEADING_FROM_ROUTE', withGroup({ units: [{ type: 'T-55', pos: FREE, headingDeg: 5 }], route: [waypoint] })],
  ['place_ensemble', 'NOT_FOR_CATEGORY', withGroup({ units: [{ type: 'FARP Tent', pos: FREE }], category: 'static', orders: { roe: 2 } })],
  ['place_ensemble', 'NOT_FOR_CATEGORY', withGroup({ units: [{ type: 'T-55', pos: FREE, look: { category: 'Fortifications' } }] })],
  ['place_ensemble', 'NOT_FOR_CATEGORY', DISPERSED_AT_SEA],
  ['place_ensemble', 'UNKNOWN_SHAPE', withGroup({ units: [{ type: 'Eiffel tower', pos: FREE }], category: 'static' })],
  ['place_ensemble', 'GROUP_FULL', withGroup({ units: Array(100).fill({ type: 'T-55', pos: FREE }) })],
  ['place_ensemble', 'TOO_TIGHT', withGroup({ units: Array(2).fill({ type: 'REZKY', pos: SEA }), category: 'ship' })],
  ['place_ensemble', 'NEED_POSITION', { groups: [], zones: [{ name: 'Nowhere', radiusM: 10 }] }],
  ['place_ensemble', 'NOT_FOUR_CORNERS', { groups: [], zones: [{ name: 'Three', corners: [FREE, FREE, FREE] }] }],
];
