# Architecture

This page is the contract between the parts of Mission Generator. A change here is a change for everyone: make it in the same commit as the code that needs it.

## 1 · Principles

1. **The mission file is the source of truth.** The page never copies a mission into a model of its own. It reads the Lua tables of the `.miz` into immutable trees that remember where each value sits in the original text.
2. **What was not touched comes out byte for byte.** An edit rebuilds only the tables on its path; everything else is copied from the original text. What the tool cannot edit is kept, and listed.
3. **Every change is a named operation.** The screen, the generator, and later a language model call the same ones. One operation is one step of undo; a batch is all or nothing, and one step.
4. **Refuse or warn.** Refuse what DCS refuses, deletes or silently turns into something else, and a unit placed on impossible ground. Warn about the rest.
5. **The core has no screen.** `src/core`, `src/terrain`, `src/engine` and `src/export` never read the DOM, the clock or `Math.random`. They run in Node as well as in the page, and give the same result for the same input.
6. **It works alone.** The page is one HTML file. The Ready Room adds (a mission to start from, a place to hand things in), it is never needed.

## 2 · Layout

```
build_mission_generator.py   builds dist/dcs_mission_generator.html
version_block.py             the one version number
mission_plan_base.json       the pinned commit of DCS Mission Plan (the map is its Route Planner)
src/core/                    Lua, zip, .miz, state, operations, views, checks
src/terrain/                 reading a terrain file; ground, roads, bridges, buildings, airfields
src/engine/                  the generator: templates, threat budget, objective, placement
src/export/                  Mission Plan work file, flight packages, layers, briefing (and its sentences, briefing_fr.json, briefing_en.json)
src/ui/                      the screen; src/ui/rp.js, rp_ground.js and rp_lists.js are the only files that touch the Route Planner
src/page.css, src/css/       the frame and the bricks; then one sheet per part, added after it in the order of their names
src/i18n/fr.json, en.json    every text shown to the user
assets/                      the insignia and the pictogram, and the licences of the fonts and of the front views (and these, packed)
src/main.js                  entry point of the page
data/tables/                 countries, unit types, statics, templates (small JSON files, embedded in the page)
data/tables/bare_maps.json   the maps without a terrain file: airfields, stands and open sea; and the open sea of the others (tools/tables/build_bare_maps.py; section 7)
data/terrain/                terrain files, <theatre>-<first 12 hex of sha256>.mgt, never embedded in dist/: only in the offline pages of a release, one a theatre
tools/                       makers of data/, release and housekeeping scripts
tests/node/                  node --test: core, terrain, engine, export
tests/browser/               pytest + Playwright: the built page
```

**Modules.** Plain ES modules, no dependency, no build step in Node. The page cannot use modules, so `build_mission_generator.py` bundles them. To keep that bundler small:
- only `import { a, b as c } from './x.js'`, on one line or several, with relative paths ending in `.js`;
- only `export function`, `export async function`, `export class`, `export const`; no default export, no re-export, no `export { … }`, no dynamic import, no top-level `await`;
- no import cycle.

`python3 -B tools/bundle.py` checks the modules reached from `src/main.js` in a second, without Mission Plan: it names the file and the line of what it refuses. One name per `export const`, one statement per line for `import`.

JSON tables are read with `import`-free code: the build embeds them and `src/core/tables.js` hands them out; in Node the same function reads the files. In the page, `globalThis.MG_DATA` holds them by their path from the root of the repository: `MG_DATA['data/tables/units.json']`. Embedded: `data/tables/*.json`, `data/terrain/index.json`, `src/i18n/*.json`, `src/export/*.json`. A key written twice in one of them stops the build.

**Style.** JSDoc types on every exported function. Lines of 140 characters at most, files of 600 lines at most. Names say what they hold. Comments say why, not what. Code, comments, commit messages in English.

## 3 · Units and names

| quantity | rule |
|---|---|
| position | `{ x, y }` in metres, as in the `.miz`: `x` north, `y` east |
| heading | degrees in the API (`headingDeg`), 0 north, clockwise; radians only inside the Lua tables |
| distance, altitude | metres (`distanceM`, `altM`) |
| speed | km/h in the API (`speedKmh`), m/s inside the Lua tables |
| time | seconds from the start of the mission (`etaS`) |
| side | `'blue'`, `'red'`, `'neutrals'` |
| category | `'vehicle'`, `'static'`, `'plane'`, `'helicopter'`, `'ship'` |

A group is named by its `groupId`, a unit by its `unitId`: they do not change while a mission is open. Where several kinds are possible, a thing is a ref: `{ kind: 'group' | 'unit' | 'zone' | 'target', id }`, or `{ kind, name }` when only one has that name. A country is named by its DCS name (`'USSR'`).

A point of a route is named by its place in `GroupView.route`: 0 is the start.

## 4 · Lua trees — `src/core/lua.js`

```js
parseLua(text)              // 'mission = { … }' → { name, root, text }
get(table, ...path)         // the value: a table node, or a plain string, number or boolean; undefined if absent
keys(table)                 // in file order
toJS(node) / fromJS(value)  // deep copies; an array becomes a table with keys 1..n
setIn(table, path, value)   // a new root; every table off the path is the same object
removeIn(table, path)       // a new root
renumber(table)             // a new table with keys 1..n, for lists where DCS wants no hole
serialize(doc)              // the text; an untouched table is copied from doc.text
list(table)                 // the values of the number keys, as an array
relist(table, values)       // the table with these values at 1..n
append(table, value)        // [table, key]
assign(table, { key: value })   // several entries at once; undefined takes one away
sameValue(a, b) / newDoc(name, value)
```

Trees are immutable: two tables that are `===` are equal, so a view can be cached in a `WeakMap`. In a table that was changed, the lines of the entries that did not change are copied too, comments included. A text that cannot be read raises `LuaError` (`line`). New text follows the layout of the DCS editor (tabs, `["key"] = `, `}, -- end of ["key"]`), numbers with the shortest text that reads back to the same double.

## 5 · The state

```js
State = {
  theatre,                 // 'Syria', 'GermanyCW': as the .miz names it
  docs: { mission, warehouses, options, dictionary, mapResource },   // Lua documents, or null
  files,                   // the other entries of the zip, kept as they are, still packed
  meta,                    // plain JSON, saved in the .miz as mission_generator.json
  archive                  // where the mission comes from; for miz.js alone
}

await openMiz(bytes)                    // State; Refusal NOT_A_ZIP, NOT_A_MIZ, UNREADABLE_LUA { file, line }, DAMAGED, TOO_LARGE…
await saveMiz(state)                    // bytes, read again and compared; Refusal REREAD_DIFFERS { file }
blankMission(tables, { theatre, date, startS, sides })
```

`files` also holds `mission_generator_triggers.json`, the notes on our sentences (§11); no other module reads it.

`draftMiz(state)` gives the same bytes without reading them again: for the copy that the page keeps while the user works. A mission that nobody changed is given back as the very file that came. What another tool left in the zip (comments, extra fields) stays.

A mission may hold 512 MiB once unpacked and two million tables (TOO_LARGE); the biggest real one that we know has 13 MiB and 38 000. A file with bytes that are not UTF-8 is read and written back to the byte, and takes plain letters only: an operation that would put others there refuses with NOT_UTF8. Before version 19 the names are keys of the dictionary: ours are written so too (`src/core/dictionary.js`). `set_briefing` also writes in the other languages of the mission where they said the same as `DEFAULT`, and warns for the others (OTHER_LANGUAGE).

A new mission takes the place of the one on the screen through `store.replace(state, label)`.

`meta` holds what DCS has no place for, and only that:

```js
meta = {
  format: 'dcs-mission-generator-v1',
  groups: { [groupId]: {
    source: 'generated' | 'placed',      // no entry: the group comes from the file and was not touched
    touched, locked,
    role,                                // 'objective' | 'close' | 'airDefence' | 'patrol' | 'friendly' | 'fighters' | 'flight' | 'placed'
    template, level, threatPoints, formation, spacingM,
    slot,                                // which group of the draw it is
    rescueOf,                            // the unit of the ship that this helicopter guards
    site,                                // the name of its site: the generator keeps or takes away a site as a whole
    set,                                 // the first group of its template
    why: [{ code, params }]              // reasons, as codes: the screen writes the sentence
  } },
  targets: [{ id, kind: 'bridge' | 'building' | 'runway' | 'free', x, y, headingDeg, lengthM, widthM, airfieldId, zoneId, source }],
  objective: { group: groupId } | { target: id } | null,
  generator: { order, tries, slots, refused, summary } | null,   // the last draw: what was asked, the groups of each slot, what it said
  briefing: { [key]: { text, from } }    // the lines of the briefing that somebody corrected; `from` is what the line said then. `dcs.…`: what the .miz was given (section 12)
  briefingLevels: { [key]: level },      // what the players were told of the enemy when a line was typed: `known`, `exact` or `none`
  drawings: [layer],                     // what is drawn by hand on the map of the page, as the layers of Mission Plan, each with
                                         // `to`: 'blue' | 'red' | 'all' | 'nobody', or null until the user says it
  f10: [form]                            // what `write_drawings` put on the F10 map the last time, to find it again by its value
}
```

`src/core/views.js` reads the tree for everybody else: `groups(state)` gives one frozen `GroupView` per group (`id, name, side, country, category, x, y, headingDeg, units, route, hidden, lateActivation, followsRoads, players, orders, meta`…; the types are at the head of the file), cached per table. A group is where its first unit is. Also: `tasksAt(state, groupId, index)`, what a point of a route tells the group (section 6), `groupById`, `groupOfUnit`, `zones`, `triggers`, `drawings`, `clock`, `briefing`, `weather`, `countriesOfSides`, `bullseyes`, `airbaseSides`. Nothing outside `src/core` walks the Lua tables. A zone that goes with a unit (`linkedTo`) is given where it stands as the mission starts; the file has its place from the unit.

## 6 · Operations — `src/core/ops/`

```js
defineOp({ name, summary, input /* JSON Schema */, refuses: [{ code, when }], run(ctx, input) })
```

`run` returns `{ state, changed: [refs], warnings: [{ code, params, refs }], ...returns }` or throws `Refusal(code, params)`. `ctx` holds `state`, `terrain` (or `null`), `tables`: what `loadTables()` of `src/core/tables.js` gives, one table per file of `data/tables/`, named in camel case (`tables.countries`, `tables.serviceYears`…). In Node, run from the root of the repository. The registry validates the input against the schema: an unknown field is refused, never ignored. Names are `verb_object`; units are in the parameter names.

`src/core/ops/registry.js` gives `listOperations()` (names, schemas, refusals, as plain JSON) and `runOperation(ctx, name, input)`, for whoever has no store.

An operation that changes a group marks it `touched`. One that adds a group takes a `meta` (`source`, `role`, `template`, `level`, `threatPoints`, `why`…) for `meta.groups`; without it the group is `placed`. What is new is checked against the ground when there is a terrain; without one, nothing is refused and `check` says that nobody looked.

`apply_batch({ label, operations: [{ op, input }], dryRun })` runs a list on one state; `'$0.groupId'` in an input stands for a value returned by an earlier operation (`'$0.unitIds.1'` for the second of a list).

| | operations |
|---|---|
| ask | `describe_mission`, `list_objects`, `get_object`, `find_references`, `list_types`, `list_airbases`, `list_stands`, `list_equipment`, `check_mission` |
| put | `add_group`, `add_ships`, `add_flight`, `add_static`, `add_farp`, `place_template`, `duplicate_objects` |
| place | `move_objects`, `rotate_objects`, `arrange_units`, `delete_objects` |
| ships | `set_ship`, `set_rescue`, `turn_into_wind` |
| settings | `set_group`, `copy_settings`, `lock_groups`, `add_unit`, `set_unit`, `set_flight_type`, `set_payload`, `set_radio`, `set_aircraft_options`, `set_task`, `change_side`, `change_sides`, `restore_group` |
| tasks | `add_task`, `change_task`, `move_task`, `remove_task`, `set_ai_option` |
| route | `set_start`, `set_route`, `add_waypoint`, `move_waypoint`, `set_waypoint`, `delete_waypoint`, `set_road_mode`, `set_team_hour` |
| map | `add_zone`, `set_zone`, `add_target`, `set_target`, `set_objective`, `set_airbase` |
| triggers | `list_triggers`, `add_trigger`, `set_trigger`, `delete_trigger`, `add_file`, `set_file`, `remove_file`, `reorder_files` (§11) |
| frame | `new_mission`, `set_date_time`, `set_weather`, `set_country_side`, `set_briefing`, `set_briefing_line`, `set_generator`, `set_drawings`, `show_drawings`, `write_drawings`, `set_briefing_maps`, `apply_batch` |

`orders` is what a group is told at the first point of its route, the same in `add_group`, `place_template`, `set_group` and `GroupView.orders`: `{ roe, alarm, dispersalS, immortal, invisible }`. In `set_group`, an order that is not given stays as it is, and the other tasks of the point keep their place and their text; a new order comes after them. An aircraft can be made immortal or invisible; `roe` and `alarm` are for ground groups and ships, `dispersalS` for ground groups. An aircraft of the file may show a `roe`: its numbers are not those of the ground. The table is in `src/core/orders.js`.

`set_airbase({ airbaseId or padId, side?, dynamicSpawn?, hotStart?, unlimited?, amounts? })` puts an airfield on a side, or on none (`'neutrals'`), and sets its stock or that of a pad (`src/core/stocks.js`): open to those who come during the game, with their engines running or not, without limits or with those of its lists. An airfield that opens gets the list of every aircraft that DCS brings, as in its editor (`dynamic_spawn.json`). It returns `stock`. `amounts: { aircraft: { [type]: n }, otherAircraft, weapons, fuelT: { jet, gasoline, methanol, diesel } }` says how many there are: what is named is counted from then on, the rest stays as it was, and `unlimited: true` stops counting. The aircraft are all written, for the DCS editor puts a hundred of each that a list leaves out: `otherAircraft: 0` leaves only those that are named. `weapons` is the same number for each kind, and only where the DCS editor has listed them (`STOCK_UNKNOWN`): our tables have no name for a weapon of a stock. `stock.amounts` gives them back, null for what is not counted. A flight of another side that starts there is a warning, `AIRBASE_NOT_FRIENDLY`, with its ref, then a blocking check. `add_flight` still takes a neutral airfield for its side, and says so (`AIRBASE_JOINED_SIDE`).

`restore_group` puts a group back as it came from the file or from the generator: the state remembers what a group was before the user first changed it (`state.origins`), as long as the page is open; it is not saved.

**Who puts by batch.** Every operation that changes a group that is there takes `touch: false`: the group is then not marked as taken in hand by the user. For the generator only.

**Several things in one operation.** `move_objects`, `rotate_objects` and `duplicate_objects` take `refs`, and are one step of undo.

- **The route** of a group that moves goes along (`shift`), or stays but for its start (`keep`). With `route: 'loop'`, which is what the page asks for, it goes along when it comes back to its start (a point within 300 m of the first, once it has gone away: `comesBack` of `src/core/route.js`), wherever it ends, or when the group is a patrol of the draw (its `slot`; its `role` is also that of a convoy): a patrol takes its round with it, a convoy still goes where it was going. That holds for ground groups and ships, never for an aircraft, whose points are aimed at something. A point of the round that follows the roads goes back on its road when that is less than 600 m away (`backOnRoads`), but for the start and what comes back on it; further, it stays, and the route says how much is across country. `rotate_objects` has `turn` and `loop`. The paths on the roads and the hours are worked out again.
- **Room.** With `nearbyM`, a group that cannot stand where it falls takes the closest place around, up to that distance, and is named in `aside`.
- **What one cannot do does not stop the others**, in `move_objects`, `rotate_objects`, `duplicate_objects` and `change_sides` (`eachOf` of `src/core/ops/place.js`): whatever the reason, what cannot stays as it was, with all of its site, and is in `left`: `[{ kind, id, code, params }]`, in the form of a refusal. The operation is refused when none can, or as soon as one cannot with `allOrNothing: true`. A batch is still all or nothing.
- `copy_settings({ fromGroupId, toGroupIds, sections })` gives the settings of a group to others: `orders`, `formation`, `skill`, `route`, `load`, `livery`, `radio`, `aircraftOptions`. `sectionsOf(group)` says what a group has to give, `canTake(section, from, to)` who can take it; what a group could not take is in `skipped`. A flight has no rules of engagement for the ground to give, the channels of a player go to players alone, and `lateActivation` is never given, for what makes a group appear calls nobody else. A route takes the place of the former one, whose tasks go away: they are in `removedTasks`, with the warning `TASKS_WENT_WITH_ROUTE`.
- `lock_groups({ groupIds, locked, toDraw? })`: with `locked: false` and `toDraw: true`, a group of a draw goes back to it, whatever somebody changed: the next one draws it again. The next draw leaves a locked group where it is, and no operation moves it, turns it, takes it away, adds or takes a unit, or changes where its route goes: LOCKED, with its `name`. `runOperation` asks it of every operation, in one place (`src/core/locks.js`), by comparing what was with what would be. A site is held whole as soon as one of its groups is locked. Its settings, its tasks, its hours and its side stay open. `restore_group` keeps the padlock. Nothing of it is in the mission that DCS reads, and a group of the file that is only locked is not judged by the checks.
- `change_side({ groupId, country })`, or `change_sides({ changes: [{ groupId, country }] })` for several at once: those that change together stay together. What no longer makes sense afterwards goes away and is in `dropped` (an attack on a friend, an escort or troops of the enemy, a landing on a pad of the other side, which becomes a point to fly over), with the warning `NO_SENSE_LEFT`; a sentence of the triggers turns with the group that it is about, and is in `turned` (`SENTENCES_TURNED`). What the file already had wrong stays. A flight that starts from a pad of the other side is a warning, then a blocking check, `PAD_NOT_FRIENDLY`, as for an airfield.

**One question for each kind of unit** (`src/core/fitness.js`): what is refused when a unit is put is refused when it joins a group or changes, and the checks ask the same of what is there. An operation asks, builds, then puts away.

**A route** compares its points by place, formation, speed and locks. A leg that goes the same way keeps the hours and the path that DCS gave it; naming a point changes its name and nothing else.

**The weather** — `src/core/ops/weather.js`, `weather.js`, `wind.js`, `sun.js`, `weather-base.js`. `weather(state)` reads it, `set_weather` writes it; what is not given stays, to the byte.

