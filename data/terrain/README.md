# Terrain files

One file per theatre, `<theatre>-<first 12 hex of its sha256>.mgt`, and `index.json`: theatre → file, sha256, size. `src/terrain/` reads them; `tools/terrain/` makes them. They are never embedded in the page. The files that `index.json` no longer names stay: the pages of older releases still ask for them.

## What is inside

| section | what | from |
|---|---|---|
| `ground` | one class per 100 m cell: free, water, forest, town, airfield | map layers, airfields, taxiway files, buildings; in the fine zones, the woods and villages of the F10 map tiles, zoom 14 |
| `slope` | one class per 100 m cell, measured over 200 m; limits at 3, 6, 10, 15 and 25° | relief tiles, zoom 10 |
| `altitude` | the altitude every 500 m, to the nearest 10 m | relief tiles, zoom 10 |
| `roads` | every road and track that DCS drives on, with their rank and the one-way ones | the road file of the game (`.rn4`) |
| `railways` | the railways | the road file of the game |
| `bridges` | the viaducts, from end to end; the crossings of roads and railways with rivers; some decks measured one by one | the road file of the game; map layers; F10 map tiles, zooms 14 to 16 |
| `buildings` | footprint and heading of the buildings drawn on the map, inside the fine zones | F10 map tiles, zoom 14 |
| `airfields` | airfields, runways, parking stands | read in the mission editor |
| `towns` | the named places | map layers |

Not known: the relief of two corners, south-west and south-east (the slope is 90° there); the ground below the sea (it is at 0 in the relief tiles, so the valley of the Jordan is said flat); isolated trees and houses smaller than 22 × 11 m, and the turns that DCS forbids at some junctions. On Syria the woods, the villages and the buildings of the F10 map were read on 150 × 180 km around Homs only.

## Sources and licences

- **DCS World**, Eagle Dynamics SA: the F10 map files (`Syria.sup5`, `Syria.gn4`, `towns.lua`), the road files (`.rn4`), the taxiway files (`.rn5`), the F10 map tiles, the relief, the airfields and stands. Facts measured in the game, **for non-commercial use only**. No file of the game is included.
- The map layers and the airfields come from [DCS Airfield Charts](https://github.com/MirabelleBenou/dcs-airfield-charts) (MIT): `layers/` and `render/data/`. So does the reading of the taxiway files (`capture/rn5.py`).
- **Caucasus** is read on the F10 map tiles that the [DCS Olympus](https://github.com/Pax1601/DCSOlympus) team made and shares with the community. Thank you!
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

The test terrain is the same thing through a window: add `--window 28400 50800 -4000 16800` to every section tool, and give `assemble.py` `--file tests/fixtures/terrain/jablah.mgt` instead of `--out`.

`tests/test_terrain_tools.py` runs all of them on a made-up square of 3.2 km.

## The front line of Germany

`front` of `GermanyCW` in `data/tables/theatres.json` (written by `tools/tables/our_words.py`) is no part of the terrain file: 158 points in DCS metres that part the two sides for the generator. It is good to about a kilometre, and three or four at worst: it says who is at home, and is not a survey. From the first point to the last:

- **At sea** (the first 9): halfway between the coasts of Denmark and of East Germany, Bornholm in the west. The map draws no limit there; the points were chosen by hand.
- **From the Baltic to the south of Hof**: the border that the F10 tiles of zoom 14 draw in light red, the one that `light_borders.py` takes out of the roads. Its pixels were gathered at 95 m, the points picked on them by hand where it is seen, and between two of them where a road, a river or a town hides it; around Geisa, Tann and Frankenheim, on the cleared strip of its fences. Lines were then made simple to 600 m. Half of the points are less than 250 m from the red of the tiles.
- **From there to the south-east** (the last 17): the border of Bavaria, then of Austria, with Czechoslovakia, from degrees rounded to the hundredth. Most of it is off the tiles, where nothing can be placed.

Czechoslovakia is in the east; West Berlin is not told apart, and its airfields are red. Every airfield whose name says `FRG` or `GDR` is on its side of the line, but `H FRG 14` and `H FRG 15`, which the map has near Berlin.
