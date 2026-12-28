/** What a flight is told to attack with: DCS adds the numbers of the kinds that may be used. */

const KINDS = {
  guns: 805306368,
  rockets: 30720,
  bombs: 2032,
  ironBombs: 240,
  clusterBombs: 768,
  guidedBombs: 14,
  airToGroundMissiles: 4161536,
  antiTankMissiles: 131072,
  antiRadarMissiles: 32768,
  antiShipMissiles: 65536,
  cruiseMissiles: 2097152,
  airToAirMissiles: 264241152,
};
export const WEAPON_KINDS = ['auto', ...Object.keys(KINDS)];

const UNGUIDED = 805339120,
  GUIDED = 268402702,
  STAND_OFF = 1835008,
  FLARE_BOMBS = 1024,
  TORPEDOES = 4294967296,
  DECOYS = 8589934592,
  SHELLS = 52344913920;
const BOMBS = ['bombs', 'ironBombs', 'clusterBombs', 'guidedBombs'];
const ON_THE_GROUND = ['guns', 'rockets', ...BOMBS, 'airToGroundMissiles', 'antiTankMissiles'];

/** By what is attacked: the kinds that the DCS editor offers, and the other numbers that « auto » adds to theirs. */
const AGAINST = {
  plane: { kinds: ['guns', 'airToAirMissiles'], more: [DECOYS] },
  helicopter: { kinds: ['guns', 'airToAirMissiles'], more: [] },
  vehicle: { kinds: [...ON_THE_GROUND, 'antiRadarMissiles'], more: [UNGUIDED, FLARE_BOMBS, GUIDED, STAND_OFF, DECOYS] },
  ship: {
    kinds: [...ON_THE_GROUND, 'antiRadarMissiles', 'antiShipMissiles'],
    more: [UNGUIDED, FLARE_BOMBS, TORPEDOES, GUIDED, STAND_OFF, DECOYS],
  },
  static: { kinds: [...ON_THE_GROUND, 'cruiseMissiles'], more: [UNGUIDED, FLARE_BOMBS, GUIDED, STAND_OFF, DECOYS] },
  point: { kinds: [...ON_THE_GROUND, 'cruiseMissiles'], more: [UNGUIDED, FLARE_BOMBS, GUIDED, STAND_OFF, DECOYS] },
  runway: { kinds: [...BOMBS, 'airToGroundMissiles', 'cruiseMissiles'], more: [UNGUIDED, FLARE_BOMBS, GUIDED, STAND_OFF] },
};
/** A precise strike takes nothing else; a forward controller may take anything. */
const PRECISE = { kinds: ['guidedBombs', 'antiRadarMissiles', 'antiShipMissiles', 'cruiseMissiles'], more: [STAND_OFF] },
  ANYTHING = { kinds: Object.keys(KINDS), more: [UNGUIDED, FLARE_BOMBS, GUIDED, STAND_OFF] };

const together = (numbers) => Number(numbers.reduce((all, n) => all | BigInt(n), 0n));
const autoOf = ({ kinds, more }) => together([...kinds.map((kind) => KINDS[kind]), ...more]);

/** What a flight with this task of DCS can use against this kind of target. */
function choice(against, task) {
  if (against === 'plane' || against === 'helicopter') return AGAINST[against];
  if (task === 'Pinpoint Strike') return PRECISE;
  return task === 'AFAC' ? ANYTHING : AGAINST[against];
}

export const weaponKindsFor = (against, task) => ['auto', ...choice(against, task).kinds];

/** The number of DCS for a kind of weapon. */
export function weaponNumber(kind, against, task) {
  return kind === 'auto' ? autoOf(choice(against, task)) : KINDS[kind];
}

/** What a gun or a launcher on the ground fires at a point, all it has. */
export const GROUND_FIRE = together([UNGUIDED, SHELLS, KINDS.rockets, GUIDED, KINDS.airToGroundMissiles, KINDS.cruiseMissiles]);

const AUTOMATIC = new Set([...Object.values(AGAINST), PRECISE, ANYTHING].map(autoOf));

/** The kind that a number of DCS stands for, or the number itself when it is another sum. */
export function weaponKindOf(number) {
  if (number === undefined || AUTOMATIC.has(number)) return 'auto';
  return Object.keys(KINDS).find((kind) => KINDS[kind] === number) ?? number;
}