```js
set_weather({
  mode: 'simple', sky: 'clear' | 'scattered' | 'overcast' | 'rain',      // `tables.weather.simple`: the preset and its usual base
  mode: 'preset', preset, cloudBaseM,                                    // `tables.weather.presets`: { label, cover, rain, baseM: [low, high] }
  mode: 'dynamic', centres: [{ kind: 'low' | 'high', pos, hpa?, radiusM?, ellipticity?, rotationDeg? }],   // all of them, one to ten
  winds: [{ altM: 0 | 2000 | 8000, fromDeg, speedKmh }],                 // the settings, as in DCS
  baseWind: { fromDeg, speedKmh, airbaseId? | groundM? },                // the wind that one wants at 10 m on a base
  temperatureC, qnhHpa, turbulence,                                      // turbulence: in tenths of a metre a second, as DCS counts it
  fog: { visibilityM, thicknessM, later?: [{ atS, visibilityM, thicknessM }] } | null, autoFog, dust: { visibilityM } | null,
})
```

- **The wind of DCS is not its setting.** It takes the wind « at 10 m » for that of the sea: on a base at 250 m it blows a third harder, and about twice as hard at 300 m above any ground. `windAt(winds, groundM, heightM)` gives the real one: the free wind is 45^0.2 times the setting at the level of the sea, the settings at 2000 and 8000 m, and a blend of the two vectors between two levels; under 500 m the ground slows it down by a power of the height, whose exponent falls with the altitude. The numbers are those that the VEAF measured in DCS 2.9.31 on the map of Syria (`dcs-wind-model`, in the white papers of its Mission Creation Tools), in a static weather; nobody has measured another map here.
- `baseWind` works out the setting of the ground (`settingFor`). On a base above 1080 m the wind of 2000 m commands: both are set, and `WIND_OUT_OF_REACH` refuses another one at 2000 m given with it.
- `weatherOnBase(state, terrain, side)` is the weather with the real wind on the base of the players in the place of the setting: the METAR is written from it. A fog that comes, changes or goes is told at its hour, in the briefing and at the end of the METAR (`BECMG AT0600 0100 FG`); one that DCS makes by itself is said to be possible. `baseOfPlayers` says which base; a deck is at the level of the sea. **The briefing tells one weather to everybody**, that of the mission, « at 10 m, at sea level »: the wind of a base would say who is there. That of each base (`windsAtStarts`) is in the flights of its own side.
- **Fog** goes in `fog2`, the form that DCS keeps; the old one is read when there is no other. `autoFog` lets DCS make it. DCS does not have fog and dust at once: FOG_AND_DUST.
- **A dynamic weather** has no cloud and no wind of ours: NO_WIND_IN_DYNAMIC. Nobody can foretell it, and the briefing says so.
- `sunTimes({ date, lat, lon, utcOffsetH })`: by the clock of the map (`tables.weather.utcOffsetH`), good to a minute or two; no entry for a map whose clock nobody has read.
- `tables.weather` comes from `tools/tables/build_weather.py`: the presets from the Weather Editor of Mission Tools, their layers (`layers: [[cover, baseM]]`) from DCS Real Weather. There is no picture of the game in the repository: `skyPicture(name, preset)` of `src/ui/panels/weather/sky.js` draws each sky from its layers.

**What names a thing** is in one list, `src/core/citations.js`. An id that is free again is not given to another thing as long as something in the file says that number, in a field that we know or not.

**What a flight is for.** `add_flight` takes a `role`: `strike`, `cas`, `cap`, `sead`, `intercept`, `escort`, `afac`, `awacs`, `tanker`, `transport`, `recon`. Without one, players go on a `strike` and the others do what their type usually does. The role gives the task of DCS, the weapons of the year of the mission, and the fuel; the operation returns `role` and `loadout` (an id). A type that cannot take the role, or has no weapon for it yet, takes its usual one, with a warning when the role was asked for (`OTHER_ROLE`: `type`, `wanted`, `role`): a fighter on a strike goes as a fighter. A type that is armed in DCS and for which we have no weapon leaves with none and says so (`NO_LOADOUT`: `type`, `role`). This `role` is not that of `meta`.

- `src/core/job-roles.js`: `taskServing(tables, { category, type, country, task, sparesGround? }, job, kind?)`, the task of DCS in which a flight can be told a job of `jobs.js`: `null` when its own will do, `undefined` when none would. `roleFor` asks it for a flight of the mission; the screen and the generator both go by it. `targetKind` and `hasRadar` say what a target is.
- `src/core/tasks.js`: `automaticActions(ctx, { category, type, country, task })`, the actions that the DCS editor puts at the first point of a flight for its task, marked `auto`; without them a patrol fires at nobody. `set_task({ groupId, task })` changes them with the task; the actions that somebody added stay, only their number follows. It leaves the weapons as they are. « Ground Attack », « Escort » and « Intercept » come with rules of behaviour and no target: somebody has to add one.
- `set_unit({ type })` on a flight of one: the same role, with the task, the weapons and the fuel of the new type, and its frequency unless a radio takes the old one. In a flight that the file has with several types, only the aircraft is armed again. `set_flight_type({ groupId, type })` does it for all the aircraft of a flight at once.
- A ground group with an early warning radar gets the action `EWR` that DCS gives it: without it, it warns nobody.
- `src/core/loadouts.js`: `loadoutsOf(tables, type)`, the list for a screen; `defaultLoadout(tables, type, role, year)`, the newest that was there in that year, else the oldest; `stationsOf(tables, type)`, what each station takes; `weaponInfo(tables, clsid)`; `takeOffMass(tables, type, load)`; `withWeapons(tables, type, pylons, wanted)`, what an aircraft carries once some stations were given something else: what does not go with them leaves, what they need elsewhere comes, null when they cannot be together. What our tables ignore, a weapon or a station (`isBeyondTables`), stays as long as nobody gives its own station something else: no choice made elsewhere takes it away, the opposite station included, and one that cannot be beside it is not offered. `set_payload` takes it when an aircraft of the flight carries it already there.
- `set_payload({ groupId } or { unitIds }, …)` takes a `loadout`, which brings its fuel, or `pylons` (all of them: `{ station: CLSID }`), and `fuelShare` (of the internal fuel), `flare`, `chaff`, `gun` (percent). What is not given stays. TOO_HEAVY can be overruled with `evenIfTooHeavy`, since DCS lets such an aircraft fly: it is a warning then.
- `data/tables/loadouts.json` is ours: by type, `{ id, roles, from, name: { fr, en }, pylons, fuelShare?, origin }`. `data/tables/pylons.json` holds the stations, the rules between them and the masses of DCS. Both come from `tools/tables/build_loadouts.py`, which refuses a loadout that DCS would not take; the words are in `our_loadouts.py`.

**What a group is told at a point.** Four operations on the tasks, and one list for a point: `tasksAt(state, groupId, index)` gives `[{ task, params, option, value, dcs, name, auto, enabled, until, when }]`, in the order in which DCS reads it. Something that we do not know shows under its DCS name (`dcs`), and keeps its place and its text.

- `add_task({ groupId, index, task, params, position?, until?, when?, name?, enabled? })`. The names are those of `src/core/jobs.js`: `attackGroup`, `attackUnit`, `attackScenery`, `bombPoint`, `bombRunway`, `orbit`, `escort`, `follow`, `land`, `refuel`, `pickUp`, `dropOff`, `waitForTransport`, `fireAtPoint`, `hold`, `engageGroup`, `engageInZone`, `engageTargets`, `cap`, `sweep`, `cas`, `sead`, `antiShip`, `tanker`, `awacs`, `fac`, `designate`, `setFrequency`, `tacan`, `switchWaypoint`, `runScript`. The schema of `params` depends on the task: `taskParams()` of `src/core/ops/jobs.js` gives them all, as plain JSON.
- `until: { durationS?, atS?, flag? }` says when it stops (`atS`: at that hour, in seconds from the start of the mission, however late the group came); `when: { flag?, chancePct? }` on what it starts.
- `name` is what the author calls the task, and `enabled: false` leaves it in the list without doing it. A task that a point has once (`cap`, `sead`…) keeps both when it is given again.
- `change_task({ groupId, index, taskIndex, toIndex?, params?, until?, when?, name?, enabled? })` changes a task that is there, or takes it to another point (at the end of its list). Give only what changes, and `null` for what is left out from now on: **everything else stays as the file has it**, even what `tasksAt` does not show (the number of passes, what is dropped at each, the name of a forward controller, a condition that we have no word for). Example: `change_task({ groupId, index: 2, taskIndex: 0, params: { altM: 3000, fromDeg: null } })`. A new `targetId` keeps the kind of weapon, and an escort then goes to the end of the route of the new flight. It refuses what `add_task` refuses, but for the role of the flight.
- `move_task({ groupId, index, taskIndex, toTaskIndex })` changes the order.
- An escort goes with the other flight as far as `untilIndex` in the route of that one, or to its end.
- `jobsFor(category, task)` says what a group can be told with this task of DCS. **The DCS editor takes away without a word what is out of place** when it opens a mission: here it is refused (`TASK_NOT_FOR_ROLE`, with the tasks that would do), and `TASK_OUT_OF_PLACE` finds what a change of task left behind.
- What would come after something that never ends is refused (`NEVER_REACHED`): an orbit without `until` keeps a flight for ever.
- `set_ai_option({ groupId, option, value, index? })`: how it behaves from that point on; `null` takes the option away. `optionsFor(category)` of `src/core/options.js` gives the options with their values, for a screen.
- The forms are in `src/core/ops/job-forms.js`, with every field that the DCS editor fills in. `tests/node/core/private-forms.test.js` writes again every task of the real missions of this machine, and compares the two key by key.

**Where a flight starts.** `set_start({ groupId, start, airbaseId | padId, stands?, pos?, headingDeg? })`: `parkingCold`, `parkingHot`, `runway`, `groundCold`, `groundHot` or `air`. Without a place, only the engines change. `add_flight` asks the same (`src/core/starts.js`), and takes `padId`, `seat` (`Client`, or `Player` for one aircraft alone) and `livery`.

**Where it comes down.** A waypoint of type `land` or `landRefuelRearm` takes `airbaseId`, or `padId` for a helicopter: it is then tied to the pad as the DCS editor ties it, and stays on it when the pad moves (`src/core/landings.js`). `landRefuelRearm` stops for ten minutes, as in the editor.

**At what hour.** Every hour is in seconds from the start of the mission. `startS`, in `add_flight` and `set_start`, is that of the start; `etaS`, at a waypoint, fixes when the flight passes, and its speed follows; the points without one follow from their speed. A flight may have both, `etaS` and `speedKmh`: it flies at that speed and waits before it goes, on its stand or on its racetrack. Without the speed, the wait would be in it: 40 km/h to the first point. `UNREACHABLE_TIME` says the first hour that can be kept.

- **A flight without players that starts later** has the form of the DCS editor: `start_time` and the hour of the first point, fixed. DCS puts it there at that hour, and not before: until then its stands look empty. It then starts its engines and taxies: count that time between `startS` and the `etaS` of the first waypoint, for the core only knows the way between them. No real mission of ours does it: they have only aircraft that stay parked (`uncontrolled`, which `set_group` sets), and flights that a trigger brings (`lateActivation`). To have it seen on its stand from the beginning, one needs `uncontrolled` and a trigger that gives it the command `Start`, which no sentence of ours writes.
- **Players** take their seats when they come: with a `startS`, DCS makes them wait, and the operation says so (`PLAYERS_WAIT`). Leave it out, and fix the hour of their first waypoint.
- `lateActivation` has its own hours, counted from the activation: BAD_VALUE with a `startS`.

**Several flights together, one call per role.** `H` is the hour of the objective, in seconds; `tests/node/core/roles.test.js` runs all of this.

```js
// cap: on station from H-15 to H+20. The role brings « engage what flies »; the racetrack goes between its point and the next one
run('add_flight', { ...ai, type: 'F-15C', role: 'cap', startS: H - 2700,
  route: [{ pos: a, altM, etaS: H - 900, speedKmh }, { pos: b, altM, etaS: H + 1500, speedKmh }, home] });
run('add_task', { groupId, index: 1, task: 'orbit', params: { pattern: 'raceTrack', altM, speedKmh }, until: { atS: H + 1200 } });
// sead: the radars that cover the others, from H-12 to H+10. The role brings « engage the radars »
run('add_flight', { ...ai, type: 'F-16C_50', role: 'sead', startS, route: [{ pos: a, altM, etaS: H - 720 }, { pos: b, altM, speedKmh }, home] });
run('add_task', { groupId, index: 1, task: 'engageGroup', params: { targetId: samId, weapon: 'antiRadarMissiles' } });
run('add_task', { groupId, index: 1, task: 'orbit', params: { pattern: 'raceTrack' }, until: { atS: H + 600 } });
// support or strike: over the target at H-5; the attack is at the point before it
run('add_flight', { ...ai, type: 'F-4E-45MC', role: 'cas', startS, route: [{ pos: ip, altM, speedKmh }, { pos: target, altM, etaS: H - 300 }, home] });
run('add_task', { groupId, index: 1, task: 'attackGroup', params: { targetId, weapon: 'ironBombs' } });
// escort: from the point where they meet to point 3 of the route of the others
run('add_flight', { ...ai, type: 'F-15C', role: 'escort', startS, route: [{ pos: meeting, altM, etaS: H - 900 }, home] });
run('add_task', { groupId, index: 1, task: 'escort', params: { targetId: strikeId, engageWithinKm: 60, untilIndex: 3 } });
// players: no startS; the hour of the first point says when they leave
run('add_flight', { ...players, type: 'Mi-24P', role: 'strike', route: [{ pos: first, etaS: H - 720 }, { pos: target, etaS: H }, home] });
```

`ai` is `{ side, country, count, player: false, start: 'parkingCold', airbaseId }`, `home` `{ pos, type: 'land', airbaseId }`. A plane that attacks a group or a unit goes on `cas` or `sead`: on a `strike`, the task « Ground Attack » of DCS, it can only be given places (`bombPoint`, `attackScenery`). A helicopter on a `strike` flies with « CAS »: groups and units, not places.

**A pad.** `add_farp({ side, country, pos, kind: 'farp' | 'singlePad' | 'invisible', … })` puts the pad, its radio, its stock, and beside it the trucks without which DCS neither refuels nor arms (`SERVICE_MISSING` says what this country has not).

**Ships.** `add_ships({ side, country, pos, units: [{ type, count?, name?, pos?, headingDeg? }], headingDeg?, speedKmh?, layout?, spacingM?, route?, beacons? })`; `place_template` takes pieces of `category: 'ship'`.

- `tables.ships` (`ships.json`, from `tools/tables/build_ships.py`): by type, the family, the name, the years, the size of the hull, the speed; `deck` (`catapult`, `arrested`, `ramp`, `flat` or `pad`), its `places`, how many aircraft it carries; `decks`: the planes that go on each; `beacons`: what we set on it; `rescue`: the helicopters, with their first year; `countries`. `src/core/hulls.js` reads it, `src/core/ships.js` writes the group.
- **On the water**: the middle of the hull and its two ends (`requireHull`), no leg across land (`landOnLeg`), and half the lengths of two hulls between them (`TOO_TIGHT`). Without a terrain nothing is refused.
- **What is on a ship goes with it** (`src/core/decks.js`), after any operation: the flights that start from it, the points that land on it, the statics tied to it, which turn with it when the file says so (`linkOffset`). A ground group tied to a ship is still `CARRIES_OBJECTS`.
- **A deck is a `padId`**, that of the unit of the ship, for `add_flight`, `set_start` and a point that lands. `runway` is then the catapult, or the deck. The first aircraft take its places; the others have none, as in the DCS editor, and it is said (`DECK_CROWDED`). `WRONG_PAD` with `why: 'deck'`: this type does not go on this ship.
- **`set_ship({ unitId, frequencyMhz?, tacan?, icls?, link4?, acls? })`** changes what it is given; null puts a beacon out. They are commands at the first point of the group, each with the `unitId` of its ship; the frequency is that of the unit. `shipRadio(state, unitId)` reads them. `icls`, `link4` and `acls` are tasks of `add_task` too.
- **`set_rescue({ unitId, on, type? })`** (`src/core/rescue.js`): a helicopter beside the ship, tied to it by `meta.groups[id].rescueOf`. Its route is made again whenever that of the ship changes, whatever somebody did to it in between: at each point, 200 m away on the starboard quarter of the mean of the two legs, at the hour of the ship; then a circle 1,500 m abeam of where the ship stops. A ship that goes round (`switchWaypoint` at its last point) has it go round, at its speed. When the ship goes away, it stays as a flight like any other. One that somebody makes start from the deck, or from an airfield, keeps this start and then comes to its station; `rescueDoes` says what it really does, for the briefing and for the sheet of the ship.
- **What is on a deck stays true** (`src/core/decks.js`): another type for a flight or for a ship is refused (`WRONG_PAD`, `why`: `deck` or `aboard`) when the deck does not take the aircraft, and the check `WRONG_DECK` says it of a mission that was opened; the copies of a ship and of its flights are copied together, on the same places of the new deck (`boardCopies`); a ship that is deleted all the same leaves its flights in the air, tied to nothing (`leaveDecks`, warning `DECK_GONE`).
- **`turn_into_wind({ groupId })`**: one leg of 40 km at most into the wind at sea, at the speed that makes 25 knots of wind down the deck. `windOnDeck(state, group)` of `src/core/deck-wind.js` says what there is; the angle of a deck is not counted.

**The equipment of a type.** `list_equipment({ type, what, country?, task? })`: `payloads`, `weapons`, `liveries`, `callsigns`, `radios`, `options` or `tasks`.

