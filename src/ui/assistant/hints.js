/** What a schema cannot say, and that somebody who reads it for the first time gets wrong. For the model alone. */
export const HINTS = {
  add_flight: '`type` may be a name such as "F-16". In the air, `pos` is where it is at the start, and `route` holds the points after '
    + 'it: never `pos` again. Leave `headingDeg` out when there is a route. From a base, leave `pos` out. Give every point of a flight its '
    + 'altM and speedKmh. An aircraft of the AI that comes back ends its route with a point of type "land" with the airbaseId. A patrol '
    + 'between two places: role "cap", `pos` on the way there, the two places as the two points of `route`, then add_task "orbit" '
    + 'with the pattern "raceTrack" at index 1.',
  add_task: '`index` is the point of the route, 0 is the start. A "raceTrack" orbit goes between its point and the next one; '
    + 'without `until` it never ends, and what comes after is not done. A plane that attacks a group needs the role cas or '
    + 'sead, not strike.',
  add_trigger: '`endMission`: `afterS` is the earliest hour of the end, 600 when you leave it out: give 60 when nobody set a limit. A text '
    + 'that the person did not give: write a short one in the language of the person, and say that it is yours.',
  add_group: 'Vehicles of several types go in one group: one entry of `units` for each type, with its count. Infantry that is to be '
    + 'carried is alone in its group. A column: `route` with points of the formation "On Road", `onRoad` in its places.',
  set_group_type: 'One T-72 by another: give `from` when the group has several types.',
  set_date_time: '`startS` is counted from midnight: 21600 is 06:00.',
  set_weather: 'For a plain sky, `{ "mode": "simple", "sky": "rain" }`. Fog and wind may be given alone. `later` changes '
    + 'the fog at an hour: fog that is there for the first hour has `"later": [{ "atS": 3600, "visibilityM": 100000, "thicknessM": 0 }]`.',
  set_payload: '`loadout` is an id of list_equipment { type, what: "payloads" }. `pylons` is the whole load, by station '
    + '(what: "weapons" gives the codes and their stations): a station that it leaves out is empty. Too heavy: '
    + 'give the `fuelShare` of the refusal, and say so.',
  set_start: 'Without `airbaseId` or `padId`, only the engines change. list_airbases gives the ids.',
  move_objects: 'Give `to`, or `byBearingDeg` with `byDistanceM`.',
  delete_objects: 'A site is made of several groups: take all those that have the same part and the same beginning of name.',
  carry_troops: '`flight` makes a new flight; the helicopter starts close to the men. A flight of the AI needs a cabin for men, as a '
    + 'UH-1H, a Mi-8MT, a Mi-24P or a CH-47 has; an attack or a scout helicopter has none.',
  set_route: 'The start stays where it is: give the points after it.',
};
