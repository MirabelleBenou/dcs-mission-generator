# Terrain files

One file per theatre, `<theatre>-<first 12 hex of its sha256>.mgt`, and `index.json`: theatre → file, sha256, size. `src/terrain/` reads them; `tools/terrain/` makes them. They are never embedded in the page. The files that `index.json` no longer names stay: the pages of older releases still ask for them.

## What is inside

| section | what | from |
|---|---|---|
| `ground` | one class per 100 m cell, 25 m on the Marianas: free, water, forest, town, airfield | map layers, airfields, taxiway files, buildings; in the fine zones, the woods and villages of the F10 map tiles, zoom 14 |
| `slope` | one class per 100 m cell, measured over 200 m; limits at 3, 6, 10, 15 and 25° | relief tiles, zoom 10; on Nevada and on Normandy, the contour lines of the F10 map; on the Marianas, the shade of a basemap of the world |
| `altitude` | the altitude every 500 m, to the nearest 10 m | the same |
| `roads` | every road and track that DCS drives on, with their rank and the one-way ones | the road file of the game (`.rn4`); on the Persian Gulf, on Nevada, on Normandy and on the Marianas of 1944, the F10 map: no track, no one-way road |
| `railways` | the railways | the road file of the game |
| `bridges` | the viaducts, from end to end; the crossings of roads and railways with rivers; some decks measured one by one | the road file of the game; map layers; F10 map tiles, zooms 14 to 16 |
| `buildings` | footprint and heading of the buildings drawn on the map, inside the fine zones | F10 map tiles, zoom 14 |
| `airfields` | airfields, runways, parking stands | read in the mission editor |
| `towns` | the named places | map layers |

Not known: the relief of two corners, south-west and south-east (the slope is 90° there); the ground below the sea (it is at 0 in the relief tiles, so the valley of the Jordan is said flat); isolated trees and houses smaller than 22 × 11 m, and the turns that DCS forbids at some junctions. On Syria the woods, the villages and the buildings of the F10 map were read on 150 × 180 km around Homs only.

## Sources and licences