- `set_radio({ unitIds, radio, channels })`, for the aircraft of a player: DCS writes no radio for the others.
- **The channel that follows the flight** (`src/core/radios.js`). The DCS editor ties a channel of most types to the frequency of the flight (`tied` in `equipment.json`, as DCS 2.9.32 says it for each type: channel 1 of radio 1 for most, of radio 2 for the A-10C, the AH-64D and the CH-47F, of both for the F-16C; none for the Ka-50, the SA342, the F-14…). A new aircraft has the frequency of its flight there; `set_group({ frequencyMhz })` changes both in one step, unless somebody set the channel to something else. `CHANNEL_APART` then says that they differ, and gives what puts it right.
- **AM or FM** (`modulationsAt` of `src/core/equipment.js`). `modulations` of `equipment.json` has one word for each band of a radio, from the radio tables of DCS: `AM` or `FM` when the band fixes it, both with the usual one first where the player chooses (A-10C II radio 1, F/A-18C radios 1 and 2, MiG-29 Fulcrum radio 1, JF-17 radio 1), null when DCS does not say. `set_radio` refuses the other one (`BAD_VALUE`), and a channel that goes to a band which fixes it takes that one. A file that holds something else is left as it is: `MODULATION_APART` says it.
- **Which frequencies a flight has in its aircraft**: `radiosOfFlight(state, tables, groupId)` is the one reading of it, for the screen, the checks and the briefing. `flightMhz`; `aircraft`: by unit its `radios` and their `channels` (`channel` in the file, `shown` in the cockpit, `mhz`, `modulation`, `name`, `tied`), an empty list for the AI, that hears the frequency of its flight alone; `shared`: the frequencies that every player of the flight finds in a channel. `hasChannelFor(state, tables, groupId, mhz)` answers for one: true, false, or null when a player flies a type that our tables do not know: then say nothing. For a flight without players it is false: ask it only of those that have some.
- `set_aircraft_options({ unitIds, options })`. A setting that the aircraft of the file has and that our tables do not know can be changed too.
- **A callsign** (`set_unit({ callsign })`) is, by country, a name or a number. A name, « Enfield12 », is the second of flight Enfield 1: the whole flight takes it, and its last figure is the place of the aircraft, as in the DCS editor; `callsigns` lists those of a country and a type. A number, of three figures at most, is that of one aircraft; the list is then empty. `CALLSIGN_TWICE` is a check.
- **A number on the hull** (`onboard`) has three figures. DCS never gives one twice in a country: neither do we refuse it, it is said (`ONBOARD_TAKEN`).
- **A livery** that nobody chose is that of the country, of its side if it has none (`defaultLivery` of `src/core/liveries.js`): without one, the DCS editor writes the first of its list. An empty text asks for the plain colours. A livery that DCS does not bring is written, and said (`LIVERY_UNKNOWN`): the player may have it.
- `liveries.json`, `equipment.json` and `dynamic_spawn.json` come from `tools/tables/build_equipment.py`; the rule of the default liveries, and those that we chose, are in `default_liveries.py`.

**The way changes, the hours follow.** `src/core/team-hours.js`: when an operation changes the way of a flight (a point, a speed, a base, a start, or the objective that it follows), its hours are worked out again in the same operation. `runOperation` asks it of every one, but for those with `touch: false`: who puts by batch counts them himself. A flight of a team keeps the hour at which it is in its place (`wantedS` of its member), and it is its departure that moves: the hour that is fixed at its first point, and the start of one of the AI when the draw chose it. It has its engines to start, from the beginning of the mission or from the start that somebody gave it: when that is too late, it leaves as soon as it can, its notes in `summary.package` have its true hours, `wantedS` keeps the one that the others count on, and `gapS` of the member is what lacks. `set_team_hour({ groupId })` moves H by as much, to the closest full minute, racetracks included: the flight that the others are set by stays where it is, at H to the half minute, as every hour is told. Alone, a flight keeps its departure. **Whose hour it is** is known by its value: the hours that we wrote are in the notes (`summary.routes[].points[].etaS`, or `heldS`), and are written again there when they move, so the route of a draw stays its own; any other fixed hour is its author's, and holds, at the next draws too: the departure goes by the first of them. An hour that an operation asks for (`etaS`) is struck from the notes, so it is his even where ours was the same. A mission that nobody drew has no such notes, and nothing of it is moved. An hour of ours is never a reason to refuse: `withRoom` sets all those of the flight free, and its start when the draw chose it, the operation is run again, and the hours are worked out from there, however late that is (another base, from any distance). When an hour of somebody still cannot be held, the operation is refused with the first one that can, and nothing has changed: no state between the two ever comes out. After any operation the `start_time` of a group is the hour of its first point (`tests/node/engine/hours_random.test.js`). `LATE_FOR_TEAM` and `TOO_FAST_FOR_HOUR` say what no longer holds, each with its `fix`.

**The objective moves, the flights follow.** When an operation moves the objective (its group, or its target), the points of the flights that were aimed at it, within 300 m of it or written by the generator, move as much, in the same operation, and their hours are worked out again; so do the places within 300 m of it that a task aims at (to bomb, to look for targets, to fire, to land, to drop troops), whether the flight goes over it or not, and the guns of the same side do so too. `runOperation` asks it of every operation, in one place, so none has to think of it: `move_objects`, `set_target`, `rotate_objects`, `restore_group`, but also a first unit that goes away, or each operation of a batch. They return `followed`: `[{ groupId, name, indexes, tasks, byBearingDeg, byDistanceM }]`, `indexes` in the route, `tasks` how many of them were aimed again; the list is empty when nothing followed. Only those who attack it follow: a group has a side, and the others attack it; a target of the map is attacked by the side of the players who strike it, and an enemy patrol that flies over it stays. A locked flight stays, and so does one that could no longer keep a fixed hour: `OBJECTIVE_OFF_ROUTE` says so. A route that the generator wrote stays its own. One that drives is met on its way: a flight follows the place of that way where it meets it, so the start of a column may move alone.

**Who names it.** `find_references` and the refusal `STILL_REFERENCED` give, for each reference, `by` (`{ kind, id, name }`), `as` (`trigger`, `goal`, `task`, `link`, `stock`, `objective`, `target` or `script`: how it names the thing), `what` (the DCS name of the task, or null), `index` (the point of the route that gives the task, or null), `field`, and `breaks`. `by.name` is what the user knows it by, and is empty when it has no name: `by.id` then says which.

An operation on a route returns `route` and `roadLegs`: by leg, `road` with its path, `unknown` when DCS will look for a road that we do not know, or `offRoad`. `place_template` takes a template that is already worked out: its groups, each unit with its place, and its `look` for a static that our tables do not know. A target is something that is already on the map of DCS: nothing is built, a trigger zone goes around it and follows it (none around a runway, which no condition of DCS can read).

**Radar aircraft and tankers.** `src/core/support.js` reads one, whoever made it: `supportOf(ctx, group)` gives its circuit (`raceTrack`, `circle`, or `loop` for a route that comes back to one of its points), its frequency, its TACAN, its data link, its escort; null for a flight that serves nobody. Nothing is written before somebody changes it.

- `add_support` puts one in one go and `set_support` changes it, both in `ops/support.js`, out of the operations that a hand would use (`add_flight`, `add_task`, `move_waypoint`…): what DCS reads is an orbit, `ActivateBeacon` and `EPLRS`, and nothing says that we made it. `add_escort` puts fighters behind it. One that `add_flight` puts, with a crew of the AI, has the same card; it has no circuit until `set_support` gives it one.
- `src/core/support-place.js` says what nobody said: `supportInput` makes the whole input from a side, a kind and one place (the screen and the generator both take it from there), `usualLevel` the height and the true speed of a type, `freeTacan` and `freeMhz` a channel and a frequency that nobody has.
- `src/core/refuelling.js` says who takes fuel from which: `fitOf` (boom or basket; `can: null` when nobody knows), `outOfReach` (the speed and the height that a type holds), `clientsOf` for the card, and the two checks `NO_TANKER` and `TANKER_OUT_OF_REACH`.
- `tables.airSupport` (`air_support.json`) is kept by hand. The DCS editor says neither who has a boom nor what a type holds: the file says what was read, and what is only known.
- Speeds: a file holds the true one, a crew reads the indicated one. `indicatedKt` and `trueKmh` go from one to the other in the standard day.

`tests/node/core/cases.js` holds an input that works for each operation, and one for each of its refusals: a new operation or a new refusal goes there too.

The store wraps it for the screen. `changed` holds the refs of what changed (`{ kind: 'mission', id: 'weather' | 'clock' | 'briefing' | 'objective' | 'scripts' }` for what is around the groups, `{ kind: 'airbase', id }` for an airfield); it is null when another mission has come.

```js
createStore(state, { terrain, tables })
  .state  .canUndo  .canRedo  .undoLabel  .redoLabel
  .terrain  .setTerrain(terrain)    // the terrain comes after the page
  .run(op, input, label)            // { ok, … } or { ok: false, error: { code, params } }; never throws a Refusal
  .undo()  .redo()  .replace(state, label)
  .gesture(label)                   // { update(op, input), commit(), cancel() }: each update starts again from the state before the gesture
  .subscribe(fn)                    // fn({ state, changed })
```

## 7 · Terrain — `src/terrain/`

```js
await openTerrain(bytes, tables)    // Terrain, from a .mgt file; rejects with TerrainFileError, whose code is
                                    // 'notATerrain' | 'otherVersion' | 'truncated' | 'damaged'
terrain.theatre  .bounds  .edition  // bounds: { minX, maxX, minY, maxY }
terrain.credits  .sources           // to be shown with the map
terrain.ground({ x, y })            // 'free' | 'water' | 'forest' | 'town' | 'airfield' | 'outside'
terrain.slopeDeg({ x, y })          // the upper limit of its class: 3, 6, 10, 15, 25 or 90; never less than the real slope
terrain.slopeStepsDeg               // [3, 6, 10, 15, 25]: a threshold is exact on one of these
terrain.altitudeM({ x, y })         // metres, to about 10 m, from points 500 m apart; null off the map or where the relief is not known
terrain.horizonDeg({ x, y }, headingDeg, { heightM = 10, reachM = 25000 })
                                    // how high the ground stands that way, in degrees: what flies lower is hidden; null as above
terrain.freeShare({ x, y }, radiusM)            // 0..1
terrain.roads.coverage(point)                   // 'fine': every road is known; 'main': only the main ones; 'none': bare ground, no road known
terrain.roads.nearest(point, maxM = 4000)       // { x, y, distanceM, headingDeg (0..180), main } | null
terrain.roads.near(point, radiusM)              // [{ main, points: [{ x, y }, …] }]: each road whole, from one junction to the next
terrain.roads.path(a, b, maxOffRoadM = 4000)    // { points, lengthM, offRoadM: [atA, atB] } | null; points and lengthM: on the road only
terrain.bridges                                 // [{ id, x, y, headingDeg, lengthM, kind: 'road' | 'rail', measured }]
terrain.railways                                // [[{ x, y }, …], …]
terrain.buildings.near(point, radiusM)          // [{ x, y, lengthM, widthM, headingDeg, distanceM }], the nearest first
terrain.airfields                               // [{ id, name, x, y, runways, stands }]
  // runways: [{ name, ends: ['17L', '35R'], x, y, headingDeg (of the first end), lengthM, widthM }]
  // stands:  [{ id, name, x, y, plane, helicopter, sheltered, lengthM, widthM, heightM }], id as in a mission file
terrain.towns                                   // [{ name, x, y }], every named place, spelled as in the game
```

`measured: false` on a bridge: it stands where a road or a railway crosses a river, 30 m off at most, and its length is the usual one. `'outside'` is off the map. In two corners of the south the relief is not known: the slope is 90 there. No ground is below the sea in our relief: the valley of the Jordan is flat and at 0. A town, for `ground`, is also any cell with a known building, and in the fine zones what the F10 map paints as a village; an airfield, also any cell with a taxiway. The horizon tells nine masks of more than 3° out of ten; nearer than 500 m it sees nothing. The side of an airfield is a matter of the mission, not of the terrain.

**It opens in steps** (`steps.js`): what reads a section is a generator that stops after each piece, and `inSteps` gives the page its turn every 12 ms. Whoever adds a section reads it in the same way: whole, Germany held a computer for almost a second and a phone for more than three.

The page takes its terrain from the page itself when it carries it (the offline page), else from the device, else downloads it, checks its sha256 against `data/terrain/index.json` (embedded), and keeps it on the device. Without a terrain file, everything still works except what needs the ground: those checks say so. Tests use `tests/fixtures/terrain/jablah.mgt`, 22 × 21 km of coast.

**A map without its ground** (`bareTerrain(theatre, tables)` of `src/terrain/bare.js`) answers like a Terrain, so that whoever only needs an airfield or a stand has nothing to know. What nobody knows is null, or empty: `slopeDeg`, `altitudeM`, `horizonDeg`, `freeShare`, `bounds`, `roads`, `buildings`, `bridges`, `railways`, `towns`. `isBare` is true; its runways only have `name` and `ends`; and `ground` says `'water'` (surely the open sea), `'land'` (surely land, a lake included) or `'unknown'` (nearer to the coast than 2 km, or beyond our coastline). Whoever needs the ground asks `hasGround(terrain)` of `src/core/ground.js`, false as well when `terrain` is null, and never `if (terrain)`. A check that sees a part of what it looks for (`sees: 'ground'` in `checks.js`) says what is wrong and never that all is well. A map of `bare_maps.json` needs its projection (`src/export/projection.js` and that of the Route Planner), its line in `theatres.json` and its clock in `weather.json`; a map that gets a terrain file leaves `bare_maps.json`.

**Beyond the tiles, the open sea.** The tiles of a map stop before its sea does, and its file then says `free`, with a slope of 90 because nobody knows it: 61 % of the open sea of Germany, 2.6 % of that of the Caucasus, none of that of Syria. `openTerrain(bytes, tables)` takes the squares of the coastline (`seas` of `bare_maps.json`, by the rules of the sea of a map without a terrain file) and says there, and only there, `water`, the slope of the flat, an altitude of 0 and a `freeShare` of 0. A cell that the tiles know keeps its value, islands included; an island that neither the tiles nor the coastline have is said to be water. `horizonDeg` does not know that sea, and `roads.coverage` says what it said. `isSeaBeyond(point)` tells it from the sea of the tiles: `line.js` still counts the 21 places of the German front that lie there, as if on land, for without them neither Bornholm nor a carrier in the Baltic has a front within reach, and one draw in twenty-five changes. Without `tables`, the file speaks alone.

`tools/tables/build_bare_maps.py` makes the table from pydcs 1.0.0 (LGPL) and stops if an airfield or a stand is not where Mission Plan has it. The sea is worked out on squares of 500 m from the coastline of Natural Earth: the parts of the map that the coast separates are land or water in turn, from the one that has the most airfields; it is kept on squares of 2 km, and never within 5 km of an airfield, for the small islands are not in the coastline.

## 8 · The generator — `src/engine/`

```js
draw(order, { terrain, state, tables, tries, namesFrom })   // { operations, name: { fr, en }, refused: [{ role, code, params? }], summary }

order = {
  genre: 'strike' | 'support' | 'interdiction' | 'airDefence',
  period: 'coldWar' | 'modern',
  date: 'YYYY-MM-DD', startS,               // without them, those of the mission when its year fits the period
  side: 'blue' | 'red',                     // the players
  players: {
    flights: [{ groupId, for? } | { type, count, airfieldId?, role?, crew?: 'players' | 'ai', for? }],   // role: FLIGHT_ROLES of roles.js
                                            // `for`: the place in this list of the flight that this one is the support of
    farp?,                                  // true: a forward pad for helicopters, when no airfield is near enough
    together?, commonMhz?,                  // false: each on its own, whatever they fly; the frequency that they share, when they have one
    expected?, kind?: 'plane' | 'helicopter',
  },
  sessionMin, difficulty: 'easy' | 'normal' | 'hard',
  objective: { kind: 'any' | one of GENRES[genre].kinds, near?: { x, y }, sam?: 'short' | 'medium' } | { groupId } | { targetId },
                                            // `behindM: [least, most]` beside `near`: the place is that of a training, not a wish; see below
  extras: { fighters, patrols, friendly },
  lang: 'fr' | 'en',                        // of the texts that the players read in the game; French without it
  seed: 'text',
}
```

It returns a batch and changes nothing. Same order, same seed, same mission: same batch. `namesFrom` is the number of the first site (1). A flight given by its `groupId` with an `airfieldId` starts there, and there only.

**The net** (`net.js`): the batch is tried on the mission before it is returned, but for the side of the airfields that nobody uses, which cannot fail and would take half of the time. Whoever runs it has no need to try it again: a draw costs what it did when the screen tried it itself. An operation that the core refuses is asked again without its hours, then left out with what leans on it, and `FLIGHT_WITHOUT` (`name`, `what`: `hours`, `startHour`, `route`, `start`, `task`, `target`, `radio` or `flight`, `why`: the code of the refusal) says which flight goes without what, the largest alone when one takes in another; `DRAW_WITHOUT` (`what`: `date`, `airbase`, `signal` or `part`) says it of the rest. The notes of the draw follow what was written, or the next one would take our own work for somebody else's. One flight never costs the whole draw.

- **The four genres** go through the same stages. `src/engine/genres.js` says what each one asks: what it may be about, what a flight is for, what the enemy fields besides the objective, whether the flights have an hour, what makes it a success.
  - **Close support** (`support`: `armour`, `mechanised`): a force of ours and a stronger enemy at 1.5 to 3 km, on free ground, that see each other across a road or some water: neither a hill, nor woods, nor houses between three quarters of their vehicles at least, pair by pair. The ground in between has to stay under the line that joins them: our heights are known every 500 m, to 10 m, and the doubt refuses (`UNDER_LINE_M` in `heights.js`). Each has one that can hit the other, a tank or a missile. One of the two is still on its way at the start, on a lane that nobody stands on; the fight begins when half of the vehicles, pair by pair, are within 3 km, 5 minutes before the players, and ours holds at least 10 minutes alone from there (`strength.js`, where every number is assumed). Smoke on the force that stands still comes from the radio menu (recipe `radioCommand`, section 11). No site of medium range, and the defences are behind the line of contact.
  - **Interdiction** (`convoy`, `mechanised`, `armour`): a column with its escort on a road that comes closer to the players. Its start and its pace bring it to the meeting place at their hour, in the open and out of the towns, and it needs 15 to 25 minutes more to its end. All its road stays 5 km away from the troops of the players that can fight (`troops.js`), and so does the friendly line that is placed after it; when no road does, `FRIENDS_ON_THE_WAY` refuses. In a hard mission a second column, `decoy`, takes another road; its name does not tell. A column of the user is met as soon as the players can be where it is (`drive.js`), from the base that leaves them the most time if need be; when it is at the end of its way before them, `COLUMN_ARRIVES_FIRST` says so, `success` is `DESTROY_OBJECTIVE` and nobody is asked to stop it. `COLUMN_MEETS_FRIENDS` (`distanceM`) says that it passes near our troops.
  - **Air defence** (`samSite`, `earlyWarning`): the site to silence, its guns and its guard; in a hard mission another system covers it. The site is dear: what the players ticked, fighters and patrols, has up to a quarter of the budget before the guns, the second system and the fill. `SITE_FIRST` (`points`, `budget`) says what the site left no room for, `GAVE_WAY` (`points`) what gave way to the ticked ones. Flights that have a weapon against radars that year (`role: 'sead'`) go first, the others at least 6 minutes later. Helicopters come from where the ground hides them best, at 30 m from the initial point to the way out.
