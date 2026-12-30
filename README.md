![DCS Mission Generator](assets/brand/banniere-mission-generator.png)

# DCS Mission Generator

A mission editor for DCS World, in the browser, on a computer, a tablet or a phone. Open a `.miz` or start from an empty map, place and move what you want, have the generator build a strike around an objective if you like, and take the `.miz` back: what you did not touch comes out as it was.

**[Use it online](https://mirabellebenou.github.io/dcs-mission-generator/)** · **[Download the offline page](https://github.com/MirabelleBenou/dcs-mission-generator/releases)**

> ☕ **These tools are free and open source, and will stay that way.** If they help your squadron, you can [support the project on Ko-fi](https://ko-fi.com/mirabellebenou). A big thank you for your support!

> 🗺️ **Thanks to the [DCS Olympus](https://github.com/Pax1601/DCSOlympus) team!** Outside Syria and Cold War Germany, the **DCS map** background uses the DCS map tiles they kindly share with the community — come and say hi on their **[Discord](https://discord.gg/kNAQkhUHnQ)**.
>
> 🧭 **Thanks to Flappie!** The **navigation chart** on the Caucasus is his accurate DCS map — see it on **[his website](http://dcsmaps.com/caucasus/openlayers)** or get the **[GeoTIFF on DCS User Files](https://digitalcombatsimulator.com/en/files/3305623/)**.

> **A young tool.** The missions of its first version open and play in DCS World 2.9.32; the flights that work together, the tasks of the AI, the full weather, the drawings and the map of the briefing have not been seen in the game yet, and nobody has flown a mission from the cockpit. Keep a copy of your mission before you replace it.

## What it does today

- **Open a `.miz`**, edit it, save it. Your triggers, your scripts and what the tool cannot edit are kept, and listed.
- **Place** ground groups (type, number, formation, side), 38 ready-made templates (SAM sites, columns, depots…), buildings, and player flights on a parking stand or in the air. Drag, turn, duplicate, remove, one at a time or several at once; routes follow the roads. Make templates of your own, and look at a place in 3D.
- **Equip a flight**: a ready loadout for its role and its year, or your own in a window that shows the aircraft from the front: touch a pylon, choose among what DCS takes there, and the mass follows; livery, radio channels, settings of the type, start. What one aircraft has goes to the others in one touch.
- **Give tasks in sentences**: "Escort …", "Attack …", "Circle …", with the target shown on the map, and set how the AI behaves. Some tasks have not been seen in a real mission yet: the screen says which.
- **Mark a target** that is already on the map of DCS: a bridge, a building, a runway.
- **Generate a mission**: say which mission you want, on which side and when; the button works at once, and everything can be changed. One card for each flight of players, all of the same rank: any plane or helicopter that a player can fly in DCS, or one that the draw takes, with its role. For each of them, tick what the AI does: air cover, a hunt for the radars on its way, an escort. A ground attack with its cover is one aircraft to choose and one box to tick. A strike on one of thirteen kinds of objective, close support, interdiction of a column, or the silencing of an air defence site; cold war or modern, three levels of difficulty. They all work together, each at its hour, on a timeline that shows the support under the flight that it serves. It adds to the mission, never moves what you placed, and the same order with the same seed gives the same mission.
- **Checks** after every step, on what you touched: ground, slope, stands, threat to the players, objects one on the other. They warn; the mission stays yours.
- **Triggers in sentences**: "When a player comes within 8 km of the objective, make the patrol appear"; and your own `.lua` scripts, if you have some.
- **Date, hour, weather** (simple, a DCS preset, or dynamic, with the wind that you want on the base), the side of each country, and a **briefing** written from the mission: correct a line, add one, take one away.
- **Draw on the map** what the players find on the F10 map of DCS: lines, zones, texts, for the side that you choose.
- **Undo and redo** everything. The work is kept on the device.
- **Give** the `.miz`, a work file for DCS Mission Plan, a flight package with every player flight (or one for each), and map layers.

**Not yet**: Syria and Cold War Germany are the only maps with their ground, their roads and their stands (a mission of another map opens without them).

French and English, eight themes. Nothing leaves your device: your missions are read and written in the browser.

## Open it

**Online**: the link above. The terrain of the map that the bar shows, Syria (7 MB) or Cold War Germany (13 MB), is downloaded once, then kept on the device.

**Offline**: download the page of your map, `dcs_mission_generator_offline_syria.html` (18 MB) or `dcs_mission_generator_offline_germanycw.html` (26 MB), from the [releases](https://github.com/MirabelleBenou/dcs-mission-generator/releases) and open it in your browser. The terrain is inside, and everything works without a network except the map backgrounds: the map then shows its grid, its airfields and the coast. `dcs_mission_generator.html` is the online page; it asks for the terrain the first time.

Each release gives the SHA-256 of its files. A browser of 2023 or later is needed: Chrome or Edge 110, Firefox 115, Safari 16.4.

## Sources and licences

The code is under the **GNU AGPL-3.0-or-later** (see [LICENSE](LICENSE)). **The game data is not**:

- **DCS World**, © Eagle Dynamics SA: the terrain files of `data/terrain/` (ground, slope, roads, bridges, buildings, airfields and stands) are measured on the maps of the game, **for non-commercial use only**; so are the names and the characteristics of its units. No file of the game is included. [`data/terrain/README.md`](data/terrain/README.md) says where each layer comes from.
- **[DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan)** (AGPL-3.0-or-later): the map is its Route Planner, with the libraries that it embeds (Leaflet, MapLibre GL, milsymbol, JSZip and others, credited there); the tables of aircraft and radios come from it too.
- **[DCS Airfield Charts](https://github.com/MirabelleBenou/dcs-airfield-charts)** (MIT): the map layers and the airfields. **[pydcs](https://github.com/pydcs/dcs)** (LGPL-3.0-or-later): the parameters of the map projections, what each pylon can carry, the aircraft of a dynamic spawn, and part of what is known of the aircraft and of the buildings (`pylons.json`, `dynamic_spawn.json`, `aircraft.json` and `statics.json` of `data/tables/`, see [`COPYING.LESSER`](data/tables/COPYING.LESSER)).
- The **[DCS Olympus](https://github.com/Pax1601/DCSOlympus)** team for the DCS map tiles of the maps other than Syria and Cold War Germany, and **Flappie** for the navigation chart of the Caucasus.
- **[DCS Real Weather](https://github.com/evogelsa/DCS-real-weather)** (MIT, evogelsa): how much each layer of a cloud preset covers, and how high it is (`data/tables/weather.json`). The skies are drawn by the page from these layers; none is a picture of the game.
- **[VEAF Mission Creation Tools](https://github.com/VEAF/VEAF-Mission-Creation-Tools)** (the VEAF, Virtual European Air Force): the law of the wind of DCS, that they measured in the game and published. The page works out the wind on a base and at each altitude from it.
- "About", at the foot of the panel or behind the small "i" of the map, says all this in the page; the credits of the map background are on the map.
- Squadron Ready Room insignia: original artwork of the project; lettering from Oswald (SIL Open Font License 1.1), converted to outlines. The licence of the font is in [`assets/brand/OFL-Oswald.txt`](assets/brand/OFL-Oswald.txt).
- The front views of the aircraft are drawings by **Goldwolf**, from his *DCS Reference Guide*, used with his permission. They are **not** covered by the licence of this repository: do not reuse them without asking him (see [`assets/views/LICENSE.md`](assets/views/LICENSE.md)). They are taken from DCS Mission Plan when the page is built.
- The Archives themes use **Courier Prime** (The Courier Prime Project Authors) and **Big Shoulders Stencil Display** (Google Inc.), both under the SIL Open Font License 1.1: Latin subsets, taken from DCS Mission Plan when the page is built. Their licences are in [`assets/fonts/`](assets/fonts/).

*This project is not affiliated with or endorsed by Eagle Dynamics, the developers of DCS World.*

## Build it

Python 3.11 or later, git, and Node 22 or later for the tests. No package is needed.

```
python3 -B tools/fetch_mission_plan.py ../mission-plan                          # Mission Plan, at the pinned commit
python3 -B build_mission_generator.py --mp ../mission-plan                      # writes dist/dcs_mission_generator.html
python3 -B build_mission_generator.py --mp ../mission-plan --check              # compares dist/ with what the sources build
python3 -B build_mission_generator.py --mp ../mission-plan --offline ../out     # writes the offline pages, outside the repository
```

Tests: `node --test 'tests/node/**/*.test.js'`, then `MG_MP=../mission-plan python3 -m pytest tests/` with `pytest`, `playwright` and its Chromium, and `lupa`. The action Tests plays the browser ones in three parts: a new file of `tests/browser` is named in `tools/test_parts.py`.

[ARCHITECTURE.md](ARCHITECTURE.md) says how the code is laid out and what the parts promise each other; [CHANGELOG.md](CHANGELOG.md) says what changed and how versions are numbered.

### Publishing a release (maintainers)

The action `Release` does it; nothing is uploaded by hand.

1. On `main`: in `version_block.py`, the new `SUITE_VERSION` and `DEV_BUILD = 0`; in `CHANGELOG.md`, the line `## MG-V<x.y.z> — YYYY-MM-DD` under `## Unreleased`; build `dist/`, commit, push. Wait until the action `Tests` is green.
2. From that commit, a branch `release/essai-<name>` with two files more: `.release/manifest.json` (`tag`, `title`, `commit`) and `.release/notes.md`, which ends with `## Version numbers` and that paragraph of the changelog. It checks and builds everything, publishes nothing, and writes `.release/CHECK.md`.
3. The same two files on a branch `release/MG-V<x.y.z>`: the pages are built from the commit and published with their SHA-256, and the branch is deleted. A check that fails publishes nothing and writes `.release/FAILED.md`.

## Family

Part of the Squadron Ready Room family, with [DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan), [DCS Mission Tools](https://github.com/MirabelleBenou/dcs-mission-tools) and [DCS Mission Map](https://github.com/MirabelleBenou/dcs-mission-map).

Developed with the help of Claude AI.
