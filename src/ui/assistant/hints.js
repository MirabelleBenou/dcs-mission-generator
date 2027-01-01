/** What a schema cannot say, and that somebody who reads it for the first time gets wrong. For the model alone. */
export const HINTS = {
  add_flight: 'In the air, `pos` is where it is at the start, and the first point of `route` gives its height and speed. From a base,'
    + ' leave `pos` out. Give every point of a flight its altM and speedKmh. An aircraft of the AI that comes back ends its '
    + 'route with a point of type "land" with the airbaseId. A patrol: role "cap", then add_task "orbit" at the point where '
    + 'the racetrack begins.',
  add_task: '`index` is the point of the route, 0 is the start. A "raceTrack" orbit goes between its point and the next one; '
    + 'without `until` it never ends, and what comes after is not done. A plane that attacks a group needs the role cas or '
    + 'sead, not strike.',
  add_group: 'Vehicles of several types go in one group: one entry of `units` for each type, with its count. Infantry that is to be '
    + 'carried is alone in its group.',
  set_date_time: '`startS` is counted from midnight: 21600 is 06:00.',
  set_weather: 'For a plain sky, `{ "mode": "simple", "sky": "rain" }`. Fog and wind may be given alone.',
  set_payload: '`loadout` is an id of list_equipment { type, what: "payloads" }.',
  set_start: 'Without `airbaseId` or `padId`, only the engines change. list_airbases gives the ids.',
  move_objects: 'Give `to`, or `byBearingDeg` with `byDistanceM`.',
  delete_objects: 'A site is made of several groups: take all those that have the same part and the same beginning of name.',
  carry_troops: '`flight` makes a new flight; the helicopter starts close to the men.',
  set_route: 'The start stays where it is: give the points after it.',
};