- **Hours**: the genres other than the strike give each flight an hour over the objective (`summary.flights[].overS`, from the start of the mission), after at least `summary.startUpMin` minutes for the engines. The hour is locked at the first point of the route: a flight waits on the ground.
- **An objective of the user** has to suit the genre, or `NOT_FOR_GENRE` says so: a force that fights for close support (ours that already faces it is the one to help), a group on its way for an interdiction, missiles or a radar for air defence.
- **A second draw** is worked out on the mission without the first (`src/engine/clean.js`): its groups, its targets, its stands, its smoke, the sides that it gave to airfields. The same order then gives the same mission again. The batch ends with `set_generator`, which notes the order, `tries`, the groups of each slot, `refused` and `summary`: the next draw reads it, so a batch must be run whole. The screen has nothing to note itself.
- **The sentences of the mission** (section 11) that were on the objective that goes away are written again on the new one, in the same batch (`sentences.js`, `set_trigger`). Those that make a group of the last draw appear call its equivalent: the group with the same slot and the same role, else with the same role, never one for two. What else such a sentence named is replaced in the same way. An hour that the start of a sentence took from the routes (`afterS`: the end of the mission, what comes « at an hour ») becomes that of the new ones, after `set_generator`, since it is read in the mission as drawn; an hour that somebody typed stays. One that cannot follow whole, for no condition of DCS sees a runway destroyed, stays as it was and says itself what it lacks; the net says nothing of it. The others are not changed.
- **A site is one thing.** An objective with its guard, its stores and its parked aircraft, a battery with its trucks: every group carries the same `site` in its `meta`, and is named after it (`OBJ-01`, `OBJ-01-guard`, `OBJ-01-2`). A site stays whole as soon as one of its groups was touched, locked, or is named in the order; otherwise it goes away whole. Its names are given together, and never when something in the mission already starts with them. What stays keeps its ground, counts in the budget and fills its slot. An objective that stays is still the objective, from the same base, as long as the order wants the same genre, the same sort of objective and the same place; another one is passed as `groupId` or `targetId`. In close support, our troops are a site of their own (`FRD-01`, slot `friends`): in hand, they do not take the enemy's with them; but whoever holds one of the two holds the other (`heldSites` in `clean.js`).
- **The route of a flight that was there** is drawn when it has none, or when it still has the one that the last draw wrote (`summary.routes`: the points, the start, the role): it is written with `touch: false`. Any other stays, and `ROUTE_KEPT` says so. A flight of an earlier draw that somebody only equipped, painted or named has its route and its base still ours: passed as `{ groupId }`, it goes to the new objective, from the base and at the hours of the new draw, with what it was given. A padlock holds it where it is.
- **The front.** On a mission where nobody said whose the airfields are, and a map without a front line, the base of the players and those closer to it than to the objective are theirs, the attacked one and those beyond are the enemy's, and the others stay neutral past 150 km. An airfield whose side the file or the user chose is not changed. `summary.airbases` says which ones the draw changed; the next draw makes them again, and those alone.
- **The front line** (`line.js`). A map may have one: `front` in `theatres.json`, a list of `[x, y]` in DCS metres from one edge of the map to the other; the side of the red bullseye is red. `world.line` is then what every stage asks (`depthM(place, side)`: how far behind the line, less than 0 beyond it), and `null` on any other map, where nothing below is true and every draw is what it was (`front.test.js` holds prints of them).
  - The airfields that nobody gave to a side are, from the start of the draw, that of their ground (`isByLine`), all of them; the bases are among ours, those with the line in reach first (`basesAtLine`). With fewer than three of these, helicopters may leave from their own fields too. When no place holds from there, the base has room for the first flight and the others are next door, or it is a little too far from the line for a choice; a runway or a building that no session reaches is the nearest to any of our bases, and only then is it `TOO_FAR_FOR_SESSION`. The objective is on the side of the enemy, 2 to 80 km from the line, further from a base that somebody chose deep over there; what guards it, columns, fighters and the second objective stay on that side, on their whole way. A close support is fought on the line: each force at home, the enemy 2.2 km from it at most. The friendly line and a new pad are on ours.
  - What the user wants comes first, and is said: `OBJECTIVE_ON_OUR_SIDE` (`distanceM`), for a place, a group or a runway of his (its guard then stands around it, wherever that is), `FRIENDS_ACROSS_THE_LINE` (`distanceM`), for the troops that we place to face an enemy asked for far over there, `BASE_ACROSS_THE_LINE` (`base`), and `AIRFIELDS_ACROSS_THE_LINE` (`names`) for the airfields that he gave to a side. From a base that is too far from the line, the objective is on the other side all the same, with `TOO_FAR_FOR_SESSION`.
- **How long a route takes** is reckoned in one place, `timesOf(route)` of `src/core/session.js`: `flownMin`, each leg at its own speed, and apart what is waited, `groundMin` before the wheels are up and `airMin` on a racetrack. The screen says it of a flight whether somebody has touched it or not.
- **The runways** (`src/core/runways.js`): a plane is only placed where the longest one is enough for it, to leave and to come down: 1,500 m, or what `runwayM` of `threat_weights.json` says of its type; the numbers are ours. It goes for the players, the AI, what is parked on an airfield to strike, and the bases that are proposed. An airfield that the user gave to a flight stays its base, and `RUNWAY_SHORT` says so (section 9).
- **The session is a limit** (`SESSION` in `src/core/limits.js`, `src/core/session.js`). A helicopter has 10 minutes to start and 15 around the objective, and flies the rest at 180 km/h from end to end, whatever its cruise speed; a plane 15, 10, and 85 % of its cruise speed. That is 105 km there and back in an hour and 195 in an hour and a half for a helicopter, never more than 220, nor 700 for a plane, detours included, counted from the middle of the airfield. Each flight has its own; the one that goes the least far decides where the objective may be. For a place that was asked, the base is the nearest from which the session is enough, 15 km away at least (40 for a plane); when nobody flies a plane, helicopter fields count, and the pads of the mission (`src/engine/pads.js`: the flight starts on the ground beside one). For a base that was asked, the objective is within reach. When both were asked and are too far apart, or when a base has nothing of the enemy within reach, the mission is made all the same and `TOO_FAR_FOR_SESSION` comes first in `refused`: `lengthM`, `sessionMin`, `neededMin` (`null` when no session is long enough) and `base`, the nearest that would do, or `null`.
- **An airfield for everybody** (`teamPlacer`, `teamAtHand` of `bases.js`): when nothing was asked, the objective of a team is looked for where each of the others has an airfield on our side with room beside those before it, 40 km away at least and 200 at most, and from which everybody is home in time (`readyMin`, then the way home of the main flights, and that of the players among the others). After 400 places without, any will do. When a flight takes its base (`airfieldsNearest`), one that is too near goes before one that is too far.
- **Off the railways** (`rails.js`): no unit that the draw places, on a site or in a column at its start, is within 15 m of a track, or more for a large building. **Where `coverage` is `none`**, no objective: `NO_ROADS_HERE` when the place that was asked is there and nothing holds around it.
- **The way in comes first**: the axis of arrival is chosen (`summary.arrivalDeg`, from the objective), then the defences are placed on it, then the routes are drawn against what was placed.
- **How much**: the budget is the weight of the players times the difficulty; past eight aircraft, the others count for half. Past two flights, more ranges may cross over the objective, more groups come, then one or two smaller objectives within 15 km, never more than 120 units on the ground. `summary.unspent` is `{ points, code }`, what was left and why (`UNSPENT` in `why.js`).
- **What a ship is worth** (`src/core/budget.js`): points from the reach of its weapons, as a missile site of the same reach: 14 from 50 km, 8 from 10 km, 6 from 4 km, 1 for guns alone, 0 unarmed.
- **Missiles**: without a flight that hunts radars, a site that the draw chooses is of short range, and never past an SA-8 when it is easy. `objective.sam: 'medium'` asks for more. A site of medium range only defends an objective when every base of the players is 15 km further than its range.
- **On the way in** (`way-in.js`): the defences are placed around the way that is expected, then the players look for theirs, and may turn by 50 degrees from what fires. When that leaves the short range more than 90 degrees aside, the defences are placed again around the way that is flown, and the ways are looked for again, three times at most; a site that is still aside is not placed, and it is said (`NO_PLACE`). So are they when a site of missiles, turned to the initial point of before, would look more than 60 degrees aside from the one that is flown.
- **One group again**: `tries` is `{ [slot]: number }`. Each slot has its own stream of numbers; raising one draws that group again, around the others, which stay where they are. Only the route of the players may follow. The slots are `objective`, `close`, `guns`, `short`, `medium`, `light`, `earlyWarning`, `patrol`, `convoy`, `decoy`, `friendly`, `fighters`, `route`, `force` (what the enemy fields) and `name`; `guns2` is a second group of `guns`, and `second1` a second objective with its guard. `summary.slots` gives, by slot, the place in the batch of the operation that adds it; `meta.generator.slots`, its groups.
- **The date** of the order becomes that of the mission, since it chooses the equipment.
- **What DCS made of the first missions** (31 December 2026), and what the draw counts since. Each number comes from one to four missions, and the code says which.
  - Vehicles do not hold the speed that is written (`HELD_SHARE` in `limits.js`): nine tenths of it on a road, eight across the fields. The hours that are told are reckoned with what they hold; the speed of a force that comes to a fight is written higher.
  - Engines (`startUpMinOf` in `session.js`): 10 minutes for one or two helicopters, 16 for the Mi-8MT, a minute and a half more for each one after the second; 15 for planes, whatever their number.
  - A plane climbs at three quarters of its pace, 15 m a second (`climb.js`): the legs of its climb are slower, and its hours follow. Of the two F-4E that never went up, nobody has read the cause.
  - A flight of the AI that attacks a group hunts nothing else further than 2 km from its way: `maxDistanceKm` of the task `cas`.
- **Columns** (`roads.js`, `march.js`): none drives within 25 m of what stands there, in the mission or placed before it in the same draw (`placed`), and nobody is placed within 40 m of the road of a second column. A patrol needs open ground around (`hasRoomAround`: 800, 1,500 or 2,500 m away, any way round, all its vehicles together), or no hand could move it. When none of its ways has any, it stands beside the first that has a verge, without a route, and its first reason is `HALTED`; without a verge it is not placed, `NO_ROAD`.
- **Nothing is forced**: what finds no place is not placed, and `refused` says why. `summary` is `null` when there is no mission at all. When there is one, some codes are warnings: `DATE_OUT_OF_PERIOD`, `OBJECTIVE_NEUTRAL`, `FAR_FROM_ASKED` (more than 2 km from `near`), `ENEMY_BASES_TOO_FAR` (from a base that somebody holds, no objective is closer to the airfields given to the enemy than to ours: it is on this side of them), and for the role `flight` `TOO_FAR_FOR_SESSION`, `INITIAL_POINT_UNDER_FIRE`, `WAY_UNDER_FIRE` (`distanceM`), `WAY_OUT_UNDER_FIRE`, `BASE_UNDER_THREAT`, `NOBODY_HUNTS_RADARS`, `OVER_FRIENDS` (the only way in passes over our own troops), `FRIENDS_GONE` (`minutes`, `holdsMin`: in a fight that the user set up, ours do not last until the players come), `COLUMN_PASSED` (`minutes`: a column that was there will be further on its way), `ROUTE_KEPT`; for the role `objective`, `COLUMN_ARRIVES_FIRST` and `COLUMN_MEETS_FRIENDS`; for `escort`, why a column has none.
- `summary`: `genre`, `kind`, `year`, `budget`, `threatPoints`, `alreadyThere` (points of the enemy that was there), `unspent`, `base`, `objective` (`x`, `y`, `why`), `distanceM`, `arrivalDeg`, `network` (`terrain.roads.coverage` at the objective), `flights` (`slot`, `lengthM`, `minutes`, `underFireM`), `airbases`, `routes`, `slots`. A target on the map has no `why` of its own: its reasons are in `summary.objective.why`.
- **Who is who** in `summary.package.flights` and `summary.tuned` is said by the number of the group, and `partIn(generator, group)` of `tuning.js` is how the engine finds the part of a flight: its name is only asked in the notes of a version that did not number them. A flight that was renamed is still the one that went for a hidden battery.
- **For the briefing and the triggers**, `summary` also has: `success` (`code`: `DESTROY_OBJECTIVE`, `FRIENDS_HOLD`, `STOP_BEFORE` or `SILENCE_SITE`; `groupId` or `targetId`, and `friendsId`); `meeting` (`x`, `y`, `atS`), where and when the players find the objective, when it moves; `contact` (`stance`: ours `holds` or `advances`; `x`, `y`, where it fights; `atS`, the first shots, once the two are in range; `ratio`, `holdsMin`, `line`); `end` (`x`, `y`, `atS`), what the column must not reach, or where it halts when `success` is `DESTROY_OBJECTIVE`; `start`, the place of what moves when the mission starts; `signals` (`sentenceId`, `site`, `on`, `colour`, `menuText`). Hours are seconds from the start. The ids are references of the batch in what `draw` returns, and numbers in `meta.generator.summary`.
- **Flights that work together** (`team.js`): as soon as a flight has a `role`, is flown by the AI, or flies with others of another kind (planes and helicopters), each has a part. The order only names a flight that is there: the mission says who flies it, and the last draw what it was for, so that a team whose flights were all changed is still one. The main ones are over the objective at **H**: the helicopters, else the planes that strike, else those who hunt radars. Without a role, planes take what nobody does yet. A flight alone without a role, or several of one kind, go side by side as they always did, and none of what follows is written.
  - **Attack** (planes, when helicopters come): on the guns or the short missiles nearest to their axis, else on the objective, at H−5 (H−6 and H−4 for two more flights), from an axis at least 40° away from theirs. When the session leaves it nothing but the straight way, and that one passes over them, it gets the length that it takes to come from elsewhere, and is home later. Within 25 km of its target, where it dives, no plane passes less than 2 km from a helicopter, nor from where one is five minutes before or after (two and a half over the target itself, which the hour of the attack keeps clear).
  - **Kept apart by height**: a plane at its cruising height, at least 1,500 m above the helicopters, is kept apart from them, whatever its place and its hour. The hunters and the patrol cross their way like this, at 6,400 m and more over a hundred. It holds in cruise alone: while a plane climbs from its base or comes down to it, nothing keeps this height, and over a summit of 3,000 m it may be a little less. That is how « no plane near the helicopters » reads everywhere, in the tests too.
  - **An hour that somebody gave** to a flight, drawn or placed, is his (`opensS`; `summary.routes[].start.startS` notes ours): the others wait for it, and its way is counted in what is left of the session. When it is that of every flight that goes over the objective, everybody is set by it, however late it is: the others are there for them. When the session does not hold it, H goes without it, its points have no hour, and `OWN_HOUR` (`name`, `minutes`, `fits` when it would be home in time alone) says so; one that is in its place in time all the same keeps the hours of the team, and `TOO_SHORT_TOGETHER` says that the session is short for all of them; `lateS` in the package is what such a route leaves out: the time of its engines, and what it waits for when the others need it later. A drawn flight that players take over from the AI starts at 0 again.
  - **The support of a flight** (`for`): whoever says it is there for that one, and the engine calls it `serves`, the slot of the other. An air cover has its racetrack around what that flight goes for (another place than the objective when it opens the way), from 15 minutes before H, and 5 at least before the hour of that flight, until 20 after the later of the two; a hunter takes, of the radars that reach its way (`threatens`), the first that nobody hunts yet; an escort goes with it alone. When that flight keeps an hour or a route of its own, its support goes by them and not by H. When its author sends it elsewhere than to the new objective (`elsewhere` of `kept.js`: the point `OBJ` or `TGT` of its route, or its racetrack), everything of its support is reckoned from there: the base, the racetrack, the side of the enemy, the radars; `KEEPS_THE_SKY_OF` is then among its reasons, and `NO_RADAR_TO_HUNT` has `what: 'elsewhere'`. A support that somebody holds stays where it is: when its flight goes elsewhere, or comes once it is gone (`withoutTheirFlight` of `together.js`), it has no `forId` any more and `SUPPORT_KEPT` (`name`, `flight`, `what`: its part) says it. `SUPPORT_LATE` (`name`, `flight`, `minutes`): it is on station after its flight. Two covers of the same place turn 25 km from one another, else closer, and each at its own height (`CLOSER` in `stations.js`, `altitudeOf`): a cover never goes further for lack of room. Two escorts of flights that share a way take its two sides. A support is never of the part `main`. When the flight that it serves finds no place, in the draw or in the net, it goes too, and `SUPPORT_GONE` (`type`, `count`, `served`) says it. Without `for`, nothing of this is true: a cover is there for the objective, a hunter for the worst radar, an escort for the attack. `for` leads to a flight that serves nobody, or the order is refused (`BAD_ORDER`, `players.flights.for`). `tests/node/engine/judge_support.js` checks it all from the mission, `tests/node/engine/supports.test.js` draws from the cards of the page (`MG_DRAWS=10`: four hundred orders).
  - **One after the other**: several flights over the objective at H share a way, or its last leg. Players keep their own distances; each flight of the AI comes a minute after the one before it and a kilometre aside (`oneAfterTheOther`), so that `atS` in `summary.package.flights` may be H and one, two or three minutes. The second escort of a flight takes the other side of it.
  - **Against radars**: a racetrack beyond the range of the site that it hunts, on a side of its own, from H−12 to H+10; sooner, up to H−20, when the others come within that range before. From a minute after it is there, this site is no alert for them: `SILENCED_BEFORE` (`distanceM`) is among their reasons, and `ROUTE_UNDER_FIRE` leaves it out as well. **Air cover**: a racetrack of 30 to 50 km, 20 to 40 km past the objective, on the side of the enemy, out of every range, from H−15 to H+20; when missiles leave no such sky, further on that side (`SKY_FURTHER`, `distanceM`), and only then on ours (`SKY_BEHIND`), both said. What is hunted has a radar that guides or warns missiles (`hasRadar`), else a gun that a radar aims; never what homes on heat, whose table has a range of sight too. **Escort**: beside the attack, at its pace, from its first point to its way out; never with helicopters, unless it is one: it covers the sky instead (`ESCORT_AS_CAP`), as it does when those that it would follow fly under 60 % of its pace, or over 115 % (`OTHER_PACE`). **No racetrack shows what it is there for**: straight across the way to it, two of them would cross on an objective that nobody is told. Each leans by up to 40° to either side, and its middle slides by up to 15 % of its length (`LEANS` in `stations.js`); one that waits halfway does too. In a session shorter than 80 minutes the first two are there at H−8. Their reasons count from H (`ON_STATION`), or give the hours of the day (`ON_STATION_AT`: `fromS`, `untilS`) when it is more than an hour away or all on one side of H.
  - **H** is the first minute at which everybody can be in his place, engines counted (`hours.js`); the objective is close enough for the last ones to be home in time, and `TOO_SHORT_TOGETHER` (`type`, `sessionMin`, `neededMin`) says when it cannot be. A longer session has room for an objective further away: the mission is drawn at the length that is advised, here and in `TOO_FAR_FOR_SESSION`, until it holds. `AI_HOME_LATE` (`type`, `minutes`): the AI is not waited for. Each flight leaves from an airfield where its sort of aircraft has room, on our side; a plane, 40 km at least from the objective.
  - **The enemy answers**: who keeps the sky brings no tank but, when `extras.fighters` asks for them, fighters, from H−10 to H+10, one for one at most when the mission is normal; they are paid apart, and counted in `summary.budget`. Who hunts radars has one to hunt, before the rest is filled, or it is said.
  - **The AI** starts at its hour and is told what to do (`engageGroup`, `attackGroup` or `bombPoint`, `orbit`, `escort`); players only have the racetrack, for the map. The task of DCS comes from what the flight is told, and not from its role (`tasks.js`, with `taskServing` of the core, the rule of the screen): a flight that somebody changed keeps its weapons and its name, and takes the task that its new target asks for. A group is attacked as a group, above all when it drives; only a place is bombed. When no task would do, the flight goes without, and it is said: `AI_CANNOT_STRIKE` (helicopters know no target of the map and no building), `AI_CANNOT_ATTACK`, `UNARMED` for a type that carries nothing. A draw is never refused for it.
  - **A route that is its author's** (`kept.js`: drawn by hand, or locked) stays as it is, and its flight is in `summary.package.flights` at the hours of that route. When nobody else goes over the objective, these set H. `lateS` is what its players add to those hours to start their engines, when the route left them out. `KEPT_APART` (`type`, `minutes`): it is over the objective at another hour than the others count on; `KEPT_ELSEWHERE` (`type`, `distanceM`): it is to strike, and goes somewhere else. What it went for in the last draw is still its `targetId` as long as that stands: its route leads there, and the briefing has to know what to hide. Patrols alone have hours too: H is then only what they are set by, and no text says that somebody is over the objective.
  - **Fuel**: `BEYOND_FUEL` (`type`, `lengthM`, `rangeM`), once for each type that flies further than its range, the time on its racetrack counted.
  - What does not go together is said and stops nobody: `ROLE_NOT_POSSIBLE` (`type`, `wanted`, `why`, `year?`) when another role is given, `AIRCRAFT_TOO_RECENT` or `WEAPONS_TOO_RECENT` (`type`, `year`) when it keeps its own before its time, `NOBODY_TO_COVER`, `NOBODY_STRIKES`, `NO_RADAR_TO_HUNT`, `NO_FREE_SKY`. Nothing of this was seen in DCS.
