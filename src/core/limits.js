/**
 * The limits that the generator and the checks share, each with its reason: what the one draws, the others must not call wrong. A number
 * that one stage alone uses stays in the file of that stage.
 */

/** Ground troops this close to an airfield of another side would take it, or stand on its aprons. */
export const FOREIGN_AIRFIELD_M = 4000;
/** A column is only looked at every few hundred metres, and its road may bend in between. */
export const COLUMN_EXTRA_M = 100;
/** A pad is smaller than an airfield. */
export const HELICOPTER_BASE_M = 3000;
/** The players take off, turn and land outside the range of every site, and this much further. */
export const BASE_MARGIN_M = 4000;

/** Guns and shoulder missiles, which reach less, are met on the objective: no route goes around them. */
export const SHORT_ARM_M = 3000;
/** The initial point and the way out are this far from the edge of a circle: room for a turn. */
export const SAFE_MARGIN_M = 3000;
/** A radar aircraft or a tanker stays further than this from everybody of the enemy that is known. */
export const LONG_WAY_FROM_ENEMY_M = 80000;
/** Under fire for less than this, a leg only brushes the circle. */
export const BRUSH_M = 500;
/** Past this range a site is of medium range at least: a mission holds one at most, and only a flight that hunts radars can bear it. */
export const MEDIUM_RANGE_M = 13000;
/** A site of medium range only defends an objective that leaves the players this much way outside its circle: room to turn around it. */
export const CLEAR_OF_MEDIUM_M = 15000;

/** What the machines of the players, and the server, carry without a stutter. The enemy, the friends and the buildings all count. */
export const MAX_GROUND_UNITS = 120;
/** Past this distance from the base and from the objective, an airfield plays no part in the mission. */
export const FRONT_M = 150000;

/** From the start of the mission to the first wheels in the air: a cold start, the checks, the taxi. */
export const START_UP_MIN = 10;
/**
 * What a cold start of helicopters takes until the last of them has left: more than the usual for some types, and for each one after the
 * second. Where they start counts as much: they taxi to the runway, and a ship has none. Seen in DCS at the end of 2026: two Mi-24P in 7 to
 * 9 minutes on runways of 2,400 m; on those of 2,600 m and more, four in 11 to 13 and two in 12 to 15; 4 to 6 on a ship, four as well as
 * two; two Mi-8MT in 14 to 16, in two missions. Two F-4E took 8 to 9 and 13 to 14: the fifteen of a plane hold them. No other type, nor
 * four planes, has been seen on land.
 */
export const HELICOPTER_START = { typesMin: { 'Mi-8MT': 16 }, asOne: 2, perMoreMin: 1.5, largeFieldMin: 14, shipMin: 6 };
/** From this length of its longest runway, an airfield is a large one: so much further to taxi. */
export const LARGE_FIELD_M = 2600;
/** The way that is flown goes round what the enemy placed since, and nobody starts his engines in ten minutes sharp. */
export const ROUND_ABOUT_MIN = 4;
/**
 * What vehicles hold of the speed that is written, from their start to a place. On the road, by map: 96 to 98 % of it in Syria, 83 % over
 * 25 km in the north of Germany, 88 to 97 % elsewhere, until the first shot. Across the fields, 99 % for light armour, twice; the tanks of
 * the only fight that was seen took 2,240 s for 1,778: they form up first, and do not go straight. Seen in DCS at the end of 2026.
 */
export const HELD_SHARE = { road: 0.9, roadOf: { Syria: 0.95, GermanyCW: 0.85 }, fields: 0.8, lightOnFields: 0.95 };
/** On the roads of a map. @param {string} theatre */
export const heldOnRoad = (theatre) => HELD_SHARE.roadOf[theatre] ?? HELD_SHARE.road;
/**
 * What a session holds, by kind of aircraft: the minutes before the wheels leave the ground, those spent around the objective, and the rest
 * on the way, at `kmh` or at a share of the cruise speed of the type. Nobody flies at his cruise speed from one end to the other, and a
 * helicopter still less than the others. Whatever the session, a way is no longer than `mostM`: beyond, one flies for nothing.
 */
export const SESSION = {
  helicopter: { startUpMin: START_UP_MIN, overMin: 15, kmh: 180, mostM: 220000 },
  plane: { startUpMin: 15, overMin: 10, cruiseShare: 0.85, mostM: 700000 },
};

/**
 * A plane climbs so many metres a second, and at this share of its pace, unless that is slower than a jet climbs. In DCS, on 31 December
 * 2026, two F-4E that were told to go at 770 km/h never went above 1,500 m of their 4,500, and four F/A-18C went up at 18 m/s, slower: one
 * mission each. `usualM`: how high a plane flies when nothing else decides.
 */
export const CLIMB = { mPerS: 15, paceShare: 0.75, leastKmh: 450, usualM: 4500 };

/** A way back that is not the way in makes this much more than the straight line, there and back; a site to go round takes the rest. */
export const LOOP = 1.15;

/** The players come from somewhere in this angle, on each side of the axis of arrival. */
export const ARRIVAL_SPREAD_DEG = 60;
/** What the user asked near a place, and that stands further, is said. */
export const FAR_FROM_ASKED_M = 2000;

/** An enemy this close to the objective, its range included, is one that the players meet: it counts in what they can bear. */
export const CONCERNS_WITHIN_M = 10000;
/** A flight whose nearest point is this far from the objective does not go there. */
export const OFF_ROUTE_M = 2000;
/** A point this close to the objective is aimed at it. */
export const AIMED_WITHIN_M = 300;
/** Of the fuel, what is flown on the way; the rest is for the fight, the wait and the reserve. */
export const FUEL_ON_THE_WAY = 0.75;
/** Twenty knots: above it, a helicopter is hard to hold on its pad. */
export const HELICOPTER_WIND_KMH = 37;
