# Changelog

All notable changes to **DCS Mission Generator**, newest first. Format loosely follows [Keep a Changelog](https://keepachangelog.com).

### Version numbers

Each release is a GitHub release tagged `MG-V<major>.<minor>.<patch>`:
- **major**: a redesign, or a file format that breaks;
- **minor**: a new screen or function, or a change visible everywhere;
- **patch**: fixes.

Between two releases, the page shows its build number at the foot of the panel — `MG-V0.1.0+3` is the third update since 0.1.0. A released file shows none.

## Unreleased

## MG-V0.1.1 — 2026-12-27

- **The session is now a limit**: a helicopter flies 105 km at most in an hour, there and back, 195 in an hour and a half, and never more than 220; a plane never more than 700. The time to start the engines and to work around the objective is taken off first, and detours count. Until now a mission of an hour could ask for 265 km.
- When you choose a place, the base is the nearest from which there is enough time; for helicopters alone, the small helicopter fields count too, and the pads that you put on the map.
- When you choose both and they are too far apart, the mission is made and the draw says first how long a session it takes, or from which base to leave. The check "Distance and time" follows the same rule.
- **Display › Ground profile** works: it shows the route of the chosen group, a flight at the altitude of each point or a convoy on its road, or that of the first flight of players when nothing that moves is chosen. The enemy air defences that can fire on the flight are drawn in it, hidden by the relief, with the parts of the route that they see. Without a network it reads our terrain, and says so.
- After each draw the panel goes back to its top, where the draw says first what matters most.
- In the Display menu, "Ref. points" and "Imported layers" are gone, since nothing here makes any; "Routes" counts those of the mission; "Symbols" is now called "Drawn symbols", which is what it hides.
- At the bottom of the map, two taps in the same place no longer take a tool or put something down.
- When the objective is an airfield, the part of the briefing that both sides read no longer names it.
- "Why here": each group says its own heading, and the guards of a site no longer say "at the draw" when nothing has moved.
- The keyboard keeps its place when the terrain arrives; a year is written "1984"; French elisions ("Piste d'Al Qusayr").

## MG-V0.1.0 — 2026-12-27

The first version: open a mission or start from an empty map, edit, generate a strike if you like, take the files. **Tried in DCS World 2.9.32**: the missions of the tool open in the mission editor without a message and play; convoys follow the roads, batteries, guards and patrols fire, a marked bridge or building is destroyed as expected. **Nobody has flown one from the cockpit yet**, and nothing was tried in multiplayer. Keep a copy of your mission before you replace it.

**The mission file**
- A `.miz` opens and comes out as it was: every file of it is the same, byte for byte, as long as you touch nothing; then only what you touch changes. Triggers, scripts and what the tool cannot edit are kept, and listed.
- Everything can be undone and redone. The work is kept on the device, and found again when the page opens.

**The map and its six tools**
- Choose, Unit, Template, Building, Target, Flight, with a mouse or a finger: put, drag, turn, duplicate, remove. The first touch takes the whole group, the second one the unit; after a group is put, the tool goes back to Choose, unless you ask for several in a row.
- An objective that moves takes with it the flights that go to it.
- Routes: points added, inserted, dragged, removed; the path follows the roads of the map while you drag. Speed and formation at each point.
- 35 templates of ground groups, East and NATO, at three levels, with the vehicles of the year of the mission.
- Bridges, buildings and runways that are already on the map of DCS can be marked as targets.
- Player flights at a stand, on the ground or in the air, armed for their role and their year.

**The generator**
- A strike: thirteen kinds of objective, cold war or modern, three levels of difficulty, with or without player flights, anywhere in Syria.
- It adds to the mission and leaves alone what you placed, opened, locked or changed. The same order with the same seed gives the same mission. It says why each group is where it is, and what it could not place.

**Checks, settings, briefing**
- Checks after every step: ground under each unit, slope, stands, hours, threat to the players, objects one on the other. A check that could not look says so. They warn; the mission stays yours.
- Date, hour, weather (simple, or one of the presets of DCS), side of each country and airfield.
- A briefing written from the mission, in French or in English, that you can correct line by line; it goes in the `.miz`: each side reads its own task. The briefing of a mission that you open stays, unless you ask for ours.

**What goes out**
- The `.miz`, a work file for DCS Mission Plan, a flight package for each player flight, and map layers. What the players are told of the enemy is up to you: reported, exact, or nothing.

**The page**
- One HTML file, online or from the disk, on a computer, a tablet and a phone; French and English; the eight themes of DCS Mission Plan. The map is its Route Planner (`MP-V2.5.0` and what followed): backgrounds, search, ruler, drawings, NATO symbols or silhouettes.
- Online, the terrain of Syria (7 MB) is downloaded once and kept on the device. `dcs_mission_generator_offline.html` has it inside.

- When the mission editor of DCS saves the mission again, it keeps the units and drops the notes of this tool (what was generated, what you locked): open the `.miz` that came from here, not the one saved over it, to generate again.

**Not yet**: maps other than Syria open without their ground, roads and stands; close support, interdiction and air defence missions; tasks and loadouts to set by hand; triggers and scripts to write.