- **A forward pad** (`farp.js`): when no airfield is near enough for a mission of helicopters, `FARP_POSSIBLE` (`distanceM`) follows `TOO_FAR_FOR_SESSION`. With `players.farp`, it is placed: 30 to 45 km from the objective, on our side, near a road and 15 km away from the enemy, with its trucks (slot `farp`). The first flight starts on it and lands on it, the others start beside it. A helicopter flight with an `airfieldId` leaves no room for a pad: on the screen, one puts the other out (`wantsPad` and `withPad` of `asked.js`).
- `summary.package` says who does what, and when, for the timeline of the screen and « Who does what » of the briefing; without it neither is shown.

```js
package = {
  atS,                                      // H: the first flight over the objective
  commonMhz?,                               // the frequency that the flights of players share, when there are two or more
  flights: [{
    slot, name, groupId, type, count, role, crew, base,   // its number finds it again, whatever name it has now
    startS, takeOffS, onStationS, untilS,   // the engines, the take-off, over its place, away from it
    key,                                    // the point of its route where its place is
    wantedS?, heldS?,                       // when it was to be there, once it no longer is; the hours that the core fixed since (section 6)
    atS?,                                   // over the objective, or over its target: only for a flight that goes there
    targetId?,                              // the group that it goes for; left out, it is the objective
    forId?,                                 // the group of the flight that it is the support of
    why,
  }],
}
```

`teamOf(state, groups)` of `src/core/team.js` is the only place that reads it, and it takes nothing for granted: a file may hold anything there. A flight is found by the groups of its `slot`, else by its name, else by its `meta.slot`; one that is no longer there, whose role is unknown or whose hours do not follow each other is left out, and fewer than two flights are no team. Its number, its base, its frequency and who flies it are read from the mission, which may have changed since. Its hours hold as long as its route agrees, since the core notes those of the new way (section 6): a flight with `atS` needs a point of its route within a minute of it, and one without it must not have been touched, or have a point within a minute of `onStationS`; else, as when another editor changed it, it is told without hours. `served` is the flight that a support is there for, as long as it stands, and `inRanks` puts each support under it, wherever the team is listed. `isMain` says that the others are set by it, whatever hour it has now: H is told in the briefing as long as such a flight is over the objective then. So the route of a flight that does not pass over the objective has no point called `IP` or `OBJ`: the briefing would tell an attack.
`commonOf(state, tables, team)` of `src/core/team-radio.js` says who no longer has the frequency that the players share, by `radiosOfFlight`: the briefing and the packages only tell one that they all have, and `NO_COMMON_FREQUENCY` names those that lost it. An aircraft whose radios have no channel for it turns a knob, and is not judged; the AI hears its own frequency alone, so one flight of players shares nothing. A draw keeps the last one as long as a flight that somebody made his own has it.
- **Heights**: when the terrain has `altitudeM({ x, y })`, radars of early warning and radio relays compare a few places and take the one that sees furthest. Without it, any place will do.
- `src/engine/why.js` lists every reason with the names of its values (`REASONS`) and every refusal (`REFUSALS`), for the texts of the screen. `src/engine/kinds.js` gives the thirteen `OBJECTIVE_KINDS` of a strike, `src/engine/genres.js` the kinds of each genre.

A template placed by hand goes through the same function as those of a draw:

```js
resolveTemplate(id, { level, layout, year, side, country, headingDeg, x, y }, tables)
  // { units: [{ type, category: 'vehicle' | 'static', part, x, y, headingDeg }], country, skill, alarm, dispersalS, threatPoints, rangeM, radiusM, moving… }
```

`templateInput(resolved, { side, name, route?, meta? })` makes the input of `place_template` from it. `part` is `site`, `support`, `guard`, `radar` or `static`: one DCS group for each, since a launcher needs its radar in its own group; when the layout is `moving`, one group for all. The year replaces what was not in service; a country that lacks a type gets its equivalent, or the group goes to the joint task force of its side: use the `country` that comes back.

**A training** (`training.js`, `carry.js`, `numbers.js`, `tuning.js`): `trainingFrom(state, { terrain, tables, random, around: 'same' | 'twin', easier?, lang? })` gives another mission, `{ state, refused, stays, left, draw }`, or `{ problem }`; the one that it is made from does not change. So that nothing of it can be read, the training is not that mission with things taken out: it is a new one, that receives what `carry.js` names and nothing else.
- **What goes in**: the date, the weather, the sides, the airfields; the flights of the side of the players, each with its aircraft, its stands, its loadout, its name and its frequency, but no route; the groups, zones, targets and scripts that are not ours, and the triggers of the file. `stays` says them, with those that aimed at the draw (`aiming`) and the pictures and sounds that go with the triggers (`files`), since they may show the real mission: that is for its author to see.
- **What does not**: everything that was drawn, touched or not; our sentences; the triggers and scripts that name something of the draw, or a trigger that cites it by its number; the goals, the drawings of both maps, the pictures and pages of the file, the texts and corrections of the briefing, the session it was planned for, and the order of the draw: `form`, objective, seed. Elsewhere (`twin`), what somebody made the objective himself, with its whole site: it is the answer. `left` counts them.
- **Nothing to play it back from.** The repository is public, and so is every stream of `createRandom`: whoever knows its text has its numbers. The place of a training is drawn with `random`, a chance from outside (that of the browser on the page) that is written nowhere, and its seed comes from the same chance: a training cannot be drawn twice. The frequencies of a team come from the number of its flights and from their rank, and not from the seed (`frequencies.js`). The notes say it (`summary.tuned`: `commonMhz`, and `flights: [{ groupId, mhz, isOld? }]`, the frequency that this rule gave to each, `null` when it is known to be that of somebody, `isOld` when a channel may still have an older one), since a flight that somebody changed keeps what an older draw gave it. A flight without a note, whatever became of its card or of its name, is worked out by `tuningIn` (`tuning.js`): its frequency is its author's when no draw could have given it, or when the last draw, played again by the rule of its version, gave another; otherwise it counts as old. As soon as one is old, or the shared one, all the flights of the draw are tuned again (`left.radios`), but for the frequencies that somebody chose (`stays.radios`). The flights are numbered from 1, the targets that stay too, and then what was placed after the draw, whose numbers counted on from its own; what the core paints or calls by those numbers follows, and so do the tasks, the links and the stocks. A number that a trigger or a script says stays, and is named (`stays.numbered`).
- **What is drawn again** is an ordinary draw, with the same order but for the place, judged by the same tests: around the same objective (0.3 to 10 km, further when the map has nothing else), or at one like it 5 to 40 km away. Where a front line parts the two sides, it is on the same side as the real one and about as far behind (`depthsLike`: on the line, less than 10 km, 30, 80, or more; the last tries take any depth on that side). The order of the draw has it as `objective.behindM`: nobody asked for that place, so the rules of an ordinary draw hold there, and what is across the line is said with `what: 'training'`. A bridge or a runway may be the same one, with what defends it, when there is no other near: from its second try, the training is asked beside another one within 10 km, when the map has it. Elsewhere, a runway is only taken when two others are as near to it as the real one may be: else the objective is of another kind. A try is thrown away when a flight has not stayed on its base, or when anything stands to the metre where something stood. Sites are numbered from 51, so that no name is that of another.
- It says what it is: `summary.training`, its title, and the first line of the context in the briefing. `OTHER_KIND` is told to whoever makes it and not written in it, since it says what the real objective is not.
- **What can still be worked out**: the base, the aircraft, the hour, the genre, and a ring around the objective of the training. Several trainings of one mission cut that ring down: the page says it. And the generator is public: whoever draws hundreds of missions from the same base, of the same kind, and bets where most of them fall in the ring, does better than chance, above all for what is rare on a map, a bridge or a runway. As long as the base and the kind stay, nothing prevents it.

`tests/node/engine/leaks.js` opens the file as a stranger would, and looks in every entry for the places, in metres and in grid squares, and for the names of the real mission: whatever a mission learns to hold from now on is a secret there until `carry.js` names it.

**The templates of the user** are `OwnTemplate`s of `src/core/templates-own.js`, pure: made by `copyOf` (one of ours), `templateOfGroups` (groups of the map) or `emptyTemplate`, changed by functions that each give another one, written and read by `templatesFile` and `readTemplates` (`dcs-mission-generator-templates-v1`). **What is made can be placed, kept and read again**: `templateOfGroups` refuses the rest at once, with the reason, and `readTemplates` gives `{ templates, broken }`, so that one that is spoilt is named and does not take the others with it. A static that our tables do not know keeps its `look`, the fields that DCS draws it with in the mission it comes from (`src/core/looks.js`, `UnitView.look`). `asTemplate` puts one in the form of `templates.json`, and `workOut(template, options, tables)`, which is `resolveTemplate` for a template at hand, takes it from there: it is placed by the same operation, and the ground judges it the same. Two things differ: neither the year nor the country changes a vehicle that the user chose, and it may have more groups than ours (`part5`, `part6`…). `meta.template` of its groups is then an id that only this device knows: a group is shown by its name.

A draw goes through one file per stage: `order`, `clean` (the last draw goes away), `mission` (what is there) and `world` (what the stages read), `bases`, `objective` (with `contact` or `march`, by genre) or `given`, `front`, `story` (what happens and when), `force` (what the budget allows), `airfield`, `defence`, `roads`, `friends`, `fighters`, `flights` and `route`, for a team `team`, `tasks` (what the AI is told, and the task that lets it), `together` (what the others go for, and their ways), `stations` (racetracks and escorts), `kept` (the routes that are not ours) and `hours`, `farp`, `operations` (with `clean`, the only one that knows the names of the operations). What the checks share with the generator is in the core, so that there is one table and one rule: `src/core/limits.js` holds every limit, with its reason; `src/core/threats.js` is the only place that says whether a weapon counts, and how far; `src/core/budget.js` says what an enemy weighs and what players can bear.

**The ships of the mission** (`src/engine/decks.js`). `mission.decks` holds those that somebody has put, read like airfields without a runway whose id is that of the unit under zero: `airfieldId: -12` in an order is the deck of unit 12, and `summary.base.airfieldId` says the same. They are bases for the planes that their deck takes, never for a helicopter, and come first when nothing else was asked. The line between the sides does not look at them, and the draw puts none.

**Helicopters on a ship.** Every deck takes them when somebody chooses it for a flight (`airfieldId` under zero), as many as it has `places`: one that has too few is `BASE_FULL`, and the flight goes elsewhere. By itself, the draw only sends them from a ship that is made for them (`isForRotors`: an amphibious one, or a carrier with a flat deck), within 60 km of the objective, when nobody is on it and no plane of the order could use it. The objective stays on land; the initial point may be at sea, when the coast leaves no other way than the one they come by. For a support on a front line, the places of the line that count are those ashore (`fightsFrom`). Over the water their points are at 100 m above the sea, elsewhere 100 m above the ground. The ship sails on meanwhile: the way back is reckoned to where it will be (`whereAt`), the point `SHIP` marks that place once it is more than 2 km from the start, and the briefing says it. The landing after it stays tied to the ship, which DCS follows, and is written where the ship starts from: `wayLengthM` leaves that last leg out.

**The flotillas** are in `data/tables/flotillas.json`, kept by hand, in the form of `templates.json` with the part `ship`: `everyTemplate(tables)` gives both lists, `isFlotilla(template)` tells one. `speedKmh` is its speed, `rescue` that its first ship may have a helicopter. A ship that is not in service yet gives way to an older one (`replaceBefore`), or to nothing. The generator uses none of them.

## 9 · Checks — `src/core/checks.js`

`check(state, { terrain, tables })` gives `[{ code, state, why, ok, severity, params: { found }, refs }]`: every check, once, with all that it found. It is run after every operation. `blocking`: DCS refuses the mission or spoils it; `warning`: it is for the user to decide.

`state` is one of three, and `ok` is true for the first alone:

- `good`: somebody looked, and found nothing;
- `toSee`: `params.found` says what, one item for each finding, and `refs` the things that it is about;
- `notLooked`: nobody could look. `why` says what lacked: `noTerrain`, `noGround` (a map without its ground, section 7), `noTable`, `untouched` (a mission that was opened, where nothing was changed yet), `noPlayers`, `noObjective`, `noRoute`, `dynamicWeather`, `unknownType`. The sentence is `check.notLooked.<why>`.

What our tables know is judged; what they do not know is never good. `unknownType` says that a check found nothing wrong, and met types that it could not judge: `params.types` names them, for the sentence `check.notLooked.unknownType.named`, and `refs` their groups. No ship has a range in our tables, nor has a type that a mod brings; many types have no year.

`check_mission` gives `findings`, what is `toSee`, and `notLooked`: `[{ code, why, types? }]`. Groups that come from the file and were not touched are never judged, but for a flight whose airfield changed hands here, and for what the players meet.

**`NEEDS_MODULE`**: DCS has some ground types only with a module (`module` in `vehicles.json`: `wwii` or `supercarrier`); for whoever has not got it, it puts another vehicle there and says nothing. `vehicleTypes(tables, modules)` of `src/core/tables.js` and `list_types` leave them out unless `modules` asks for them, and the check says the ones that were put here. A module that the mission already needed when it was opened is not judged.

**The tasks**: `TASK_OUT_OF_PLACE` finds what the DCS editor would take away, and `WITHOUT_TARGET` a flight without a player that attacks, escorts or intercepts, and was given nobody. `TARGET_GONE` says what a group names in its tasks or its links and that went away since the mission was opened (`what`, `index`: the task and its point); `NAMED_BUT_GONE` says the same of the triggers and the stocks.

**What the players meet** is in `src/core/player-checks.js`. As soon as a flight of players was put or changed here, all the flights of players are looked at, against all the enemies, those of the file too; when only enemies were put, the players of the file are looked at against these alone. The weights, the budget and the ranges are those of the generator. An objective that drives is met where its way comes closest to the points of the flight; the time that a flight waits on the ground for the hour of its first point is not counted in its way.

| code | what it says | an item of `found` |
|---|---|---|
| `BASE_UNDER_FIRE` | players start within the range of a missile of the enemy | `name`, `by` (names of groups) |
| `ROUTE_UNDER_FIRE` | their way goes through such a range, further than the generator would let it; what covers the objective does not count on the leg that attacks and the one that leaves | `name`, `distanceM`, `by` |
| `TOO_MUCH_THREAT` | the points of the enemy that they meet, against their budget | `points`, `budget` |
| `NO_ONE_FOR_SAM` | a missile of medium or long range, and no aircraft of players that hunts radars | `names` |
| `TOO_FAR` | a way longer than the fuel lets, or than the session (`src/core/session.js`, the rule of the generator) | `name`, `lengthM`, `why`: `fuel` (`rangeM`), `time` (`minutes`, the session that it takes, and `sessionMin`) or `distance` (no session is long enough) |
| `OBJECTIVE_OFF_ROUTE` | a flight on a strike with no point within 2 km of the objective, or of the road of a column; or, when no flight of players goes there, the nearest one. Those of its own side are not asked, and a flight of a team goes for its own target | `name`, `distanceM`, `why`: `nobody` for the second |
| `HELICOPTER_WIND` | helicopters of players, and more than 20 kt on the ground | `speedKmh` |