- **DCS World**, Eagle Dynamics SA: the F10 map files (`Syria.sup5`, `Syria.gn4`, `towns.lua`), the road files (`.rn4`), the taxiway files (`.rn5`), the F10 map tiles, the relief, the airfields and stands. Facts measured in the game, **for non-commercial use only**. No file of the game is included.
- The map layers and the airfields come from [DCS Airfield Charts](https://github.com/MirabelleBenou/dcs-airfield-charts) (MIT): `layers/` and `render/data/`. So does the reading of the taxiway files (`capture/rn5.py`).
- **Caucasus**, **PersianGulf**, **Nevada**, **Normandy**, **MarianaIslands** and **MarianaIslandsWWII** are read on the F10 map tiles that the [DCS Olympus](https://github.com/Pax1601/DCSOlympus) team made and shares with the community. Thank you!
- The names of the places of **PersianGulf**, of **Nevada**, of **Normandy** and of the two Marianas are © OpenStreetMap contributors, under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/); so is the section `towns` of those files, which can be taken out and used on its own under that licence. Their airfields, stands and names of runways come from pydcs 1.0.0 (LGPL-3.0-or-later).
- The relief of **Nevada** and that of **Normandy** are those of the contour lines of their F10 maps, set on those of the world; that of the two Marianas is that of the world. Relief produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
- The parameters of the map projection are those published by [pydcs](https://github.com/pydcs/dcs).

The roads were checked against ten ways that DCS found by itself for a column (`tests/fixtures/terrain/ways_of_dcs.json`): eight are the same to 1 % and 10 m. The rest has not been checked by driving on it in DCS.

## Making a file again

Python 3.12 or later, with `numpy`, `scipy`, `opencv-python-headless` and, for `extract_roads.py`, `scikit-image`. Each tool says what it wants with `--help`. The same inputs give the same bytes.

The tiles are PNGs of 256 pixels named `<zoom>_<column>_<row>.png`, all the tiles of a zone in one directory. First what is read on them; the roads of the 6,586 tiles around Homs take 5 minutes. The F10 map draws the borders between countries almost as roads: `borders.py` takes them out, with the borders of the map file, which DCS Airfield Charts exports as `autres_Undef.geojson.gz` (`layers/export_couches.py`).

```sh
cd tools/terrain
python3 extract_roads.py     --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out .work/read.npz
python3 borders.py           --tiles <F10 tiles> --zoom 14 --borders <autres_Undef.geojson.gz> --roads .work/read.npz --out .work/roads_fine.npz
python3 extract_buildings.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out .work/buildings.npz
python3 extract_cover.py     --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out .work/cover.npz
python3 elevation.py --tiles <relief tiles> --zoom 10 --out .work/elevation.npy
```

Then one command a section, and the one that puts them together.

```sh
python3 ground.py    --layers <edition> --airfields <game/Syria.json> --taxiways <AirfieldsTaxiways> --buildings .work/buildings.npz --cover .work/cover.npz --out .work/sections
python3 slope.py     --elevation .work/elevation.npy --source "DCS relief tiles, zoom 10" --out .work/sections
python3 altitude.py  --elevation .work/elevation.npy --source "DCS relief tiles, zoom 10" --out .work/sections
python3 roads.py     --layers <edition> --fine .work/roads_fine.npz --out .work/sections
python3 railways.py  --layers <edition> --out .work/sections
python3 bridges.py   --layers <edition> --surveyed <bridges.json> --out .work/sections
python3 buildings.py --buildings .work/buildings.npz --out .work/sections
python3 airfields.py --airfields <game/Syria.json> --shelters <abris/Syria.json> --out .work/sections
python3 towns.py     --layers <edition> --out .work/sections
python3 assemble.py  --sections .work/sections --edition syria-20261228 --out ../../data/terrain
```

### The roads of the game

The sections above give a first file. Its roads, its railways and its bridges are then made again from the road file of the game, `roads/<theatre>.rn4`, and the other sections are taken from the first file, byte for byte. The road file is 0.2 to 3 GB: a script reads it on the machine where DCS is installed and hands over a zip of columns of numbers (`game_roads.py` says which). It is not in this repository, nor is any file of the game.

```sh
python3 roads.py    --game <Syria.zip> --main motorway motorway_slope viaduct_motorway motorway30 motorway30_tunnel motorway35 motorway50 --tolerance 5 --zones-within 10000 --out .work/game
python3 railways.py --game <Syria.zip> --out .work/game
python3 bridges.py  --game <Syria.zip> --onto <the first file> --out .work/game
python3 assemble.py --sections .work/game --onto <the first file> --edition syria-20261231-roads --out ../../data/terrain
```

On Germany, with `--theatre GermanyCW`, the main roads are `motorway motorway_steep viaduct_motorway`. On the Caucasus the game has one kind of road: `--main-like <the first file> --zones-like <the first file>` instead of `--main` and `--zones-within`, and the bridges have no viaduct.

- **What it costs to drive** is written on each edge: it is a length in metres, whatever the kind of road. DCS takes the shortest way.
- **The lines run past their nodes**, by 40 m or so: they are cut where they meet, or every way would be a tenth too long.
- **Not taken**: taxiways, the borders of aprons, and what the file calls `vpp_…`.
- **Bridges**: one of the first file that no road or railway goes by within 90 m is left out (5 of a road and 1 of a railway on the Caucasus, 281 and 2 on Germany, 2 of a road on Syria). They had been read where the F10 map draws a road that DCS has not.

| | roads | tracks | main roads | roads of DCS that the file of before had |
|---|---|---|---|---|
| Syria | 115,600 km | 280,400 km | 11,600 km | 21 % |
| Germany | 267,300 km | 147,600 km | 28,000 km | 98 % |
| Caucasus | 21,100 km | none | 600 km | 89 % |

### A theatre whose tiles cover everything

On Germany (`--theatre GermanyCW` for every tool) the tiles of zoom 14 cover the whole map, 185,000 of them, and are the only source of the water, the railways and the bridges. The edition of the map layers then only gives the names and which roads are main ones. The tiles are worked by squares of 40, in less than 2 GB of memory; `ground.py` needs 3.

```sh
python3 extract_cover.py     --theatre GermanyCW --tiles <F10 tiles> --source "DCS F10 map tiles, zoom 14" --out .work/cover.npz
python3 extract_buildings.py --theatre GermanyCW --tiles <F10 tiles> --source "DCS F10 map tiles, zoom 14" --out .work/buildings.npz
python3 extract_roads.py     --theatre GermanyCW --tiles <F10 tiles> --source "DCS F10 map tiles, zoom 14" --tolerance 2 --out .work/read.npz
python3 light_borders.py     --theatre GermanyCW --tiles <F10 tiles> --roads .work/read.npz --out .work/roads.npz
python3 extract_railways.py  --theatre GermanyCW --tiles <F10 tiles> --source "DCS F10 map tiles, zoom 14" --tolerance 5 --out .work/rails.npz
python3 extract_bridges.py   --theatre GermanyCW --tiles <F10 tiles> --source "DCS F10 map tiles, zoom 14" --roads .work/roads.npz --rails .work/rails.npz --out .work/bridges.npz
```

The sections are made as above, but for these:

```sh
python3 slope.py    --theatre GermanyCW --elevation .work/elevation.npy --source "DCS relief tiles, zoom 10" --cover .work/cover.npz --out .work/sections
python3 roads.py    --theatre GermanyCW --layers <edition> --fine .work/roads.npz --everywhere --tolerance 10 --out .work/sections
python3 railways.py --theatre GermanyCW --tiles .work/rails.npz --out .work/sections
python3 bridges.py  --theatre GermanyCW --found .work/bridges.npz --out .work/sections
```

Its map file mixes the borders between countries with the main roads, but over green fields their red is plainly lighter: `light_borders.py` tells them by that alone.

Where there is no tile, the slope is said to be 90°, and nothing is placed there.

### The Caucasus

The game has no map file for the Caucasus that we can read. Its F10 map comes from the tiles of DCS Olympus, whose drawing is another one: flat colours without shade, that `flat_map.py` tells apart (`DRAWN_FLAT` in `theatres.py` says which theatres are drawn so). It draws the coast in the brown of the roads, three times as wide, and at zoom 13 the borders between countries in a redder brown: both are left out as the roads are read, without `light_borders.py`.

- **Zoom 14 is there only where something is built.** `fill_tiles.py` makes the other tiles from those of zoom 13, that are everywhere on the detailed part of the map: 95,000 tiles in all.
- **Around the detailed part** (the Crimea, Turkey, the steppe of the north), DCS has bare ground, without roads or houses. It is read at zoom 11: free ground and water, with their slope. `coverage()` is `fine` on the detailed part only, and `none` around it: the generator places no objective there, and the page says so.
- **A cell is free only when all of it is bare** (`--free-share 1`), where Syria and Germany ask for three quarters; a cell that holds a house, even a small one, or a stream, is not free.
- **The sea** is read again at zoom 11, whole: a cell that it says wholly under water is never free and has no slope, and `assemble.py --sea .work/sea.npz` refuses a file where one is.
- **The main roads** are those drawn wider than the others; `extract_roads.py` writes which ones.
- **The bridges**: every one of the 1,307 but one stands on a dark deck that the map draws over the water, and every deck looked at (71) has its bridge.
- The names of the places are those of `towns.json` of DCS Mission Plan.

```sh
python3 fill_tiles.py    --tiles <tiles of zoom 14> --below <tiles of zoom 13>
python3 extract_cover.py --theatre Caucasus --tiles <tiles of zoom 14> --source "<their name>" --out .work/cover.npz
python3 extract_cover.py --theatre Caucasus --tiles <tiles of zoom 11> --zoom 11 --source "<their name>" --besides .work/cover.npz --out .work/around.npz
python3 extract_cover.py --theatre Caucasus --tiles <tiles of zoom 11> --zoom 11 --source "<their name>" --out .work/sea.npz
```

then the other `extract_….py` as for Germany, and the sections as for Germany, but for these:

```sh
python3 ground.py --theatre Caucasus --layers <names> --airfields <game/Caucasus.json> --taxiways <AirfieldsTaxiways> --buildings .work/buildings.npz --cover .work/cover.npz .work/around.npz --free-share 1 --sea .work/sea.npz --out .work/sections
python3 slope.py  --theatre Caucasus --elevation .work/elevation.npy --source "DCS relief tiles, zoom 10" --cover .work/cover.npz .work/around.npz --sea .work/sea.npz --out .work/sections
python3 roads.py  --theatre Caucasus --layers <names> --fine .work/roads.npz --everywhere --tolerance 5 --out .work/sections
```

`<names>` is a directory with a `MANIFESTE.json` (the name of the edition) and a `noms.csv` (`nom`, `lat`, `lon`).

### The Persian Gulf

Its tiles come from DCS Olympus too, in a third drawing: the colours of the game's own map, that of Syria, but flat, without any shade of relief. `flat_map.py` has two drawings, `GREEN` for the Caucasus and `SAND` for this one. There is no wood on this map, no line along the coast and no border between countries. Decks and houses are of one grey, ramps and power lines one pixel wide: a line of that grey is a deck only over water, sand or a town, between two roads that face each other.

- **The tiles of zoom 14** are those of the land within 120 km of an airfield, 50,358 of them. The server has none around Bandar-e-Jask, south of a line that goes by steps from 23.5° to 24.2° N in the Emirates, north of 30.6° N, nor in the far east of the map. `fill_tiles.py --sea` adds the open sea from zoom 11 (38,740 tiles), so that the islands and both shores are one piece.
- **Two fine zones** (`--pieces 500`): both shores with the islands, and Shiraz. Everywhere else `coverage()` is `none`: DCS may well have roads there, nobody has read them. The ground, the water, the towns and the slope come from zoom 11.
- **The runways** are measured by `extract_runways.py`: pydcs has their names, not their place. Each goes from the white stripes of one threshold to those of the other; the 19 localizers of the game, at ten airfields, agree with their headings to a fifth of a degree. Where aprons touch a runway all along, its width is the usual one, 60 m. Bandar-e-Jask is off the tiles, Tunb Kochak has no stripes, and the third runway that pydcs gives to Abu Dhabi is not on the map: they are left out.
- **The taxiways** are not known: an airfield is its runways, its stands and the concrete that the map draws.
- **The roads that are pale on sand** are read: over three squares of 20 km that were looked at again by eye, 0.0 % of their length is missing in the west of Qeshm, 0.3 % south of Dubai, 1.6 % around the town of Qeshm. What is missing are loops and stretches that touch no other road and are shorter than 1.5 km: `extract_roads.py` leaves these out. The thin olive lines that run beside the roads, or across the island, are power lines.
- **The names** (`osm_names.py`) are those of OpenStreetMap, from the layer `places` of a Protomaps basemap, in Latin letters and where the tiles have houses within 500 m. Those that the F10 map draws are five pixels high, and could not be read.

```sh
python3 fill_tiles.py       --theatre PersianGulf --tiles <tiles of zoom 14> --sea <tiles of zoom 11>
python3 extract_runways.py  --theatre PersianGulf --tiles <tiles of zoom 14> --out .work/airfields.json
python3 extract_roads.py    --theatre PersianGulf --tiles <tiles of zoom 14> --source "<their name>" --tolerance 2 --pieces 500 --out .work/roads.npz
python3 extract_railways.py --theatre PersianGulf --tiles <tiles of zoom 14> --source "<their name>" --tolerance 5 --pieces 500 --out .work/rails.npz
python3 osm_names.py        --theatre PersianGulf --basemap <region.pmtiles> --cover .work/cover.npz --edition persiangulf-20261231 --out <names>
```

The rest is made as for the Caucasus, without `--taxiways` nor `--shelters`, and with `.work/airfields.json` for airfields.

### Nevada

Its tiles come from DCS Olympus, in the drawing of the Persian Gulf with colours of its own (`DESERT` in `flat_map.py`): a brown that darkens with the altitude, woods in a browner green, railways in a dark brown line beside the military grid. Zoom 14 has the whole detailed part, 28,458 tiles; `fill_tiles.py` makes the few that miss from zoom 13, and zoom 11 gives the rest of the map, as on the Caucasus.

- **The runways**: the compass is twelve degrees east there, and the small airfields have no stripes that the tiles show: those are the longest straight strips with their heading. 22 of 26 are found; Echo Bay, Lincoln County, Mina and the second runway of Tonopah are not.
- **The dry lakes** are of the grey of concrete: beyond 6 km from every airfield, that grey is bare ground (`--concrete-within 6000`).
- **The relief**: nobody has the relief tiles of this map. Its F10 map draws a contour line every 25 m. `extract_contours.py` counts them along both ways, which gives the slope; `drawn_relief.py` makes a surface of these counts, set on the contour lines of the world, every 200 m, that a basemap carries. Those lines and the colour of the ground, that darkens up to 1,300 m, say which way is up, and never the slope. On the Persian Gulf, where the relief of the game is known, the same tools are 17 m off in the middle and 83 m for one place in ten, and 2.7 % of the ground that they say under 10° is steeper; on Nevada, twelve airfields are within 20 m of their altitude in the middle, and 110 m at worst, at the bottom of a closed valley (Lincoln County).
- **The railways**: a single track is thinner than a pixel, and a line that leans is never pure; both are told by how much of the black is in them, over the ground around. No name of this map is black, so that a railway of 800 m that touches no other is kept (`--island 800`): 666 km in 67 lines. By a reader of their own, 3 to 4 % of the black lines of the tiles still have none beside them, by pieces of 200 to 800 m; and every new line that was looked at is one. Pieces shorter than a house is long are put together along their line (`_dashes`). A blend is good for a railway alone, that is a long thin line: a shade has the same colour, and `_desert_dark` and `_desert_deck` only take the pure black for a house or a deck.
- **The names of the ranges** are written across the map in letters of a kilometre: what is under them is not read, and passes for bare ground.
- **The stands are on level ground** (`drawn_relief.py --airfields`): their numbers, the edges of the taxiways and the pads beside them have the colour of a contour line, and no cell within 150 m of a stand counts them.
- **`slope.py --at-least`** never says less than what the lines say by themselves: a surface is always smoother than they are.

```sh
python3 extract_contours.py --theatre Nevada --tiles <tiles of zoom 14> --below <tiles of zoom 13> --out .work/contours.npz
python3 drawn_relief.py     --theatre Nevada --contours .work/contours.npz --cover .work/cover.npz --airfields .work/airfields.json --basemap <region.pmtiles> --out .work/elevation.npy --steepness .work/steepness.npy
python3 extract_roads.py    --theatre Nevada --tiles <tiles of zoom 14> --source "<their name>" --tolerance 2 --side 20 --pieces 500 --out .work/roads.npz
python3 extract_railways.py --theatre Nevada --tiles <tiles of zoom 14> --source "<their name>" --tolerance 5 --side 20 --pieces 500 --island 800 --out .work/rails.npz
python3 ground.py           --theatre Nevada --layers <names> --airfields .work/airfields.json --buildings .work/buildings.npz --cover .work/cover.npz .work/around.npz --free-share 1 --concrete-within 6000 --out .work/sections
python3 slope.py            --theatre Nevada --elevation .work/elevation.npy --at-least .work/steepness.npy --source "<contour lines>" "<Copernicus>" --cover .work/cover.npz .work/around.npz --out .work/sections
python3 altitude.py         --theatre Nevada --elevation .work/elevation.npy --source "<contour lines>" "<Copernicus>" --within 20 --out .work/sections
```

The rest is made as for the Persian Gulf, without the sea.

### Normandy

Its tiles come from DCS Olympus, in the drawing of the Caucasus without the line along the coast (`MEADOW` in `flat_map.py`): 37,720 tiles of zoom 14 on both shores of the Channel, those that miss made from zoom 13, and the sea from zoom 11 (24,299 tiles), so that the two shores are one piece.

- **The names of the villages** are written in a dark blue that is a blend of no water: without that rule, a village became a pond at the altitude of the sea.
- **The small roads** are thin, and half of the brown of the others: `_meadow_roads` tells them from the contour lines, that are a quarter of it.
- **Bridges without a deck**: some roads stop at a river, each at a small pale mark, and the map draws nothing between the two. Two roads are one over the water, and a bridge is there, only when both marks are seen: 514 bridges. Where one is missing, or is but the edge of a quay (`_quays`), and no deck in black is drawn, nothing is joined: 44 places, for which 4 ways in 1,300 are lost.
- **The runways** have no marks: a runway is the longest straight strip of concrete with its heading, sixteen degrees off at most, for the compass was ten degrees west in 1944. 85 are found at 59 airfields; 22 airfields are of grass, and the map draws no runway there.
- **Eight airfields came after the tiles** (`UNSEEN` in `theatres.py`): the tiles show fields and houses there. `airfields.py` marks them, and the generator sends nobody from there.
- **The relief** is read as that of Nevada. The colours of the ground are those of the Caucasus a quarter higher up: so say the ground of 22 airfields and the contour line of 200 m of the world. Fourteen airfields are within 15 m of their altitude in the world in the middle, and 68 m at worst, on top of a hill (Biggin Hill).

The commands are those of Nevada, with the sea:

```sh
python3 fill_tiles.py       --theatre Normandy --tiles <tiles of zoom 14> --sea <tiles of zoom 11>
python3 drawn_relief.py     --theatre Normandy --contours .work/contours.npz --cover .work/cover.npz --airfields .work/airfields.json --sea .work/sea.npz --basemap <region.pmtiles> --out .work/elevation.npy --steepness .work/steepness.npy
python3 ground.py           --theatre Normandy --layers <names> --airfields .work/airfields.json --buildings .work/buildings.npz --cover .work/cover.npz .work/around.npz --free-share 1 --sea .work/sea.npz --out .work/sections
```

### The Marianas, today and in 1944

Two maps of the same islands, from Guam to Pagan, in two drawings of their own (`ISLE` and `OLD_ISLE` in `flat_map.py`). All is read at zoom 16, 2.3 m a pixel, 4,672 and 5,484 tiles; the sea at zoom 11. The tiles of today are older than the rework that the map had in February 2026.

- **The ground has cells of 25 m** (`finer` in `theatres.py`), and a cell is free when all of it is. Most of the islands is a jungle, whose clearings are 50 to 300 m wide: cells of 100 m, as elsewhere, leave 33 km² of bare ground out of 152, today. Of 12,600 points drawn by chance on the land of the two maps, and looked at with other colours than those of the tools, none was said free and was not. The sparse trees of the savanna are drawn one by one, and are seen.
- **The relief** is that of the real world, and not that of the game: these maps draw one colour for each sort of ground, and no contour line. `shaded_relief.py` adds up the steps that the shade of a basemap (Copernicus) tells along the light, from a shore to the other. On Qeshm, an island of the Persian Gulf whose relief is known, it is 8 m off in the middle and 35 m for one place in ten, and 4 % of the ground that it says under 10° is steeper. Six airfields that stand on plateaus above the cliffs are given their height.
- **The roads** of today are those of the game, 3,485 km with 461 km of tracks, `motorway` being the main ones (`--game … --main motorway --zones-like <the first file>`); what the game calls `sidewalks` is a road like the others. They had been read on the tiles before: 96 % of what was read lies within 10 m of a road of the game, and 98 % of the roads of the game were read. So those of 1944 are read on the tiles, in cream, as long as nobody has its road file. There the map draws the rivers over the roads: where it shows no bridge, the two roads are not joined: 187 places, for which one way in twenty is lost under 8 km, and one in eight from 8 to 20 km. Bridges are a deck, purple today and brown in 1944.
- **The runways**: North West Field and Pagan have none that the tiles show. The airfields of 1944 come from dcs-retribution/pydcs.
- **The sugar railways** of 1944 are of a darker gold than the roads, and cut in short pieces by the trees: one kilometre is kept.

```sh
python3 extract_cover.py    --theatre MarianaIslands --tiles <tiles of zoom 16> --zoom 16 --source "<their name>" --out .work/cover.npz
python3 extract_roads.py    --theatre MarianaIslands --tiles <tiles of zoom 16> --zoom 16 --source "<their name>" --tolerance 2 --side 16 --pieces 4 --out .work/roads.npz
python3 shaded_relief.py    --theatre MarianaIslands --shade <relief.pmtiles> --basemap <region.pmtiles> --sea .work/sea.npz --out .work/elevation.npy
python3 slope.py            --theatre MarianaIslands --elevation .work/elevation.npy --source "<shade>" "<Copernicus>" --cover .work/cover.npz .work/around.npz --sea .work/sea.npz --airfields .work/airfields.json --out .work/sections
```

The rest is made as for Normandy, with `--zoom 16`; `--theatre MarianaIslandsWWII` for 1944.

The test terrain is the same thing through a window: add `--window 28400 50800 -4000 16800` to every section tool, and give `assemble.py` `--file tests/fixtures/terrain/jablah.mgt` instead of `--out`.

`tests/test_terrain_tools.py` runs all of them on a made-up square of 3.2 km.

## The front line of Germany

`front` of `GermanyCW` in `data/tables/theatres.json` (written by `tools/tables/our_words.py`) is no part of the terrain file: 158 points in DCS metres that part the two sides for the generator. It is good to about a kilometre, and three or four at worst: it says who is at home, and is not a survey. From the first point to the last:

- **At sea** (the first 9): halfway between the coasts of Denmark and of East Germany, Bornholm in the west. The map draws no limit there; the points were chosen by hand.
- **From the Baltic to the south of Hof**: the border that the F10 tiles of zoom 14 draw in light red, the one that `light_borders.py` takes out of the roads. Its pixels were gathered at 95 m, the points picked on them by hand where it is seen, and between two of them where a road, a river or a town hides it; around Geisa, Tann and Frankenheim, on the cleared strip of its fences. Lines were then made simple to 600 m. Half of the points are less than 250 m from the red of the tiles.
- **From there to the south-east** (the last 17): the border of Bavaria, then of Austria, with Czechoslovakia, from degrees rounded to the hundredth. Most of it is off the tiles, where nothing can be placed.

Czechoslovakia is in the east; West Berlin is not told apart, and its airfields are red. Every airfield whose name says `FRG` or `GDR` is on its side of the line, but `H FRG 14` and `H FRG 15`, which the map has near Berlin.
