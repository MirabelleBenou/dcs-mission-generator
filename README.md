![DCS Mission Generator — part of the Squadron Ready Room family](assets/brand/banniere-mission-generator.png)

# DCS Mission Generator

![A generated mission on the Cold War Germany map: the flights of the players with their AI support listed on the left, their routes and the air defence rings around the objective on the right](docs/screenshots/mission.jpg)

> Your DCS World mission, in the browser. **Open a `.miz` or start from an empty map, place what you want or have a strike built, on a PC, a tablet or a phone.**

![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue) ![Platform](https://img.shields.io/badge/platform-Web-green) ![Offline](https://img.shields.io/badge/offline-except%20map%20backgrounds-yellowgreen) ![Tablet & mobile](https://img.shields.io/badge/tablet%20%26%20mobile-ready-orange) ![Editing](https://img.shields.io/badge/editing-non--destructive-brown)

> The parameters of the map projections, what each pylon can carry and part of the aircraft and building data come from **[pydcs](https://github.com/pydcs/dcs)** (LGPL-3.0-or-later) — many thanks to its authors.
> Iraq and the Marianas of 1944 come from **[dcs-retribution/pydcs](https://github.com/dcs-retribution/pydcs)** (LGPL-3.0) — thank you too.

🌐 **[Use it online »](https://mirabellebenou.github.io/dcs-mission-generator/)** · 💾 **[Download the offline file »](https://github.com/MirabelleBenou/dcs-mission-generator/releases)**

> ☕ **These tools are free and open source, and will stay that way.** If they help your squadron, you can [support the project on Ko-fi](https://ko-fi.com/mirabellebenou). A big thank you for your support!

> 🗺️ **Thanks to the [DCS Olympus](https://github.com/Pax1601/DCSOlympus) team!** Outside Syria and Cold War Germany, the **DCS map** background uses the DCS map tiles they kindly share with the community — come and say hi on their **[Discord](https://discord.gg/kNAQkhUHnQ)**.
>
> 🧭 **Thanks to Flappie!** The **navigation chart** on the Caucasus is his accurate DCS map — see it on **[his website](http://dcsmaps.com/caucasus/openlayers)** or get the **[GeoTIFF on DCS User Files](https://digitalcombatsimulator.com/en/files/3305623/)**.

The **mission editor** and generator for DCS World: take the `.miz` back, and what you did not touch comes out as it was. It works entirely in the browser — **online for those who don't want to download**, or as **one offline HTML file** for each map with its terrain. Nothing is installed and your missions are never uploaded.

> **Tried in DCS World 2.9.32.** Its missions open and save in the DCS editor, play in the game, and players have flown some of them. Seen there, on Syria, Cold War Germany, the Caucasus, the Persian Gulf, Normandy and the Marianas: aircraft that leave a ship and land on it, fuel taken in flight, columns on their roads, troops carried by helicopters, bases and decks full of parked aircraft where nobody is hindered, the wind and the fog as they were set. What has not been seen yet is said where you meet it. Keep a copy of your mission before you replace it.

Developed with the help of Claude AI (I'm not a dev!)

---

## ⏱️ What saves you time

### Templates

No more setting out a SAM site, a column or a depot unit by unit: 38 templates come with three levels and several layouts, and twelve whole bases are ready. Keep what stands in a circle of your own map, with its zones, drawings and routes, and place it again elsewhere, turned as you like.

<img src="docs/screenshots/templates.jpg" alt="The Templates and sets window with the defended forward helicopter base chosen: the list of ready bases, its plan from above with each kind of unit named, and 20 groups and 41 units to place" width="80%">

### 3D view

No need to guess the slope from a flat map, or to start DCS to see how a site sits on it. Drag, turn and place units on the relief, with undo and redo.

<img src="docs/screenshots/view3d.jpg" alt="Two views in 3D: a helicopter base on hills with woods, roads and a river, and a section of infantry and armoured carriers selected, with the ring and the handle that turn it" width="99%">

### Triggers in sentences

No conditions and actions to build one line at a time: pick an ambush, a reaction to losses or the end of the mission, then touch an underlined word to change it. Some are suggested for the mission at hand, a zone shows on the map, and each one opens in the DCS editor.

<img src="docs/screenshots/triggers.jpg" alt="The Triggers tab with an ambush written as a sentence, its distance of 3 km open to be changed, and its zone drawn on the map around the artillery battery" width="85%">

### Packages

Players and AI, strikes, air cover, escort and radar hunters (SEAD) share one timeline, so you do not work out each start and take-off time yourself. When a flight cannot make the planned hour, one button sets the others by it.

<img src="docs/screenshots/packages.jpg" alt="The timeline of a mission with five flights, players and AI, strikes, air cover and a radar hunt, around the same hour H, beside their routes on the map" width="90%">

### Missions

Ask for a strike, a close support, an interdiction, an air defence hunt or a transport of troops, and the generator places the enemy and traces the routes. In a close support you choose the size of both forces and when they start to fight (not all of it seen in DCS yet).

<img src="docs/screenshots/missions.jpg" alt="The order of a mission: the five kinds of mission, with close support chosen, and the settings of the fight with the size of the enemy, the size of our troops and the start of the fight" width="70%">

### Life

One touch puts parked aircraft, trucks, tents and men on the bases and on the decks of ships, away from the flights; another takes it all away. You choose how much and see the number of objects first (DCS has played the bases with the AI, not with players yet).

<img src="docs/screenshots/life.jpg" alt="The Give life panel, set to rich with 73 objects to put at Incirlik; a view in 3D of parked jets and a helicopter with their trucks, men and gear; the deck of the Tarawa with helicopters parked along it" width="99%">

The same mission from the same point of view, in the page and then in DCS World 2.9.32. The button put everything you see there, apart from the flights that were already aboard (four jets on the carrier, two helicopters on the Tarawa). On the carrier, the men in colored jerseys come with DCS.

| In the page | In DCS World |
|:---:|:---:|
| <img src="docs/screenshots/life_base_page.jpg" alt="The 3D view of the page: trucks, crates, two men, fuel drums, a Hummer and a helicopter on the parking of a base"> | <img src="docs/screenshots/life_base_dcs.jpg" alt="The same trucks, crates, men, drums, Hummer and helicopter in DCS World, on the parking of King Hussein Air College in Syria"> |
| <img src="docs/screenshots/life_tarawa_page.jpg" alt="The 3D view of the page: two tractors, two men, three helicopters and a jet on the deck of the Tarawa"> | <img src="docs/screenshots/life_tarawa_dcs.jpg" alt="The same tractors, men, helicopters and jet on the deck of the Tarawa in DCS World"> |
| <img src="docs/screenshots/life_carrier_page.jpg" alt="The 3D view of the page: a row of jets parked forward of the island of a carrier"> | <img src="docs/screenshots/life_carrier_dcs.jpg" alt="The same jets forward of the island of the Theodore Roosevelt in DCS World, with the deck crew of the game"> |

### Radar aircraft and tankers

No circuit to build point by point: one touch puts a radar aircraft or a tanker of the year and the side on its racetrack, a second one sets the other end, and a draw brings them with a tick in a box. The card of a tanker says which flights can refuel from it, boom or basket, and once you tick "Go by the tanker" in a route, the hours follow. Seen in DCS with the AI: the radar aircraft holds its circuit and sees far, and a tanker was at the meeting point within seconds and gave the fuel.

<img src="docs/screenshots/support.jpg" alt="The card of a tanker open on its circuit, with its axis, length, altitude, speed and frequency and the flights that it serves, beside a map of Syria with a tanker and a radar aircraft on their circuits behind the front" width="85%">

### Rescue helicopter

No route to draw for it: tick a box on the ship and the helicopter follows at the speed of the ship, turns included. It stays beside the carrier or astern, and the sheet of the ship says how far from the hull.

<img src="docs/screenshots/rescue.jpg" alt="The sheet of a ship with the rescue helicopter ticked, a UH-60A, and a view in 3D of the carrier Forrestal with the helicopter, named Plane guard, flying beside it" width="85%">

---

## ✈️ What it does

- **Open a `.miz`**, edit it, save it: triggers, scripts and what the tool cannot edit are kept, and listed.
- **Carry troops**: have infantry taken from one place to another, by the AI or by players, and put down crates to sling. Seen in DCS with the AI, not with a player yet.
- **Place** ground groups, buildings and player flights, on a stand or in the air.
- **Edit on the map**: drag, turn, duplicate or remove one or several; routes follow the roads.
- **Say what you want, in French or in English**: an assistant prepares it, the map shows it, and nothing changes until you apply it, in one step of undo. With your own key of the Claude API, or without one, by copy and paste with an assistant that you have already.
- **Flights of players**, all of the same rank: one card each, with any plane or helicopter a player can fly, and its role.
- **At sea**: ships and flotillas, planes and helicopters that leave a ship and land on it, each on the place where DCS is expected to put it, shown on the plan of the deck, what you put on that deck by hand, and its beacons. The generator can put the ship at sea itself.
- **Loadout window**: the aircraft seen from the front; touch a pylon, choose what DCS takes there, and the mass follows.
- **Set up a flight**: livery, radio channels, settings of the type, start; copy them to the other aircraft in one touch.
- **Tasks in sentences** ("Escort …", "Attack …") shown on the map; the screen says which have not been seen in a real mission.
- **Your own `.lua` scripts**, and marks on map targets such as a bridge, a building or a runway.
- **Date, hour, weather** (simple, DCS preset or dynamic, with the wind on the base) and the side of each country.
- **Briefing** written from the mission: correct a line, add one, take one away.
- **Draw** lines, zones and texts for the F10 map of DCS, for the side you choose.
- **Checks** on what you touched: ground, slope, stands, threat to the players. They warn; the mission stays yours.
- **A front line in Germany**, the inner border of 1985: the generator keeps the enemy on their side of it.
- **Training mission**: the same flights, day and weather, against another enemy, in a file of its own.
- **Export** the `.miz`, a work file for DCS Mission Plan, flight packages and map layers.
- **Served by a Squadron Ready Room**, prepare the mission of an event (name, map, length and seats are filled in) and give the files back to it.
- French and English, eight themes.

**The relief of Nevada and of Normandy** is read on the F10 map of DCS, whose contour lines often give it to twenty metres, sometimes to sixty and more: a slope or a line of sight may be wrong there. The altitude of an airfield was found 110 m out at worst on Nevada, 70 m on Normandy. The close support is offered all the same, and the page says that the two forces may not see each other at the start: look at their places in DCS.

**Normandy is a map of 1944, and the generator is made for 1961 and later**: before that, the enemy is scarce or from another time, for it fields the units of the Cold War. Eight airfields came to this map after the tiles that were read (Guernsey, Jersey, Alderney, Headcorn, Saint-Pol-Bryas, Northolt, Holmsley South, Bembridge): the generator sends nobody from there, and you place there by hand as anywhere.

**The roads of the Persian Gulf, of Nevada and of Normandy** are read on the F10 map, and they cross here and there where the game does not. In DCS, one journey in two was the same on the Gulf and one in three on Normandy; on the Gulf, a column turned back half way. Look at the way of a column in DCS before you count on it. The roads of the game itself, as on the other maps, come next.

**The Marianas, today and in 1944, are small islands in a wide jungle**. The generator draws strikes, air defence and transports there. It does not offer a close support: two forces have nowhere the open ground to see each other. An interdiction finds its road today in the south of Guam, hardly anywhere else, and is not offered in 1944. The roads are those of the game today, and those of its F10 map in 1944. Their relief is that of the real world, and not that of DCS: often to fifteen metres, sometimes to seventy and more, and the ground of the game is often steeper. Look at a place in DCS before a flight goes there.

**Not tried in DCS yet**: Nevada, the Marianas of 1944, and the maps without their ground.

**Not yet**: Syria, Cold War Germany, the Caucasus, the Persian Gulf, Nevada, Normandy and the Marianas are the only maps with their ground: slopes, woods, villages, buildings and roads. Six others, listed as "Without the ground" (The Channel, Kola, Sinai, Afghanistan, South Atlantic, Iraq), have their airfields and their parking stands: you place, fly, write and export there as anywhere, but the page only knows the open sea, more than 2 km from the coast, and the generator does not work. The generator only puts a ship at sea for the flights that are to leave from one.

## 📸 Screenshots

<img src="docs/screenshots/order.jpg" alt="The order of a mission: one card for each flight of players, with its aircraft, number and role, and the boxes for its AI support" width="49%"> <img src="docs/screenshots/loadout.jpg" alt="The loadout window of a flight of jets: front view of the aircraft with its pylons, the list of what hangs under each one and the mass at take-off" width="49%">

The order, one card for each flight, and the loadout window. The front views of the aircraft are drawings by **Goldwolf**.

<img src="docs/screenshots/stand_plan.jpg" alt="The plan of an airfield with its runway, taxiways and shelters, and the four aircraft of a flight numbered on their parking stands" width="99%">

The plan of an airfield: touch a free stand to give it to an aircraft.

<img src="docs/screenshots/briefing.jpg" alt="The briefing tab beside the map: who does what, with the take-off times and frequencies of each flight, then the execution" width="72%"> <img src="docs/screenshots/phone.jpg" alt="A generated mission on a phone: the flights and their support in a list, with a bar of tabs at the bottom" width="25%">

The briefing written from the mission, and a mission on a phone.

## 📱 Built for the tablet (and your phone)

- **Touch** — drag units and place them with a finger as well as with a mouse; in 3D, two fingers slide the ground
- **Phone layout** — the list and the map each take the screen, with a bar of tabs at the bottom
- **No install** — open a link or a single file in the browser

## 🔒 Local-first & non-destructive

- **100% local** — your missions are read and written in the browser; nothing leaves your device, unless you write to the assistant: then your request, a summary of the mission and what the assistant reads in it go to the service whose key you gave, or in the text that you copy
- **Kept on the device** — your work stays in the browser storage
- **Non-destructive** — what you did not touch comes out as it was; the generator adds to a mission and never moves what you placed
- **Undo and redo** everything

## 🚀 Quick Start

**Option A — online (nothing to download)**

1. Open **[the hosted version](https://mirabellebenou.github.io/dcs-mission-generator/)**
2. The terrain of the map that the bar shows, Syria (13 MB), Cold War Germany (13 MB), the Caucasus (5 MB), the Persian Gulf (6 MB), Normandy (5 MB), Nevada (4 MB) or the Marianas (less than 1 MB), is downloaded once, then kept on the device

**Option B — offline file**

1. Download the page of your map from the [Releases](https://github.com/MirabelleBenou/dcs-mission-generator/releases) page: `dcs_mission_generator_offline_syria.html` (28 MB), `dcs_mission_generator_offline_germanycw.html` (28 MB), `dcs_mission_generator_offline_persiangulf.html` (18 MB), `dcs_mission_generator_offline_normandy.html` (16 MB), `dcs_mission_generator_offline_nevada.html` (15 MB), `dcs_mission_generator_offline_marianaislands.html` and `dcs_mission_generator_offline_marianaislandswwii.html` (11 MB each) or `dcs_mission_generator_offline_caucasus.html` (16 MB)
2. Open it in your browser. The terrain is inside, and everything works without a network except the map backgrounds: the map then shows its grid, its airfields and the coast

`dcs_mission_generator.html` is the online page; it asks for the terrain the first time. Each release gives the SHA-256 of its files. A browser of 2023 or later is needed: Chrome or Edge 110, Firefox 115, Safari 16.4.

## 📓 Changelog

See [CHANGELOG.md](CHANGELOG.md), which also says how versions are numbered.

## 🏗️ Building from source

Python 3.11 or later, git, and Node 22 or later for the tests. No package is needed.

```
python3 -B tools/fetch_mission_plan.py ../mission-plan                          # Mission Plan, at the pinned commit
python3 -B build_mission_generator.py --mp ../mission-plan                      # writes dist/dcs_mission_generator.html
python3 -B build_mission_generator.py --mp ../mission-plan --check              # compares dist/ with what the sources build
python3 -B build_mission_generator.py --mp ../mission-plan --offline ../out     # writes the offline pages, outside the repository
```

Tests: `node --test 'tests/node/**/*.test.js'`, then `MG_MP=../mission-plan python3 -m pytest tests/` with `pytest`, `playwright` and its Chromium, and `lupa`. The action Tests plays the browser ones in three parts: a new file of `tests/browser` is named in `tools/test_parts.py`.

[ARCHITECTURE.md](ARCHITECTURE.md) says how the code is laid out and what the parts promise each other; [CHANGELOG.md](CHANGELOG.md) says what changed and how versions are numbered.

## 📦 Publishing a release (maintainers)

The action `Release` does it; nothing is uploaded by hand.

1. On `main`: in `version_block.py`, the new `SUITE_VERSION` and `DEV_BUILD = 0`; in `CHANGELOG.md`, the line `## MG-V<x.y.z> — YYYY-MM-DD` under `## Unreleased`; build `dist/`, commit, push. Wait until the action `Tests` is green.
2. From that commit, a branch `release/essai-<name>` with two files more: `.release/manifest.json` (`tag`, `title`, `commit`) and `.release/notes.md`, which ends with `## Version numbers` and that paragraph of the changelog. It checks and builds everything, publishes nothing, and writes `.release/CHECK.md`.
3. The same two files on a branch `release/MG-V<x.y.z>`: the pages are built from the commit and published with their SHA-256, and the branch is deleted. A check that fails publishes nothing and writes `.release/FAILED.md`.

## 📄 License

The code is under the **GNU AGPL-3.0-or-later** (see [LICENSE](LICENSE)). **The game data is not**:

- **DCS World**, © Eagle Dynamics SA: the terrain files of `data/terrain/` (ground, slope, roads, bridges, buildings, airfields and stands) are measured on the maps of the game, **for non-commercial use only**; so are the names and the characteristics of its units. No file of the game is included. [`data/terrain/README.md`](data/terrain/README.md) says where each layer comes from.
- **[DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan)** (AGPL-3.0-or-later): the map is its Route Planner, with the libraries that it embeds (Leaflet, MapLibre GL, milsymbol, JSZip and others, credited there); the tables of aircraft and radios come from it too.
- **[DCS Airfield Charts](https://github.com/MirabelleBenou/dcs-airfield-charts)** (MIT): the map layers, the airfields and the plans of the decks. **[OurAirports](https://ourairports.com)** (public domain): the codes of the airfields. **[pydcs](https://github.com/pydcs/dcs)** (LGPL-3.0-or-later): the parameters of the map projections, the airfields, the runways and the parking stands of the maps without their ground (`bare_maps.json`), what each pylon can carry, the aircraft of a dynamic spawn, and part of what is known of the aircraft and of the buildings (`pylons.json`, `dynamic_spawn.json`, `aircraft.json` and `statics.json` of `data/tables/`, see [`COPYING.LESSER`](data/tables/COPYING.LESSER)). **[dcs-retribution/pydcs](https://github.com/dcs-retribution/pydcs)** (LGPL-3.0): the projection, airfields, runways, parking stands, first view and bullseyes of Iraq and of the Marianas of 1944.
- The **[DCS Olympus](https://github.com/Pax1601/DCSOlympus)** team for the DCS map tiles of the maps other than Syria and Cold War Germany, on which the terrain of the Caucasus, of the Persian Gulf, of Nevada, of Normandy and of the Marianas is read too, and **Flappie** for the navigation chart of the Caucasus.
- **[OpenStreetMap](https://www.openstreetmap.org/copyright)**, © its contributors, under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/): the names of the places of the Persian Gulf, of Nevada, of Normandy and of the Marianas (the section `towns` of their terrain files, which is under that licence too).
- **Copernicus**: the contour lines of the F10 maps of Nevada and of Normandy are set on those of the world, and the relief of the Marianas is that of the world. Relief produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
- **[Natural Earth](https://www.naturalearthdata.com/)** (public domain): the 1:10m coastline, taken from DCS Mission Plan, that says where the open sea is on the maps without their ground, and beyond the map tiles of the others.
- **[DCS Real Weather](https://github.com/evogelsa/DCS-real-weather)** (MIT, evogelsa): how much each layer of a cloud preset covers, and how high it is (`data/tables/weather.json`). The skies are drawn by the page from these layers; none is a picture of the game.
- **[VEAF Mission Creation Tools](https://github.com/VEAF/VEAF-Mission-Creation-Tools)** (the VEAF, Virtual European Air Force): the law of the wind of DCS, that they measured in the game and published. The page works out the wind on a base and at each altitude from it.
- "About", at the foot of the panel or behind the small "i" of the map, says all this in the page; the credits of the map background are on the map.
- Squadron Ready Room insignia: original artwork of the project; lettering from Oswald (SIL Open Font License 1.1), converted to outlines. The licence of the font is in [`assets/brand/OFL-Oswald.txt`](assets/brand/OFL-Oswald.txt).
- The front views of the aircraft are drawings by **Goldwolf**, from his *DCS Reference Guide*, used with his permission. They are **not** covered by the licence of this repository: do not reuse them without asking him (see [`assets/views/LICENSE.md`](assets/views/LICENSE.md)). They are taken from DCS Mission Plan when the page is built.
- The Archives themes use **Courier Prime** (The Courier Prime Project Authors) and **Big Shoulders Stencil Display** (Google Inc.), both under the SIL Open Font License 1.1: Latin subsets, taken from DCS Mission Plan when the page is built. Their licences are in [`assets/fonts/`](assets/fonts/).

*This project is not affiliated with or endorsed by Eagle Dynamics, the developers of DCS World.*

## 🙏 Acknowledgments

- Built for the DCS World virtual aviation community
- **[pydcs](https://github.com/pydcs/dcs)** (LGPL-3.0-or-later), for the DCS data
- **[dcs-retribution/pydcs](https://github.com/dcs-retribution/pydcs)** (LGPL-3.0), for Iraq and the Marianas of 1944
- The **[DCS Olympus](https://github.com/Pax1601/DCSOlympus)** team for the DCS map tiles, and **Flappie** for the navigation chart of the Caucasus
- **Goldwolf** for the front views of the aircraft
- A companion to **[DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan)** (briefings, flight packages, route planning), **[DCS Mission Tools](https://github.com/MirabelleBenou/dcs-mission-tools)** (`.miz` editors) and **[DCS Mission Map](https://github.com/MirabelleBenou/dcs-mission-map)** (the route in flight)

Part of the Squadron Ready Room family.