**What puts it right.** An item of `found` may have `fix`, `{ op, input }`: the operation that does it. The line of the check then has a button, whose text is `check.<code>.fix`. `CHANNEL_APART` has one (`name`, `frequencyMhz`, `mhz`, `channel` as the cockpit calls it), and `NO_COMMON_FREQUENCY` (`name`, `mhz`) one for each flight. `MODULATION_APART` has one too (`name`, `radio`, `channels`, `modulation`, `wanted`): it looks at every flight of players, those of the file as well, since only a file can hold it.

Those of the tankers are in `src/core/refuelling.js`. `NO_TANKER` (`name`, `type`, `takes`, `why`: `none`, `other` or `never`) is a flight that is told to take fuel and that no tanker of its side can serve; `TANKER_OUT_OF_REACH` (`tanker`, `knots`, `altM`, `low`, `high`, `topM`, `why`) is one whose tanker flies where it cannot stay behind. What nobody knows is not blamed: it goes in `unknown`.

Those of the flights are in `src/core/flight-checks.js`. `RUNWAY_SHORT` (`base`, `lengthM`, `type`) is a plane that leaves from a runway too short for it, or comes down on one; the lists of bases say it as well, and refuse nothing. A stand is known by its place: several of an airfield may have one name painted on the ground (`UnitView.stand`), and their numbers (`standId`) change from one version of a map to the next. `TRIGGER_TO_SEE` and `SCRIPT_TO_SEE` give what `sentenceProblems` and `scriptProblems` find: `params.code` says what.

## 10 · The page

`src/ui/rp.js` wraps the Route Planner, with `src/ui/rp_ground.js` for the ground that the view in 3D reads and `src/ui/rp_lists.js` for its lists (search, buttons of categories); no other file names one of its globals. The `/* global */` comment of each lists the names it uses: the build fails if one is missing from the pinned commit, or if it uses one that is not listed. `build_mission_generator.py` changes the text of the Route Planner by a closed list of named retouches, each found exactly once.

| file | what it holds |
|---|---|
| `src/main.js` | the lists of panels, tools, starts, outputs and commands on the map: **the only file where a part is plugged in** |
| `src/ui/session.js` | `app.session`: what the map and the panels share about the open mission (below) |
| `src/ui/app.js` | what the parts share: `app.store`, `app.session`, `app.work` (`{ id, fileName, intel, side }`: what is known of the open work and is not in the mission), `app.terrain`, `openMission(store, work)`, `closeMission()`, `setWork(changes)`, `setTerrain(terrain)`, `show(view)`, `onChange(fn)`: 'mission', 'state', 'selection', 'tool', 'offer', 'terrain', 'view'; nothing during a gesture. `view3d`, `in3d`, `setView3d(lent)`: the view in 3D lies over the map, and what it lends the panel and the bar |
| `src/ui/shell.js` | the frame: tabs, panel, foot, commands on the map |
| `src/ui/kit.js` | the bricks: button, card, section, text, number, slider, choice, list, window, confirmation, message. The `body` of a section may be a function: it is called when the section first opens |
| `src/ui/i18n.js` | `t('key', { n })` |

**How it is dressed.** The colours come from the tokens of the eight themes of the Route Planner; `src/page.css` makes ours out of them, and the panels take their edges, their tints and their rounding there (what lies on the map keeps the colours of the map in every theme):

| token | what it is for |
|---|---|
| `--mg-line`, `--mg-edge` | between two things, and it may be pale; around what is touched, 3:1 at least on every surface, in the bar and on the map too |
| `--mg-chosen`, `--mg-hover` | the accent seen through. What is chosen has the first one and a bar of three pixels: one rule reads it from `aria-selected`, `aria-checked`, `aria-pressed` and `aria-current`, so that a new choice only has to say its state |
| `--mg-radius` | one rounding a theme: 4 px in the two of the Chart room, 2 px elsewhere; a circle stays a circle |
| `--mg-side-red`, `-blue`, `-neutrals` | the marks of a side in the panels, by day those of the map; the NATO symbols keep their own colours |

The title of a list is never paler than its lines. An icon has one meaning (`src/ui/dom.js`): a new notion takes a new drawing, on the grid of 24, with a line of 1.75 and round ends. The fonts of the two Archives themes are in the page of Mission Plan, not in the Route Planner: the build takes them from the clone (`ARCHIVES_FONTS`), and their licences are in `assets/fonts/`. `tests/browser/panels/test_dress.py` measures all this in the eight themes. The front views of the aircraft come from the clone too (`views_data`): each drawing as it is, packed alone, 0.4 MB in all. They are packed once, by `tools/pack_views.py`, into `assets/views/drawings.json`: two builds of zlib do not give the same bytes, so the build never compresses. It unpacks each one and stops unless names and bytes are those of the clone. They are Goldwolf's, outside the licence of the repository: his name is in the window, in « About » and in the README, and the build stops if `LICENSE.md` of the clone is no longer `assets/views/LICENSE.md`.

**The session.** The map does not know the panels, the panels do not know the map: they meet in the state and in `app.session`, made by `openMission`.

```js
session.run(op, input, labelKey)     // store.run, and the refusal said in one sentence (`refusal.<code>`); a field that says it itself calls store.run
session.gesture(labelKey)            // store.gesture; a label is the key of a text, translated when it is shown
session.selection                    // { get(), set(ref | null), subscribe(fn) }; ref: { kind, id, point, alone }, point: place of a waypoint in the route, or null;
                                     // alone: this group without the rest of its site
session.many                         // { get(), set(ids), subscribe(fn) }: the ids of several groups in hand. Never with a selection: one empties the other
session.tool                         // { get(), set(name, options), subscribe(fn) }; get() gives { name, options }; each tool keeps its options
                                     // 'choose' has { addPoints }: true while each tap adds a point to the route of the chosen group, and { several }:
                                     // true while each tap adds a group to those in hand, or takes it out
session.offer                        // { get(), set({ from, to, take } | null), subscribe(fn) }: the place that the map offers instead of one that
                                     // was refused; `take()` puts the thing there. It empties itself as soon as anything else changes
session.show(ref)                    // the map goes there; with { way: true }, it shows the whole route of a group, and the oval where it waits
```

The tools: `'choose'`, `'unit'`, `'template'`, `'building'`, `'target'`, `'flight'`. A selection empties itself when its thing goes away.

**What is in hand** — `src/ui/held.js`. A site that stands in several groups, one group, or one unit: `heldBy(session)` says which. The whole comes first, always: the first touch on any mark of a group gives its site or the group, the next one goes a step closer, to what is under the finger; what was just put, or chosen in the panel, is touched whole first. A unit moves alone only when it is the one in hand. `stepBack(session)` is one step back, for the button of the bar, Escape and a tap beside. After it has put something, a tool gives its place to `choose`, with the whole in hand, unless its option `inARow` is on; a touch on what is there already chooses it with every tool that puts things.

**Several in hand** — `src/ui/several.js`. While `several` is on, a tap adds a group (its whole site, or all that a folded symbol stands for) or takes it out, and a drag that starts on the ground or on a group that is not in hand draws a frame; two fingers still move the map. With a mouse, the Shift key does both without the button. A drag of one of them, or of the disc in their middle, moves them all; the handle of the disc turns them around the middle. While the hand moves, only a picture of their symbols goes along (`carried.js`): the operation runs once, at the end, since with a hundred groups it takes longer than the time between two images. What stays where it is (locked, on the parking of a base, tied to another) does not stop the others, and the message at the end counts it. The panel chooses a whole side or a whole kind, and gives the settings of one group to the others.

**The map** — `src/ui/map/`. `map.js` makes one `scene` out of the state, the selection, the tool and the view, and gives it to each layer; a layer touches only what is not as before. A view of the core that did not change is the same object, so what is drawn from it is kept.

| file | what it holds |
|---|---|
| `things.js` | what is shown (groups and targets), what folds under what, the range of a threat; pure |
| `zone.js` | the zone of the sentence that is open: its size, and the handle that slides it |
| `look.js` | the colour of a side, the symbol of a group; the lists of the panels draw the same ones |
| `marks.js` | marks kept by key: `groups.js`, `units.js`, `handles.js`, `labels.js` are made of them |
| `routes.js`, `threats.js`, `outlines.js`, `orbits.js` | lines, circles and shapes, which nothing can touch; `orbits.js` works out the oval or the ring where the chosen flight goes round, from its `orbit` tasks: its width is supposed |
| `hands.js` | the finger, the mouse and the arrows on a mark; `data-grip` says what the mark holds |
| `folded.js` | the list of what is folded under a symbol: a tap chooses, it never zooms instead |
| `touch.js` | what a touch on a mark chooses |
| `contour.js` | the line around what is in hand; it can be touched, and is the whole |
| `handles.js` | the points of the route in hand, and what turns it; a point that lies on its own group gives way to it, unless the points are in hand |
| `gestures.js` | what a drag does, on the map and in the view in 3D: one operation of the core, run again at each step; when it ends where nothing goes, the closest place that takes what is moved is offered |
| `hint.js` | the words next to the hand: how far it went and where to (`wayText` of `src/ui/units.js`), or why it cannot go there |
| `place.js` | `put(app, pos, order)`, for each tool that puts something: tries the place turned one way and another, then offers the closest one |
| `room.js` | where something that was refused could go, within 3 km: rings around the place, and before them the roads for a column. The operation itself decides, in a dry run; pure |
| `offer.js` | that place on the map, with its distance: a touch on it, or on the button of the message, puts the thing there |
| `lift.js` | moves the map just enough for what was chosen to stand above the editing bar |
| `again.js` | two taps in the same place are for the same thing, even when the first one made the bar grow or the map slide |
| `drawings.js` | what is drawn by hand: it belongs to the mission (`set_drawings`), the Route Planner only shows it; the overview of the mission counts what is seen here and goes on the F10 map |
| `labels.js` | the names, each where it has room, never over another nor over that of a drawing; on a small map the flights bear their numbers |
| `profile.js` | the ground profile of the Route Planner follows the chosen group; `profile_data.js` (pure) says what it is given: the route, the road under it, what fires on it, our terrain when the relief of DCS does not answer |
| `profile_lent.js` | how it is given: its functions read our route in the place of its own for as long as each of them runs, so that it never keeps, draws or saves ours. The line of a flight that keeps a height above the ground is drawn again here, over the relief |
| `scenery.js` | what is already on the map of DCS near a point; pure |
| `several.js`, `carried.js`, `frame.js` | what a drag does to several groups, the picture of them that goes along, the frame that takes them |
| `tools/` | the six tools |

**The view in 3D** — `src/ui/view3d/`. It lies over the map and shows three kilometres around the chosen thing, or around the middle of the map: the relief of DCS, the map that is shown, the buildings, the units. When what is chosen is not on its table, it goes there. WebGL 2, without a library; no picture is drawn while nothing moves, and closing it gives the context back.

*One logic, two views.* The view changes the mission by the gestures, the tools and the bar of the map, and adds only the point of the ground that is under the finger (`view.pointAt`): `edit.js` gives it to `createGestures` of `src/ui/map/gestures.js`, which runs the operation, says the refusals and makes one step of undo, and to `tapGround`, which is the tool in hand. What decides of a move belongs there, never here. `app.view3d` says that the view is open: the bar then keeps the tools that have `in3d`, without what only the map shows (routes, bases, several groups), and the map waits for the end of a gesture to be drawn. The mode is that of the map: in « Read », a drag turns the view. What is dragged past the end of the table stays on its edge, `view3d.edge` says so beside the hand, and once it is put down the eye goes after it, and the table with the eye.

*The ground stays, the table goes.* The frame of the view is fixed for as long as it is open: x and z are metres from where it was opened (`place.centre`), and only the camera moves. The ground is made of pieces of 750 m (`Place` in `place.js`), each with its heights, its picture, its buildings, its trees and its meshes. `place.follow` is told at each picture where the table is: it asks for the pieces that are going to be needed, 250 m around and one kilometre ahead, works on them 8 ms at a time (`breath.js`), and lets go of those that are far behind. What comes is added and changes nothing of what is there, neither the eye nor the heights: a piece takes its slopes from the points beyond its edges, and its picture goes a little beyond them, so that no seam shows. Where no piece is yet, the country in large steps is drawn; it is asked for again every 2.5 km.

The table is a square of that ground around what one looks at: `camera.compute` puts it there (`ground.table`), the shaders cut the ground along it and leave out the things beyond it (`uTable`), and its sides are written again at each picture (`sideNumbers`). What counts is what is on it: `ground.table.holds`.

*What a hand holds stays under it.* `camera.grab(pixel)` takes a point of the ground, `camera.carry(pixel)` brings it under another pixel, whatever the relief: fingers, mouse and arrows all go by there. `camera.lift` is the middle of what the words and the bar leave of the picture: one turns and comes closer around it, and the table is there. When a bar grows, `camera.leave` moves that middle; once a hand has been there (`byHand`), the ground stays where it is.

*Little lies over it.* The view lends the page two live elements (`app.in3d`): the line of facts, that the panel of the group takes in, and the button that looks from the unit, that the editing bar takes in. While the panel shows that line, the view has no card of its own.

While something moves on a slow device, `stage.js` asks for fewer pixels, and the renderer for less detail (`quick`); only the pieces that are in sight are drawn, and the shadows of what does not move are kept.

| file | what it holds |
|---|---|
| `command.js`, `view.js` | the command on the map; the view: what it follows, what is done in it |
| `edit.js`, `handles.js` | what one changes in it, with the gestures and the tools of the map; the handle that turns, the place that is offered |
| `place.js` | what does not move: gathers the ground, its map, its buildings, its woods, piece by piece ahead of the table, and says what is lacking |
| `ground.js`, `buildings.js`, `trees.js`, `units.js` | each of them in the frame of the view: x east, y up, z south, metres from where it was opened; pure |
| `sight.js` | is a unit in sight, and what hides it; pure |
| `camera.js`, `vectors.js` | around the table, from a unit; pure |
| `shape.js`, `models-ground.js`, `models-air.js` | the brush, and the volumes made with it; pure |
| `picture.js`, `board.js` | the canvases that lie on the table and around it |
| `stage.js` | the canvas, what draws on it, the eye and the hands, and when a picture is drawn: the window of the templates uses it too |
| `renderer.js`, `meshes.js`, `shaders.js`, `gpu.js` | one picture: what is drawn, from which numbers, by which programs, through WebGL |
| `hands.js`, `pad.js`, `labels.js`, `card.js`, `notes.js` | the finger, the mouse and the keys; the arrows on the screen; the names; the line of what is chosen and the scale; what is said for a moment, then kept under an « i » |
| `commands.js`, `landmark.js` | the buttons in the corner; where one goes when nothing is chosen |
| `breath.js` | long work in short pieces |

`rp_ground.js` gives it `reliefAround(centre, sideM)`, the altitudes of the relief tiles, and `pictureOfGround(centre, sideM, sizePx)`, the map that is shown as a picture with the north of DCS up; both answer null without a network. The view then takes `terrain.altitudeM`, or a flat ground, and says so.

`data/tables/unit_sizes.json` holds the box that DCS gives each type (`boxesM`), our shape for it (`types`, `families`, `roles`), and the kinds of buildings of the map by their footprint (`scenery`): DCS does not say how high these are, so their height is supposed, and the view says it. A new type needs a line there only when the shape of its family does not suit it.

**The panels** — `src/ui/panels/`. Each draws itself whole from the state, and changes it by `tryTo` (a field says the refusal under itself) or `act` (the foot of the page says it), both in `run.js`.

