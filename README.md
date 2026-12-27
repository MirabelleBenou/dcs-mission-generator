![DCS Mission Generator](assets/brand/banniere-mission-generator.png)

# DCS Mission Generator

A mission editor for DCS World, in the browser: open a `.miz` or start from an empty map, place and move units, buildings and flights, have the generator add an objective and its defence if you want it, and write the `.miz` back without touching what you left alone.

**Work in progress.** Nothing has been tried in DCS yet.

## Use it

Open [`dist/dcs_mission_generator.html`](dist/dcs_mission_generator.html) in a browser, from the disk or from a server. It is one file: nothing to install, no account. Only the map backgrounds come from the network; without it, the map keeps its grid.

## Build it

The map is the Route Planner of [DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan), at the commit pinned in `mission_plan_base.json`. Python 3.11 or later and Node 22 or later, no package.

```
git clone https://github.com/MirabelleBenou/dcs-mission-plan ../dcs-mission-plan
git -C ../dcs-mission-plan checkout <commit of mission_plan_base.json>
python3 -B build_mission_generator.py --mp ../dcs-mission-plan          # writes dist/
python3 -B build_mission_generator.py --mp ../dcs-mission-plan --check  # compares with dist/
```

Tests: `node --test 'tests/node/**/*.test.js'`, and `MG_MP=../dcs-mission-plan python3 -m pytest tests/` with pytest and Playwright.

[ARCHITECTURE.md](ARCHITECTURE.md) says how the code is laid out and what the parts promise each other; [CHANGELOG.md](CHANGELOG.md) says what changed and how versions are numbered.

## Family

Part of the Squadron Ready Room family, with [DCS Mission Plan](https://github.com/MirabelleBenou/dcs-mission-plan), [DCS Mission Tools](https://github.com/MirabelleBenou/dcs-mission-tools) and [DCS Mission Map](https://github.com/MirabelleBenou/dcs-mission-map).

Squadron Ready Room insignia: original artwork of the project; lettering from Oswald (SIL Open Font License 1.1), converted to outlines. The licence of the font is in [`assets/brand/OFL-Oswald.txt`](assets/brand/OFL-Oswald.txt).

Developed with the help of Claude AI.

Licence: AGPL-3.0-or-later.