| file | what it holds |
|---|---|
| `mission.js` | which of these is on the screen: the home page, the order, the list, the chosen thing |
| `list.js`, `level.js`, `checks.js`, `far.js` | what is in the mission, how hard the draw is and one step easier or harder (`generator.atLevel`: the same seed), and what is wrong with it; what the draw says of a way that is too long, in the list and in a flight, with the button that places a forward pad when one would do (`generator.fromPad`: the same seed) |
| `group.js`, `flight.js`, `route.js`, `units.js`, `orders.js`, `target.js` | the settings of what is chosen |
| `asked.js`, `order_form.js`, `order.js` | « Generate… »: what is asked of the generator, its form, then the draw: tried before it is written, one step of undo, and it waits for a terrain that is on its way. Each card of `order.form` notes the group that it became (`placed`, by `withPlaces`): `lastForm` leaves out those that are no longer on the map, so that taking a flight away takes it out of the order, and undoing gives both back. The cards of an older order are bound when it is opened (`withOldCards`): by the place that each had, else by what it is made of. A card asks for what its group has become. An order keeps somebody to fly: `outOfOrder` says which card stays all the same. An order of the 0.5.0 or before had a main flight, a set (`preset`) and a box (`withFlights`): `ofToday` reads it, its main flight is one of players like another, and those of the AI that can help it become its support |
| `drawn.js` | the message after a draw: what is new, what stayed, the sentences that follow the objective or need a look (`sentencesAfterDraw`), and the way back |
| `cards.js` | the flights of an order, in one list (`order.form.flights`): those of players, all of the same rank, those of the AI that serve one of them (`for`, its place in the list), and those of the AI that serve nobody. Whoever takes a card away goes through `onlyThose` or `withoutFlight`: its support goes with it, and the places are counted again |
| `order_players.js`, `usual.js` | « Player flights », after « Mission » (genre, side, period, length): one card each, « Flight 1 », « Flight 2 »…, none before the others, and maybe none at all: aircraft, number, role (that of the genre when nothing is said), what the AI does for it, base. One box for each support that makes sense for the role (`supportsFor` of `cast.js`: nobody covers a cover, nor goes beside helicopters), with a sentence; ticked, it says in what the AI comes, which can be changed; one that the side has no aircraft for that year is greyed, and says from when. The page speaks to who makes the mission, never to a pilot, and names no aircraft (`tests/node/ui/for_everybody.test.js`). Nothing has to be chosen: a flight whose `type` is null is left to the draw. The device keeps the genre, the side, the period and the length that were chosen last (`usual_v1` of the local storage: `withUsual` fills what `freshOrder` leaves null, `noteUsual`), and the last five aircraft used (`noteTypes`), « Recent » in the lists, that of the « Flight » tool too. When nobody attacks, it is said, with a button that adds an attack of the AI (`lacksAttack`). The card of a flight that somebody changed or locked (`heldCards` of `asked.js`) cannot be changed: `held_card.js` says why and gives it back to the draw |
| `order_flights.js`, `order_card.js` | « Other AI flights », folded: those that serve no flight in particular; then what all the cards have in common, their fields and the line that sums them up. `roleOptions(type, year, tables)` of `src/core/roles.js` says which roles a type can have that year, and what keeps it from the others. A flight that was equipped since the last draw goes back in the place of its card (`flightsOf` in `asked.js`) |
| `cast.js` | who flies what nobody chose. `FLOWN` is the table of the aircraft, by side and role, with the last year of each; the first one comes from the tables. The number of the draw picks among them, and the card notes it (`cast`). `roleFor` says what a flight does: what was chosen, else what the genre asks, or what its aircraft can that comes closest. `withAi` adds a flight of the AI; `recast` follows a change of the genre, the side, the year, the number or a flight: what was cast is cast again, what somebody chose stays as long as its side does and it can do it, and a support that makes no sense any more goes. `withAircraft`, called by `engineOrder`, casts a flight of players that was left to the draw, by the genre: planes, and helicopters too for close support and interdiction, unless it has an escort. It keeps that aircraft at the next draws, as long as it suits. The order holds the types, and the role of each as soon as several work together: the generator casts nothing, and an order kept in a mission is read as it is |
| `cover.js` | a role that keeps the sky ticks the enemy fighters of the order (`withFoes`), and the page says who will be met, or that nobody will: the draw obeys the box. `withCast`: another genre, side, year, number, role or aircraft casts what the AI flies again (`recast`); another number does not once the flights were drawn |
| `../late.js` | what is said under the hand of a flight that a gesture has made late, with the button that sets the others by it: on a phone, the timeline is in another tab |
| `../map/bases.js` | another base for a flight: its symbol, or its landing point, dragged onto an airfield that draws it in, or « Base… » of the editing bar and a touch, with `pickOnMap`. `src/ui/bases.js` says how many places each base has for it, why one is refused, and gives the operations of one batch: the start, the landing, or both for a flight that comes home. The panel « Start » gives the same |
| `timeline.js` | the hours of the flights that work together, one bar each around H, in the order in which they arrive, each followed by its support; folded at first when there are more than three, unless one of them is late; a bar chooses its flight, and follows the hand that drags one of its points. One that is not there in time is in amber, with by how much, and a button that sets the others by it. The panel of a flight of the team has it too. `noTimeline`, there and in the briefing: why there are none, when the main one keeps a route of its own |
| `equipment/` | what a group has and is told: one folded section each, whose summary is enough most of the time (below) |
| `settings.js`, `briefing.js` | two other tabs; `briefing/`: the lines, the threats in columns (`threats.js`: each is a sentence that is corrected like the others), who sees the drawings on the F10 map, the map, the notes of whoever runs the mission |
| `triggers/` | the tab of the triggers: `panel.js`; `sentence.js`, a sentence of ours whose blanks are its buttons; `blank.js` and `spot.js`, the choice that opens under it, and the finger on the map; `new.js`, the twelve as they would read here; `offered.js`, what suits a draw; `file.js`, those of the file; `of_group.js`, the section of a group; `words.js` and `write.js`, how a sentence reads and how it is written |
| `scripts/` | the scripts of the user, a section of the settings |
| `templates/` | the window of the templates: `filters.js` and `footprint.js` (pure), `plan.js` from above and to scale, `preview.js` in 3D, `shelf.js` those that the device keeps, `editor.js` and `hands.js` to change one |
| `weather/` | the weather in the settings: `section.js` (its three ways), `clouds.js`, `sky.js` (the drawing of a preset), `wind.js`, `air.js`, `centres.js` with its `chart.js`; `sun.js` is a line of the date |

| file of `equipment/` | what it holds |
|---|---|
| `scope.js`, `copy.js`, `carried.js`, `weapon_names.js` | which aircraft a setting is for, all of them or the one in hand; what gives its own to the others: all that passes, and in words what does not; what each of them has, read from its file; the short names of its weapons (`short` in `loadouts.json`, else the name of DCS cut) |
| `load.js`, `load_fields.js` | on the sheet: the card with the aircraft in small, which opens the window, then what is ready, the fuel and the counts in a folded section. `giver` gives something to the aircraft of a scope: `TOO_HEAVY` comes with its two ways out, under the control that asked. A flight whose role changed is offered the loadout of the new one, and keeps its own until it is taken |
| `load_window.js` | the window « Loadout… » (`openLoad`): one object that draws itself from the state after each operation, an undo too, and closes when its flight has gone. Its scope (`unitId`) is its own: the selection does not move under it. `told` is what the last choice did to other stations: it is said on them as long as they are as it left them |
| `craft.js`, `stores.js`, `views.js` | the aircraft from the front, the sign of a weapon by family, the drawings. `cellsIn(width, count)` sets the buttons of the stations in one to three rows: with the names of the weapons from 96 px each, else with their signs, 44 px at least. `views.js` unpacks a drawing of `globalThis.MG_VIEWS` when it is first shown, says which types share one (`SAME`), and finds the opposite station by its place (`mirrorOf`) |
| `points.js`, `pylons.js` | the list of the stations, or the weapons of one, by family, with a search. `outcomeOf` says what a choice does before it is made, with `withWeapons` of `src/core/loadouts.js`: what leaves because it does not go with it, what comes because it is needed, whether the opposite station follows. No choice of the window is refused by `requirePylons` |
| `livery.js`, `callsign.js`, `radio.js`, `fittings.js`, `start.js` | the livery, the callsign and the numbers, the frequency and the channels, the settings of the type, the start and its hour. `baseOfDraw` gives a flight back the base that the draw had noted for it (`summary.routes[].start`) |
| `stock.js`, `stock_amounts.js` | what a base offers to players, and how many: the types that are counted apart, and one number for all the others |
| `hours.js` | an hour to type, by the clock of the theatre, where the core counts seconds from the start of the mission; up to 12 hours after it, the next day included, which is said |
| `conduct.js` | the options of the AI, from the start or from a point of the route |
| `support.js` | the circuit of a radar aircraft or of a tanker, how it is called and found, its escort, and whom a tanker serves |
| `tasks.js`, `task_card.js`, `task_fields.js` | the tasks, point by point, each a sentence; the settings of the one that is open are drawn from `taskParams()` |
| `jobs.js`, `words.js` | what each task needs, starts from and goes to; the role that serves it (`roleFor` of `src/core/job-roles.js`): that of the flight if it does, else the best for the target (`SERVE`: ground, radar, ship, aircraft), for DCS allows more roles than those that make sense; its sentence (`job.<name>`, `job.<name>.ask` in the list), and whether a real mission has shown it (`isSeen`) |
| `pick.js`, `target.js` | something shown with a finger on the map: `pickOnMap(app, { text, onTouch })`; while it lasts, the map chooses and moves nothing |

A task of the core with a new param needs a brick in `task_fields.js`, and in `job-forms.js` the DCS fields that it writes (`WRITES`); one that has no brick keeps its value. The card gives `change_task` only what changes, so what it does not show stays. A task or a condition that we do not know is only shown, with its name of DCS.

| file of `src/ui/` | what it holds |
|---|---|
| `hand.js` | what the user is doing while the page is written again: a panel waits until he has reached the next field, or finished the word that he types; then the field in hand, its caret, its place on the screen and the texts that were refused are found again in the new one. A field needs a `name`, or a label of its own. An hour or a day is heard when it is left (`whenTyped` of `kit.js`) |
| `sets.js` | what was put as one thing and stands in several groups, by the `site` of a draw or the `set` of a template: one line, moved and taken away whole unless one of its groups is in hand by itself |
| `sortable.js`, `pads.js` | a list whose lines are put in another order, by a finger, the mouse or buttons; the pad under a point, and a flight that comes down on it |
| `held.js` | what is in hand, and how it is taken (above) |
| `keep.js` | the work keeps itself on the device a moment after each change, and comes back when the page opens again; a tab never writes over what another one wrote without asking, and the oldest works go away only once they are read again, never while a tab has them open |
| `map/theatre_list.js` | the list of the maps in families: with their ground, without it, and those where nobody can place a point |
| `about.js`, `terrain_sources.js` | the legal notices that the licences ask every interface to keep, and the sources of the terrain, in the language of the page |
| `terrain.js`, `device.js`, `sha256.js` | the terrain, from the page, the device, the network or a file; the database of the browser |
| `hand_over.js`, `mission_plan.js` | « Open in the Briefing Generator »: where Mission Plan is, by the address of this page (the folder next to it, or the public one), and the three messages of `formats/README.md` of Mission Plan, heard from the window that was opened and from its origin alone. Every end that is not « received » gives the file |
| `finish.js`, `told.js` | « Save… »: the four files, named by `datedName` of `files.js` (the mission or the file it comes from, then the day and the hour of the device), and what the players are told of the enemy |
| `training.js`, `panels/order_training.js` | the training, that « Save… » gives, and the order too, as a kind of mission with its flights of players and those of the AI, once a mission is drawn: around the same objective or elsewhere, as hard or one step easier; what stays in it is said first |
| `refusals.js`, `why.js` (the reasons of a draw, measured again once something has moved), `cited.js`, `words.js`, `titles.js`, `names.js` | the words for the codes and the values of the core |
| `undo.js` | one step back or forward, and the message that says which; the way back that a message offers |
| `first_mission.js`, `first_pictures.js` | « First mission », opened from « About »: five steps, each with a small drawing of our own screens |
| `search.js`, `search_words.js`, `lists.js` | one rule for every search: the lists that the Route Planner draws and its search of the map (`searchBy` of `rp.js` gives them ours), the templates, the groups of the file. The start of a word, without accents, capitals nor hyphens; other names of the same thing, by language; what sounds alike; then, only when nothing answers, the middle of a word or one wrong letter from six letters on. A new name goes in `search_words.js`: `tests/node/ui/search.test.js` refuses one that finds nothing, and counts, family by family, what comes and should not |
| `units.js` | distances, heights and speeds in the units of the Display menu: `distanceText(metres)`, `wayText(from, to)` (« 2,0 km au 090° »), `heightText(metres)`, `speedText(kmh)`; `heightField()`, `wayField()` and `speedField()` for what is typed. No other file writes « km », « NM », « m » or « ft » on the screen; what is exported does not follow this setting |

A refusal, a warning, a check, a reason of the generator is a code: `refusal.<code>`, `warning.<code>`, `check.<code>` with `.wrong`, `why.<code>`, `draw.<code>`, `told.<code>`, and `.<why>` for a more precise one. `tests/node/ui/codes.test.js` fails for a code without its sentence.

`src/ui/actions.js` (take away, copy, one unit more or less), `src/ui/retarget.js` (what goes away was the target of a flight: another one in the same step, the closest to the objective or shown on the map with `session.pickTarget`) and `src/ui/countries.js` (the country of a new group) serve the map and the panels.

**To plug in a part**, write a module in `src/ui/` and put it in its list in `src/main.js`, in the place of the entry that only has a `version`:

```js
panel  = { id, icon, render(app), shows(app), foot(app) }   // → an element; called again after each operation (src/ui/shell.js)
tool   = { id, icon, options(app), tap(app, { x, y }, place), take(app), wording(options) }   // src/ui/tools.js
start  = { id, icon, run(app), inFoot(app) }       // ends with app.openMission(createStore(state, { terrain, tables })); inFoot: what it says once a mission is open
output = { id, icon, run(app), missing(app) }      // missing: the key of the text that says why it cannot be given now
command = { id, icon, run(), shows() }             // a button on the map, under the usual ones; its text is `command.<id>`
```

An entry without its function (`tap`, `run`) is shown with "Planned for `version`", never as a dead button. A part acts through `app.store.run(op, input, label)` and shows a refusal with `message(…, { kind: 'error' })`; the frame redraws by itself. A field that must keep the focus while the panel is redrawn has a `name`.

**A text** is a key in both `src/i18n/fr.json` and `en.json` (same keys, checked by a test). The frame builds some of them from an id: `tab.<id>`, `tab.<id>.short`, `tool.<id>`, `tool.<id>.text`, `start.<id>.title`, `start.<id>.text`, `output.<id>.title`, `output.<id>.text`. With a number, write `key.one` and `key.other` and call `t('key', { n })`. Whatever comes from the user or from a file enters the page as text (`el(…)` of `src/ui/dom.js`), never as HTML.

**An offline page** is the same page with the terrain of one theatre at its end, as base64 in an element that the browser does not read; it starts on that theatre and offers no other. One is made for each theatre of `data/terrain/index.json`: a single one would be the page and all the terrains, 36 MB with two of them. `embeddedFile(name)` of `src/ui/embedded.js` gives their bytes, or `null`. `build_mission_generator.py --offline <folder>` writes them outside the repository: they are made for each release by `tools/release.py`, and never committed.

`globalThis.MG_BUILD` carries the version and `inDcs` (`'no'`, `'opened'` or `'flown'`), from `version_block.py`: until a mission has been flown by players, the home page, « Save… » and « About » say how far it went.

## 11 · Triggers — `src/core/triggers/`

DCS holds a trigger twice: `trigrules`, as its author wrote it, and `trig`, the text of the Lua that the game runs. `compile.js` writes the second from the first, to the letter as the DCS editor does. **A trigger of the file is listed and kept, never changed**; when one of ours goes away, those that follow move up and only their number changes.

**A sentence** is one trigger, or two, that we write with conditions and actions of the DCS editor, never a script. There are twelve, a closed list: `data/tables/trigger_recipes.json` (`tables.triggerRecipes`) has the title, the sentence with its `{blanks}`, the traps and the fields of each, in French and in English; `sentences.js` has what each one writes.

```js
startOf(ctx, recipe, { side, language, toldAs?, calls? })   // starts.js: { values }, true in this mission as they stand, or { lacks }
proposalsFor(ctx, wish)                               // proposals.js: two or three `{ recipe, values }` that suit the last draw
add_trigger({ recipe, name?, values })                // { sentenceId, values, traps, warnings }
set_trigger({ sentenceId, name?, values? })           // only what changes; null empties a blank; no values: written again
delete_trigger({ sentenceId })
list_triggers({ untold? })                            // { sentences, fromFile, scripts }; untold: { side, names }, what players must not read
  // sentences: [{ id, recipe, name, values, places, zoneId, traps, problems: [{ code, params, refs }] }]
  // fromFile:  [{ index, name, kind, event, conditions: [Piece], actions: [Piece], missing: [{ field, kind, id }] }]
  // scripts:   [{ name, loadAt, problems }], in the order in which they load
describeTrigger(state, index, tables)                 // describe.js: one of `fromFile`, ours or not
```

- **Fields.** `type` says what a blank takes: `group` (a `groupId`, of one of `categories`), `place` and `target` (a ref), `metres`, `seconds`, `percent`, `number` (with `min`, `max`, `default`; `shownIn` is the unit for the screen), `text` (with a `start` in each language), `choice`, `side`. A field with `in` has no blank of its own: it is chosen in that one, and stands for it when it is empty (`aircraft`, in `flightId`; a flight that is given wins). A `side` that is not given is found: that of the flight, else the only side with players, else the one that faces the group; else MISSING_FIELD.
- **A sentence id is not a trigger id.** A trigger is known by its place in the list (`{ kind: 'trigger', id: place }`), which can change; a sentence by its id, which does not (`{ kind: 'sentence', id }` in `changed`).
- **What a sentence starts with** is about the mission that is open: its objective, the patrol closest to it, the hour at which its players arrive, a distance at which none of them is when it starts. A group that already waits is called first, none is called twice, and nothing is offered that a check would complain of. `unseen` in the table: nobody has seen this sentence play in DCS yet, and the screen says so. **In a team** (`teamOf`, section 8) the hours are those of the draw (`hours.js`): fighters that a sentence brings appear early enough to find our cover, or a flight of players, on station for five more minutes; when others would come within the distance before the flight of players at H, an ambush, a convoy or « a player comes near » watches our helicopters alone (`aircraft: 'helicopter'`, those of the AI too), or that very flight (`flightId`) when this does not tell them apart; the trap `WATCHES_THE_SIDE` then becomes `WATCHES_HELICOPTERS` or `WATCHES_ONE_FLIGHT`. The end waits until everybody has landed, the time spent over the objective counted, for a flight alone too. Fighters come last among those that a sentence calls when nobody of ours could meet them: no cover, no escort, no plane of players. `proposalsFor` leaves out what comes about for nobody (`happens`): no flight of players passes there, or nobody is left to meet the fighters. What would wait for more than a day, the most that the table takes, has no start (`lacks: 'hour'`).
- **From a group** (`calls`, its own settings) a sentence is about this group: « a player comes near » goes around where it starts when the players pass within 8 km of it, else around the first place of its road that they come closest to (`firstPassed`, a `Spot` named « la route de … », which `writingOf` makes a zone), else where it starts. The group still appears where it starts. More than 15 km from the objective (`AROUND_M`), « at an hour » is early enough for it to be there as they pass. What flies keeps the objective.
- **After another draw**, a sentence that was on the objective is on the new one, and one that calls a group of the draw calls its equivalent (section 8). `sentencesAfterDraw(before, after, tables)` (`after_draw.js`) gives those that the draw touched, for the screen to say: `[{ id, recipe, name, fate, fields }]`, `fate` being `follows`, `gone` (it names what is no longer there) or `left` (the group that it calls stayed around the old objective, more than 15 km from the new one, since the user moved it, set it or locked it). The number of a target that is gone is not given again while a sentence names it, as for the groups and the zones.
- **Its zone** goes around what it names. When somebody moves it, it stays there while the words change (`ZONE_APART` says how far it is); `set_trigger` without `values`, or another place, puts it back. **Around a group that has a way to go, it goes with it**: `linkUnit` on the first unit, as the DCS editor writes it (`src/core/links.js`), since the players meet a column somewhere else than where it starts. Two exceptions: the convoy that the sentence itself holds, and a group that comes later. When the group gets its route after the sentence was written, `ZONE_STAYS_BEHIND` says so. Nobody has seen such a zone play in DCS yet, and the screen says it.
- **Pieces.** `{ code, known, values }`: `code` is a predicate, `and` or `or`; the sentence of each is in `data/tables/trigger_catalog.json` (`tables.triggerCatalog`: `predicates`, `joins`, `kinds`, `events`). One that is not `known` is shown by its name. A value has a `type`, a `value`, and for a thing its `ref`, its `label` and whether it is `missing`. A script is said (number of lines, first line), never shown.
- **What goes with a sentence.** Its texts are in the dictionary, its zone is its own. The group that it calls gets `lateActivation`, and loses it when no trigger calls it any more, unless it waited before us. For a group of a draw this is no `touched`: the next draw takes it away with the rest, and gives the sentence another.
- **The notes** say which sentence was written with which values. They are compared with the mission each time: a sentence that was changed in the DCS editor is a trigger of the file from then on (NOT_OURS).
- **Scripts.** `set_file({ name, text?, loadAt? })` gives one another text or another hour. The few lines typed on the screen are `mission_lines.lua`, which loads after all the others. `add_file({ name, text, loadAt? })`: the file goes in the .miz as it is and loads when the mission starts, or one second later (`afterLibraries`), in the order of the list. `lua-check.js` reads it as the Lua 5.1 of DCS would: BAD_LUA, LUA_LIMIT. What asks for `os`, `io`, `lfs`, `require` or `package` is taken, with a warning.
- **What the players may read.** The core does not know what they are told; whoever calls it says so. `namesFor(state, { intel, side }, titleOf)` of `src/export/names.js` gives `toldAs(group)`, the name that the briefing gives a group of the enemy, or null, which `startOf` writes in a menu, and `untold`, which `list_triggers` and `check` take: a menu, or the message of the start, that has one of these names is said (`NAME_TOLD`). The texts that show later are not looked at: they tell what has just happened.
- **Checks.** `check.js` gives `sentenceProblems` and `scriptProblems`, in the form of the entries of `CHECKS` in `checks.js`, and `sentencesNaming`, in the form of `referencesTo`, for the names that the file does not say.

## 12 · What goes out — `src/export/`

Pure functions: the state and the options in, plain objects out. The caller turns a `file` into JSON and saves it.

```js
exportWork(state, options)          // { file, warnings }                       dcs-mission-plan-work-v1       work.js
exportPackage(state, options)       // { file, warnings }                       dcs-flight-package-v2          packages.js
exportPackages(state, options)      // { files: [{ flight, file }], warnings }  the same, one for each flight
exportLayers(state, options)        // { file, warnings }                       dcs-layers-v1                  layers.js
writeBriefing(state, options)       // { lang, intel, title, sections: [{ id, title, lines }], warnings }      briefing.js

options = {
  intel: 'known' | 'exact' | 'none',      // what the players are told of the enemy; 'known' if it is not said
  side: 'blue' | 'red',                   // the side the files are for; without it, that of the players or of what was placed
  attackers: 'blue' | 'red',              // who goes for an objective that is only a place of the map, when no order says it; `side` if not said
  lang: 'fr' | 'en',                      // of the briefing, of the work file and of the table in each package
  terrain,                                // Terrain or null: only its towns and airfields, to say where things are
  seed, createdAt, version,               // the ids, the date and the maker of the files: nothing here reads the clock or throws dice
}
line = { key, text, written, corrected, stale, added?, removed?: [key], gone?, level? }
```

**In the `.miz`**, `withDcsTexts(state, options)` of `in_dcs.js` gives the mission with its briefing written where DCS shows it. The players of both sides read the situation: it only has the context (theatre, region, date, hour) and the weather. Everything else is in the task of the side; when both sides have players, each has its own. The open mission does not change.

**Who a drawing is for** is written in its layer (`to`), and is never worked out when a file is made: two sides may have players, and what is drawn for one must not reach the other. `src/ui/layer_sides.js` writes it when the layer is born: the side of the players when there is only one, else null, which is nobody until the user says it (`show_drawings`). The Route Planner drops the field, so the page puts it back after each stroke; a copy (« Copy to draw ») has that of its layer. In a file that somebody changed by hand, a side that means nothing is `nobody`, and two layers of the same id both take the narrower side. A mission from before 0.3 has its layers written once, when it is opened, and `work.layersFor` remembers with which side; while nobody has changed anything, `app.stateToWrite()` is still the mission as it came. A work that the device kept before 0.3 does not say whether it was changed (it has no `layersFor`): it counts as changed, so its file gets its briefing and its drawings again. One word holds for all that is given: `layersFor(state, side)` for the work file and the layers, `to` for the F10 map and the maps of the briefing. The packages have no drawing. What is for nobody is only in `meta`, in the `.miz`.

**Radar aircraft and tankers** (`support.js`) are told to their own side alone: a line in « who does what », another in the frequencies, `support` in the package, an orbit in the layers and on the map. One that goes round nowhere is told with the other flights of the AI.

**What is drawn on the F10 map** is written when the `.miz` is given (`withF10` of `f10.js`), like the briefing: the open mission does not change. `src/core/f10.js` only writes forms that were seen in real missions: lines, closed shapes, circles, texts. Ovals and boxes are closed shapes. What cannot be written is left out and never holds the file back: `f10Drawings` gives it in `left`, with why (no name for a symbol, too many points, too many drawings, letters that the encoding of the mission has not, damaged), and `f10Warnings` says it. `write_drawings` takes ours away by their value, so the drawings of the file stay to the byte, and one of ours that somebody changed in the DCS editor is his.

**What the Briefing Generator receives.** `work.js` writes the sentences and `work_tables.js` the tables, both from the picture: the airfields (`airfields.json`, by DCS id: code, runways, tower), the frequencies, the channels and the targets. Only the browser can draw, so the caller gives `maps: { cover, sitac }`, the pictures of `theatreMap` and `mapOf`. What no mission knows stays empty: the operation, the squadrons, the names of the crews, the runway in use. A line taken away from the briefing leaves the sentences and not the tables, as in the rest of the files. `formats.test.js` holds every key against the page of Mission Plan.

**The map of the briefing** (`map_picture.js`) is an SVG drawn from the picture, never from the mission nor from the screen, with the drawings that the side sees. `dcsMaps` gives one to each side that plays, when `dcs.map` is noted in `meta.briefing`. The browser turns it into a PNG (`src/ui/png.js`), and `set_briefing_maps` puts it after the pictures of the file: `pictureFileNameB` or `R` lists a key, `mapResource` gives the file of that key, and our file is found again by its name. Words that have no room are left out, the least useful first; twelve flights at most are drawn. `way_names.js` holds the rule of the names of the flights for this map and for the one of the page: each has its letter at its start and its name once, on its way, or its letter alone where there is no room, and the main one alone says its points (`mainFlightOf` of `src/core/team.js`). `mapOf` also gives `outside`, the drawings of the side that are too far away to be on it.

A draw that takes the objective elsewhere leaves the drawings where they are: `farDrawings` of `drawn_places.js` finds those that the user drew, that go to DCS, and that are all farther than 20 km from the place where the players find the objective. The message of the draw names them.

**The notes of whoever runs the mission** (`src/ui/panels/briefing/sheet.js`) tell what the briefing hides. They are only shown and copied: no file has them.

**Whose briefing a file has.** `withDcsTexts` also notes in `meta.briefing` what it wrote (`dcs.situation`, `dcs.blueTask`, `dcs.redTask`, `dcs.title`) and what with (`dcs.intel`, `dcs.lang`, `dcs.side`). `fileBriefing(state)` compares them with a file that was just opened: `ours` only if the four are the same to the letter and the level is said; `changed` names those that are not. The page keeps the answer with the work (`work.file`), and `missionToGive(app)` of `finish.js` decides: a mission made here, or a file of ours, takes the briefing without a question, at the level and in the language of the file; a file of ours that nobody touched keeps it to the letter; any other file is left as it is, with its briefing or without one, until the user ticks the box. The box is only ticked beforehand when the generator has put a mission in a file that has no briefing since it was opened: a draw that came with the file (`work.file.draw`) and no text was given so on purpose. `withLevel` only notes the level that was chosen.

**The secrets.** The four are written from a picture of the mission (`picture.js`) that only has what the players are told; none of them reads the state. `known`: the objective, and the air defences that stand there from the start, each in the middle of its MGRS square of one kilometre; patrols, moving groups, late activations, groups hidden on the F10 map and other troops are left out, and so is every group that a trigger brings in or wakes, of the file or of ours (`surprisesOf(state)` of `src/core/triggers/surprises.js`), with what was placed with it: an ambush is there from the start, and nothing in its group says that it sleeps. `none`: the objective, somewhere in a circle of 5 km whose centre is off. `exact`: everything. Below `exact`, a waypoint that stands for the objective or for a threat goes where they are said to be, so a package is not the route of the mission: `ROUTE_CHANGED` says which points. A new output starts from the picture too. Without intelligence, our own troops are told to the kilometre too, and the way to them is counted from the centre of the circle. In close support the enemy is some 2 km from the troops to help: a circle drawn from the objective and the place of the troops would give it back between them, so the circle is drawn from the square of the troops alone (`circleOf` of `picture.js`), and adds nothing to it.

**One told route for one flight.** A flight that has a point told elsewhere than it is, be it by a metre, is told whole by the route that is told: with its true hours, its true length, or a speed that they make, a ruler finds the true point again. `tellRoutes` of `secrets.js` works it out once, in the picture, and whoever writes reads it: nobody goes back to the mission. One true hour stays, to the minute: that over the objective, else over what the flight goes for, else the first that somebody set, else the first (`withToldHours` of `told_way.js`). From it, up and down the told route, at the speeds of the mission, come the hour of every point, the take-off, the engines and the hour when it leaves its place (`memberTold`); a wait on the way counts to the minute; a speed that DCS made of a true leg and its hours is told to 10 km/h; `lengthM` is that of the told points. An escort flies at a known distance beside those that it goes with: its point beside their target moves with it. The flights of the AI have no route in the files, but their hours in « Who does what » go by the same rule, and `HOURS_CHANGED` names them: in the `.miz` they leave at their own hour, a minute and a half away at most for a helicopter. A flight that has no point elsewhere keeps its hours to the second, and the screen of whoever makes the mission always says the true ones and the true length. `tests/node/engine/told_way.test.js` bets on one place with all that the files say: it must do no better than with the circle alone.

**The briefing** has ten sections: `context`, `situation`, `enemy`, `objective`, `team`, `execution`, `flights`, `weather`, `timings`, `frequencies`; one that has nothing to say is not there. The screen shows `text`. When somebody corrects a line it keeps `{ text, from: written }` under `key` in `meta.briefing`; taking the entry away gives our sentence back. `stale` says that the mission has changed since. A key holds for one language; for one side too, but in `context` and `weather`, that both sides read; and for one level in `situation`, `enemy`, `objective`, `team` and `execution`. Corrected lines go to the work file as they are.

**The threats in columns.** A sentence of `enemy` that tells threats has them as `threats` too: label, kind, reach, place, bearing. Only the screen reads them, and they say nothing that the sentence does not say at that level; the `.miz` has the sentence.

**Lines added and taken away** are corrections too. `newKey` of a section is the key of the next one that is added (`….added.<n>`), after ours. A line whose correction has no text, in either language, is `removed` in both: `removed` lists the keys that say so. This takes a text away, not a threat, which stays on the map of the briefing and in the boxes of Mission Plan; but the order of the objective is in no phase of the work file either. A corrected line that the mission has no more to say of (its flight left, another draw) is `gone`: it is told to nobody. Only `everyLine: true` gives these two, for the tab where they are put back, kept or forgotten. `typedCounts` says how many lines were typed in each language, and for another level: we never translate them. A line of `flights`, `timings`, `frequencies`, `context` or `weather` holds at every level: one that was typed at a higher one has its `level`, and `LINES_OF_HIGHER_LEVEL` counts them. `isForAll` marks the sections that both sides read.

A task of more than 6,000 characters is not read before a flight: `readableBriefingOf` then tells twelve flights, or all those that have a corrected line if they are more, and counts the others (`flights.more`), for the screen, the `.miz` and the lists of the work file. Those with a corrected line come first, then those that the draw set an hour for, then in the order of the mission. The phases of the work file and the packages keep every flight, from `briefingOf`.

**Where a flight starts and lands** is a name. A pad, or a pad less than 500 m away for a helicopter that starts beside it, has that of its unit (`pads.js`), with « FARP » before it when it does not say so. An airfield that neither the tables nor the terrain can name is « un aérodrome »: `base.name` is null, and its number is in no text, only in the `airdromeId` of the packages.

**The flights of the AI** on our side are in `execution`, one sentence each (`src/export/wing.js`): what it attacks, covers, escorts or helps, read from its tasks, else from its DCS task; its hour when its route passes within 3 km of the target, or from when to when it goes round; its base and its frequency. A target that this level hides is « another target ». Parked aircraft (`uncontrolled`), the models for players (`dynSpawnTemplate`), those that come later, and those of the enemy are not told.

**Who does what** (`team`) is one line for each flight of the side that work together, the AI's too, in the order in which they arrive, each followed by its support, which says whom it serves: aircraft, role, base, take-off, on station, target, frequency. What it says is not said again: no frequency of theirs in `frequencies`, no waves in `execution`. A target that this level hides is told by the role alone (« the enemy radars »). In the routes, `none` gives the point over such a target as it gives the objective: the middle of a circle of 5 km. The other side reads nothing of it. The same lines are in the task of the side in DCS, in the work file (the mission, and the notes of each flight), and in each package, which has a `team` beside its flight: `{ title, hour, flights: [{ groupName, aircraft, role, crew, airdrome, startUp?, takeOff?, onStation?, until?, overObjective?, frequency, modulation, text }] }`, the hours as « 05:30:00 ». A reader of `dcs-flight-package-v2` that does not know `team` passes over it.

**One hour for one flight.** The hours of a team are those of `teamOf`: « Who does what », the timeline and the packages read them. A route whose points have no hour leaves out what its flight waits on the ground; `lateS` of a member is what it lacks, to the second, and the picture adds it to every point of a flight that still flies at these hours. So the timings and the route of the work file say the same hour over the objective, and no other output has to know of `lateS`. The objective of a route is the point that has the hour of the flight, the `key` of `teamOf`, wherever somebody moved it (`isKey`, `targetIn` of `legs.js`); without one, the closest to the objective among those that stand for it. `setHours` of `packages.js` gives the hours of a route that somebody set: those that the mission holds (`ETA_locked`) and that of the target, labelled `TGT`; without any, that of the first point on the way; never that of the parking, nor that of a point that is told elsewhere than it is. The route of the work file, its copy with the flight and `route.times` of the package have the same ones, and Mission Plan works out the others.

What the last draw noted (`meta.generator.summary`) gives the briefing its genre, the hours and what the mission is won with (`src/export/story.js`), as long as the objective, the forces and their routes are still where the draw put them; once somebody moved them, the briefing only says what it sees. The hour of a column and its end are told to five minutes on the clock (`toldHour`, which the screen uses as well) and to the kilometre when the objective is `known`, and not at all with `none`.

**The formats** are those of `formats/README.md` of DCS Mission Plan. `tests/fixtures/formats/` has a copy of the page and of its models, with the commit that they come from (`source.json`), and `tests/node/export/formats.test.js` reads them: every key of ours is one of theirs, but for the `team` of a package, and the rules of the page hold. In the copy of a route that goes with a flight in the work file (`plainRoute`), the first point is a plain one; it takes off in the package alone. `groupFrequency` is a number, the only form that HQ takes.

**One letter for each flight** (`src/core/letters.js`): A for the first, and no other has it. The flights of players of the side come first, then those that the AI flies for it, then the other side, each by the number of its group, those of a draw as its order lists them (`asListed`): « Flight 1 » is `FLT-01` and A; the files have the flights in that order, so that the same letter falls on the same flight in Mission Plan. With it goes the pattern of the line of its way, one of eight that begin again after the last; the colour stays that of the side, and the chosen flight is a full line. `src/ui/letters.js` gives the letter to the map, the card, the lists, the sheet and the timeline. The map of the briefing counts its letters on the flights that its side is told of, so none that lacks says that there is another. The letter in a NATO symbol is its role, not this one.

**Warnings** are for whoever makes the mission, never in a file: `{ code, params, refs }`.

| code | what it says |
|---|---|
| `ROUTE_CHANGED` | `flight`, `points`: these waypoints are not where the mission has them, and the hours and the length go by them |
| `HOURS_CHANGED` | `count` `flights` of the AI are told at the hours of a route that is not quite theirs |
| `HIDDEN_NOT_TOLD` | `count` air defences are left out because they are hidden on the F10 map |
| `NAME_IN_DRAWING` | a text drawn for a side has the `name` of an enemy group that it is not told of |
| `DRAWING_UNNAMED`, `DRAWING_POINTS`, `DRAWING_MANY`, `DRAWING_LETTERS`, `DRAWING_DAMAGED` | `count` drawings, with the first `names`, do not go to DCS |
| `LINES_OF_HIGHER_LEVEL` | `count` lines of the briefing were typed when the players were told more of the enemy |
| `NAME_IN_TEXT` | the title or the corrected line `key` has the `name` of an enemy group |
| `SIDE_ASSUMED`, `OTHER_SIDE_FLIGHTS` | nothing says which `side` the files are for; `count` player flights are on the other one |
| `AI_IN_FLIGHT` | `left` units of the `flight` are flown by the AI and are not in the files |
| `TOO_MANY_UNITS`, `TOO_MANY_POINTS`, `TOO_MANY_ROUTES` | more than Mission Plan takes: 4 units, 30 points, 12 routes; `kept`, `left` or `flights` |
| `TYPE_NOT_IN_MISSION_PLAN` | the `type` of a `flight` is to be chosen again there |
| `RUNWAY_START` | the `flight` starts on the runway; Mission Plan only knows stands |
| `CHANNEL_FM_LEFT`, `CHANNEL_NAME_LEFT` | the `channels` of a `radio` of the `flight` that the mission sets to FM, or names: Mission Plan has no key for either, the `.miz` keeps them |

A map without a projection (Iraq, the Marianas of 1944) has a briefing, and a `Refusal('NO_PROJECTION')` for the three files.

**The carriers** (`src/export/carriers.js`): the briefing of a side tells its own, in the situation and in the frequencies; the helicopter that guards one is told with it, and not among the flights of the AI.
