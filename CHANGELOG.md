# Changelog

All notable changes to **DCS Mission Generator**, newest first. Format loosely follows [Keep a Changelog](https://keepachangelog.com).

### Version numbers

Each release is a GitHub release tagged `MG-V<major>.<minor>.<patch>`:
- **major**: a redesign, or a file format that breaks;
- **minor**: a new screen or function, or a change visible everywhere;
- **patch**: fixes.

Between two releases, the page shows its build number at the foot of the panel — `MG-V0.1.0+3` is the third update since 0.1.0. A released file shows none.

## Unreleased

- **A flight goes on the stand that you tap.** From close, with the tool of the flights, the free stands that fit are circled; the first
  aircraft takes the one that you tap, and the others those that follow.
- **A parked flight moves from stand to stand**, whole or one aircraft at a time. An aircraft dropped on the stand of another one of its
  flight swaps with it.
- **Ships keep their formation when their route turns.** The escort stays where it was around the first ship.
- **A group of ships has a handle**, on the map and in 3D. It turns the group and its route together.
- **The assistant starts at the first touch** on a tablet, even with the keyboard open.
- **The settings button of the assistant** opens the settings, brings them in sight, and closes them.
- **Clearer words**: “Prepare the prompt”, the limit of a request, and “Multi-select”.
- **You can put things where the DCS editor takes them**: on an airfield, in a village, in a wood, on a slope. The page tells you when the
  ground is unusual and shows the closest free place. Vehicles in the water and ships on land are still refused, as in the DCS editor.
- **Several groups moved together keep their distances**, whatever the ground.
- **Units on an airfield** are no longer reported by the checks.
- **A ship that would cross land** is now reported by the checks.

## MG-V0.13.1 — 2027-01-02

- **Nothing stands on a parked aircraft any more.** « Give life » put the tool box under the wing, and DCS stood it on the wing; a cone or
  a tug could also be on a nose or a tail. The tools are now beside the nose, and all the rest is clear of the body, the wing and the tail;
  the ladder of an aircraft with propellers is behind its wing.
- **A mission that you have already made does not change by itself.** Open « Settings… » beside its life, then touch « Draw again »: the
  level, the bases and the stands kept free stay as you had asked, and other aircraft are drawn, with what stands around them. Wherever you
  moved, changed or locked something, that aircraft and all that stands around it stay as they are: move its tool box by hand.

## MG-V0.13.0 — 2027-01-01

**Give life to the bases, in one touch.** « Give life », in the list of the mission, fills the bases that the players leave from: parked
aircraft, ladders, tugs, cones and extinguishers around them, trucks, stores, tents and men. Another touch takes all of it away. It works
on a mission that the page has drawn, on a `.miz` that you open and on an empty map, without any script. **DCS has
played it with flights of the AI**: eight came down and four left between sixteen parked statics, and none was hindered. Not with players
yet; the page says so.

- **It does not get in the way**: nothing on the stands of the flights, nor within 25 m of an aircraft that leaves, nor on a runway or
  the way of a column, nor under a shelter or in a building that the map knows. Beside a large building that you put by hand, look: its
  size is not always known. The stands for planes alone, which may be in a hangar, are left alone where the airfield has more of the
  others. A stand stays free for each aircraft that lands, with four more where players come, and no more than half of the rest is taken;
  half as many aircraft, far from the runway, where the AI lands. Everything is a static: nothing shoots, nothing sees,
  nothing moves, and the draw, the threat and the briefing stay the same.
- **Of its time and of its country**: the aircraft that the country flew that year, those of the players among them, two or three types in
  clusters with gaps, and the trucks of its side. Nearly ninety countries have a line of their own, among the aircraft that DCS gives them,
  and their own colours when DCS has them. For a year of which we know nothing about a country, what was common on its side that year: in
  the west transports and helicopters only; in the east fighters and trainers too (a MiG-21 in 1985, say).
- **It goes when the base changes hands**, and it does not keep a country on a side: both are said.
- **Light, normal or rich**, with the number of objects before you put them and what there was no room for. « Settings… » chooses the bases
  (those of the players, the whole side, or those that you show on the map) and how many stands are kept free.
- **A pad in the field** gets helicopters in the grass, tents, stores and a windsock around it, never on it. On an empty map, the page
  offers a helicopter base to put.
- On the map, one sign for each base from afar, each thing from close; an eye hides them. In the list, one line. A parked aircraft and what
  stands around it move together. On the F10 map of DCS, nothing of it shows.
- A new draw takes the life away, draws the same mission as without it, and puts it back. A flight that you put on one of its stands takes
  the stand, and the page says it. What you moved or locked stays when it is drawn again.
- The order of « Generate… » has it too, and the assistant: « put some life on the base ».
- By hand, the same equipment is in the list of the buildings, and any static can stand on a parking stand.

**The decks of the ships come alive too.** « Give life » has a box for them, and the sheet of a ship has « Give life to this deck »:
parked aircraft of the ship, of its flights and of the year, tractors, a fire truck and the men of the deck beside the island. They are
tied to the ship: they move and turn with it. Played in DCS on eight ships: everyone who left came back, and nothing slid.

- **No flight is hindered.** Nothing of it is within twelve metres of a place where an aircraft of the mission is expected to leave or to
  come back, more for a big one, nor on a catapult or the landing area; on a lift, only where DCS was seen to go around it.
- Open today: every ship with a known deck that no flight uses; with helicopters alone aboard, the Tarawa and the Invincible; with planes,
  the Nimitz class, the Forrestal and the Kuznetsov of 2017, which then have aircraft alone, on the very places where DCS was seen to go around
  them. The others, and helicopters alone on those three, wait for a trial, and the page says so. Where players may appear during the game,
  nothing is put. No men on the Nimitz class: the Supercarrier module has its own.
- **No more than a hundred things in one place**, those that the mission had included: in DCS, 100 in one view cost 12 % of the pictures
  a second, 200 cost 44 %, and nothing once they are behind one's back. The page says how many it leaves out.
- A flight that is added afterwards, a ship that is changed or taken away: what was in the way leaves the deck, and it is said.
- **By hand**: « Put on the deck », on the sheet of a ship, opens the plan of its deck. Choose an aircraft, a tractor or a man: a touch on
  a free place puts it; the others say whose way it would be in, or what it touches, and take it all the same if you insist. A new check
  says it too. The plan of the deck of a flight shows what stands there.
- In 3D, a ship whose deck is known has its true outline, with its island and its lifts.

**A fifth kind of mission: « Transport ».** Squads wait, helicopters take them to troops of ours, before a given hour.

- The draw chooses a pick-up 5 to 15 km from the base, or beside the airfield in an easy mission, and a drop-off on our side or just in front,
  held by our troops. Each aircraft has 60 m of open ground, without a wood, a house, a road or a railway. Nothing that fires reaches either
  place; the guns and the short missiles are beside the way, and the route goes round them. In a hard mission, a patrol gets there after the hour.
- One squad for each aircraft, and never more men than it takes: eight at most, fewer when the flights are many or the aircraft is heavy. One
  aircraft alone goes twice. The cabin is that of DCS: three men in a Ka-27, four in a SH-60B. Say how many aircraft will have a crew, and
  the others go back for the rest: the session and the hour count it, with the time that the AI was seen to stay on the ground.
- The crews land, wait and leave with their men by the trigger « Carry troops », and the AI by its own orders. The flights of players are one
  success: three groups in four of all of them, so that one lost aircraft among four is no failure; of one or two groups, all. Each message says which
  drop-off it is about.
- Put the hour H back, and the time limit and the late patrol go with it, which the page says beside the button. A check says when the routes bring the men down after the limit,
  when the way of a flight no longer goes by the men or the drop-off, and when the AI would come where nobody waits. A flight that you moved
  or locked keeps its men and its drop-off in the next draw.
- The result and the briefing say who waits, where, how many, by what hour, and what may come after it. That hour is one and the same in the
  result, the briefing, the notes and the sentences of the triggers: change the hour of the mission, or the limit itself, and all of them
  follow; take the limit away, and none of them says an hour. A training starts at the hour that the mission has now.
- A training, a new draw of one group,
  the notes of whoever runs the mission and the assistant know this kind of mission.
- Other flights open the way, cover or look for the enemy. An order where nobody has a cabin says so, and offers a flight of the AI that has one.
- **Played in DCS by the AI, not by players yet.** The exact slope and the power lines cannot be seen here: look at both places before you fly.

**« Troops are in place »**, a new trigger sentence: it counts the squads that a flight of the AI has put down at a place, with a share that
is enough, a time limit and a mark on the F10 map. A drawn transport has one for each flight of the AI.

**« Carry troops » can have a time limit**, among its settings and told in its sentence (« before 06:35 »), with a text when it has passed. One end is told: in time, too late, or no longer
possible. Men who get off no longer stand on a railway.

**In a close support, somebody is left to save.** In DCS, twice out of twice, our three vehicles were gone or all but one a minute and a
half after the first shot, before the pilots came.

- **The two forces wait for the players**, and neither fires nor moves until a flight is near, whatever the hour: one that is late finds no
  graveyard, and one that is early does not wait over an empty field. The result, the reasons and the briefing say that first. From then on
  the time counts. Armoured carriers then need some five minutes to be in range, and fire about two minutes after the flights are over the
  objective: DCS showed it, to half a minute.
- **Tanks do not wait for that**: the fight begins as the flights arrive, and the page and the briefing say which side has tanks. In DCS, T-55
  and M-60 opened with high explosive a few seconds after they woke, 3.8 km apart, and three minutes before the planes came: these found two
  T-55 left out of seven. Forces that are in range of each other as they wake now do so when a flight is about a minute from the objective,
  some 3 km for a helicopter and 10 for a plane. DCS has not played it this way yet.
- The hour of the first shots is only given for flights that are on time, and follows them when you change their base, their start or their
  way. Nobody knows how long ours hold, and no number of minutes is promised.
- With helicopters and planes of players together, the fight waits for the helicopters; from the hour at which these should be there, it is
  enough that the planes came, and the briefing says so. Helicopters that are later than that may find it over: when you send them later,
  the page and the briefing give the hour at which it then begins, and a check says that it is without them, with « Set the others by » to
  put it right.
- A force of yours that has ours in range from where it stands, and that you make the objective, only wakes as the flights arrive.
- How far apart they wait and fight depends on their weapons, and ours never go to those that reach further than theirs, nor to a place from
  where nobody would fire.
- Two forces that you lock go on waiting when you draw something else, for the flights that are left, or for any aircraft of their side.
- « A fight waits for the players » is a new sentence of the triggers, for two ground forces of two vehicles at least that you placed. Seen in
  DCS with flights of the AI, not with players yet. It says when a force or a flight has changed sides, when another sentence holds the same
  two forces, and when they are too near each other or too far to fight.

**The fight of a close support is yours to set**, in « Generate… » under « The fight ».

- **The size of each force**: small (3 to 4 vehicles), medium (5 to 7) or large (8 to 11), tanks and armoured vehicles alone being counted;
  or for the draw to choose, as before. Without a word, ours are a little weaker than the enemy, by the difficulty; a size that you choose
  goes before that. Nothing is refused: the result says how many vehicles are on each side and how strong one is against the other, and
  warns when one crushes the other. Where there is no room for a size, or when it is more than the flights can meet, the nearest one below
  is taken, and that is said. Another draw, a training and the assistant keep your choice.
- **When it begins**: as the flights arrive, as before; before the flights arrive, with one to ten minutes, tanks and lighter vehicles alike;
  or from the start, without waiting, and the page says by how long the flights are then late. Two forces do not wake when a flight is more
  than 60 km away, nor close to its base: when that leaves fewer minutes than you asked, the page says how many. The result and the
  briefing say what you chose, and a link of the result goes to what starts the fight; what the draw had said of it then goes, or follows.
  The organiser's sheet says when the fight waits for nobody, and not the minutes that you asked for. DCS has not played these two yet.
- **A close support says first what it is**, before and after the draw: our troops are fighting the enemy, the flights come to destroy it, and
  this enemy is the objective.

**The Marianas have their ground, today and in 1944**: jungle and clearings, slopes, houses, roads and bridges. The two maps leave the list
of those without their ground. Each file is downloaded once (less than 1 MB), and has its offline page.

- The generator draws strikes, air defence and transports there, and ships at sea for the flights that are to leave from one. It does not offer
  a close support, nor an interdiction in 1944: no place of these islands holds one, and the form says so. An interdiction of today finds its
  road in the south of Guam, hardly anywhere else.
- The roads are those of the game on the map of today, tracks included; in 1944, those of its F10 map.
- The relief is that of the real world, and not that of DCS: often to fifteen metres, sometimes to seventy and more. The ground of the game may
  be steeper: one place in ten of a draw was steeper in DCS than its limit, one building in four. The page says it: look before the flight.
- An island as small as 25 m is seen by the ships that the draw puts.
- DCS was asked about 19,000 points of the map of today: no bare ground of the page is in its sea, and one point of its land in fifty is water
  for the page. The map of 1944 was not asked.
- On a map of 1944, Normandy too, the form says that the mission is of another year, and why no date of 1944 is proposed.

**What DCS has shown since.**

- **The ground of the Persian Gulf and of Normandy was asked to DCS**: of 6,000 places where the generator puts something, none is in the
  water, and the stands and the tower frequencies are all right. **Their roads are not quite those of the game**: read on the F10 map, they
  cross where the game does not. On the Gulf, a column that an interdiction was after turned back half way. The roads of the game itself,
  as Syria, Germany, the Caucasus and the Marianas have them, come next; until then, look at the way of a column in DCS.
- **The hours of a strike count the engines**, and the point `SHIP` is where the ship will be at the hour that it says,
  also when you send the flight later.
- A cold start is longer on a large airfield (14 minutes) and shorter on a ship (6). With its engines running, a helicopter is in the air in a
  minute, and a plane in three.
- Columns are reckoned at the speed that DCS gives them on each map, light armour across the fields too.
- **A plane that takes fuel finds the tanker at its point**: the tanker starts a little later for it. When it cannot, for it serves another
  flight or has an hour of its own, the page says that joining it and coming back takes 10 to 16 minutes more. The racetrack on the map is the
  one that DCS flies.
- **F-4E that hunt radars**: in our test, DCS counted no AGM-45A aboard, and the page says so where this loadout is chosen. From 1972 on, they
  get the AGM-45B, which this aircraft has fired in DCS; the one that we write has not been seen yet.
- A deck that has room for the planes and the helicopters of a mission is no longer said to be full.
- The temperatures that DCS allows, by season, are known for Germany and the Caucasus.

## MG-V0.12.0 — 2027-01-01

**Describe the mission, and see it before you accept it.** The button « Assistant » of the bar opens a panel, a sheet at the bottom of a
narrow screen. Write what you want, in French or in English: « a night strike on a depot, four helicopters, light defence », « replace the
T-72 by T-55 and make it rain », « further from the town ».

- The assistant works on a **draft**. The map shows it in the place of the mission, with a band, a dashed frame, a ring around what is new and
  a cross where something goes away. Touch a symbol to know what it is, and what becomes of it. The card says all that changes, with its
  value, in the words of « Undo »: it compares the two missions. What was refused and why, and the checks that it gives rise to, come with
  it. What it takes out of a file that you opened is named apart.
- **The card says what you will fly, and against what**: « 4 × OH-58D, attack, from Minakh », how hard the enemy is, the objective with all
  that defends it, then each other site. What every site is made of, the name of the mission and the side of the airfields are one touch
  further, under « The details ».
- **Nothing changes until « Apply »**, which is one step of undo. Answer to go on from there, or drop it. When you change the mission in the
  meantime, the proposal follows, or says that it no longer holds and what changed: it never touches what you put by hand. When you undo it,
  its card says so, and you can take it again.
- It asks the generator for a whole mission, and retouches with the same operations and the same refusals as the page. It does not open or
  save anything, and leaves locked groups alone. No script comes in, goes out or is copied by it.
- **Say where a column leaves from and where it goes**: « stop a convoy between Homs and Hama ». The card says where it really goes, and when
  it gets there by the road.
- **Nothing goes by in silence**: a flight given to the AI because it serves another one, a flight that has no place, a base, an aircraft or a
  group that another draw changed are on the card.
- **With a key of the Claude API**, pasted in the page: it stays there until the page closes, or on the device if you ask, and it only goes to
  api.anthropic.com. Erasing it erases it in every window of the page. You choose the model and the limit of a request, which is not passed;
  each answer says what it cost at most. Each limit says what it is enough for with that model, and one that is too low is refused before
  anything goes out. A key of a whole organization needs a workspace: the page says so. **Without a key**, the page prepares a text for the
  assistant that you have already, and reads its answer.
- Nothing goes out as long as you have not sent anything.

- **The cross of what goes away is touched** like the rest: it says its name and what it is made of. A pile of symbols in a proposal
  asks which one to read. With the sheet open on a narrow screen, the map frames the proposal in what is left of it.
- A decoy column is called one on the card, for who makes the mission only. A change of language writes the whole card again.
- Without a key, the page says why nothing can be sent, and that a key of the API is paid as it is used, apart from a Claude subscription.
  The text to copy is announced as long and in English; after a request that was cut short, the amount is said to be a ceiling. Holding
  the button of the assistant says its name.
- **Before 1961 the reasons are those of the year**: « nothing in the catalogue » (1944 for instance), or « little » when points are left
  that it cannot spend, in the place of reasons of budget or of ranges. A success is promised, on the page and in the briefing, when there
  is something to destroy: a bridge, a building, aircraft or units, and not a bare runway. An airfield of a side that has nothing is left
  bare, and before 1961 nothing born later is put on one.

**Nevada and Normandy have their ground**: slopes, woods, villages, buildings, roads and railways, read on the DCS map tiles that the DCS
Olympus team shares. The generator works there, and the two maps leave the list of those without their ground. Their files are downloaded
once (4 and 5 MB), and each has its offline page.

- Their relief is read on the contour lines of the F10 map, often to twenty metres, sometimes to sixty and more: a slope or a line of
  sight may be wrong. The page says it once under the name of the map; a close support says that the two forces may not see each other at the start.
- Where the map of Normandy shows no bridge between two roads that stop at a river, there is none: a column goes round.
- Their roads are those of the F10 map, without tracks nor one-way roads; their names are those of OpenStreetMap. No runway is known at Echo
  Bay, Lincoln County and Mina, nor the second one of Tonopah, nor at 22 airfields of grass of Normandy. Nothing was seen in DCS yet.
- Eight airfields came to Normandy after the map tiles that were read, the Channel Islands among them: the generator sends nobody from
  there, and says so.
- No sea on Nevada, so no ship: the list of bases offers none that the draw would put, and an order that asks for one is refused at
  once.
- A plane on an airfield of which no runway is known says so, in the list of bases and in the checks.
- A mission dated before 1961 says once that the generator is made for that year and later (before, the enemy is scarce or from another
  time), and offers it, the day and the month kept. The form no longer
  moves an early mission to 1986 by itself. Placing by hand does not change.

**Transport, as DCS was seen to do it.** The sentence "Carry troops", the flights of the AI that take men and the crates to sling were tried in
DCS with helicopters of the AI: they work. Nobody has tried them with a player yet, and the page says so.

- **A helicopter without a cabin takes nobody.** DCS lets no man aboard an Apache, a Cobra, a Gazelle, a Kiowa, a Tiger, a Mi-28 or a Ka-50:
  "Pick some troops up" and "Drop some troops off" are refused for them, and the page says why. A mission that tells it to one of them
  keeps it: a check says so, and takes these orders away in one touch. The triggers go on taking men aboard any helicopter of players.
- **No more men than the cabin takes**: four in a SH-60B, three in a Ka-27, fourteen in a UH-1H. A group that is larger is split for it.
  What each helicopter takes, which ones have a hook, and the limit of two of these hooks are now those of DCS, where the page said that it
  did not know.
- **A crate that stands where it is to be delivered is refused**: DCS would count it as delivered from the start, with its points.
- **A group that a sentence takes aboard is no longer one whose end another sentence waits for**, whichever comes first: DCS counts it as
  destroyed as soon as it climbs aboard. A mission that says so already keeps it, and a check says it.
- **The hours of a flight of the AI that carries men count its approach and its time on the ground**, longer with more men: the timeline and the
  briefing said that it put them down three to six minutes too early.
- The shooters of portable missiles climb aboard too; those of their command posts do not.
- The mass of a crate goes between the bounds of the DCS editor for its type; fifteen types have only one. Thirteen crates have another mass
  than before when you put them.
- "Stays on the ground" is gone from "Pick some troops up": DCS does not heed it. In a file that says it, it stays.
- "A flight lands" near a ship that is under way says that it will not go off.

**On a ship, the place is no longer chosen: it is expected.** Tried in DCS, the aircraft of a sort, helicopters or planes, take the places
of a deck in an order of the ship, in the order of the mission file, group after group. That order is not that of the numbers: on a Nimitz
the fifth and sixth planes go to A20 and A19. That the number of a place written in a mission chooses nothing there was seen with
helicopters; it was not tried with planes. The place of an aircraft that is ready for takeoff on a deck, and of those of its sort after it,
is said not verified. The page shows a place as far as DCS was seen to fill the ship, and says past it that the place is not verified. So
the plan of the deck is only read: it shows the expected place of each aircraft of the flight and names the other flights with theirs. The
sheet, the map and the view in 3D put the aircraft on those places. The page says what was never tried (aircraft of several countries, a
late start, players on a network), and when a file holds other numbers, which it keeps as they are. Airfields and pads are as before. A
package for Mission Plan gives no place on a deck. Gone: the choice of a place on a ship and the warning on numbered places left.

**A base without room is named.** « Not enough free stands at the chosen airfield » gives its name: it showed a key of the program.

**A title of its time.** The title of a generated mission that names a moment of the day names that of the mission: no more « morning » at ten
in the evening.

## MG-V0.11.1 — 2027-01-01

- **"Generate…" works again on a `.miz` made elsewhere that has a flight of players.** The draw broke there and placed nothing.
  The flight is its author's: it keeps its base, its hour and its route. One that has no route is given one, from where it stands.
- A training of such a mission no longer breaks when its objective is a group that was in the file.
- When a draw breaks on the way, whatever the step, the page says so in a sentence, and the mission and the order are as they were. Before,
  an error that came once the mission was changed left it changed.

## MG-V0.11.0 — 2027-01-01

**Keep a whole base, and place it again elsewhere.**

- Take several groups in hand, or draw a circle on the map, and keep what is there as a **set**: ground groups, ships, buildings, pads with
  their trucks and their radio, zones, drawings, and the routes of what moves. The page says what does not go in: flights, triggers and their
  zones, what stands on a ship, and the tasks on a route. What a group is told where it starts is kept: a place to fire on, what it may fire
  at, a radar that warns its side, the beacons of a ship. So is the mass of a crate.
- A set shows on the map, or in 3D, **before it is placed**: each unit, the line around it, and what is wrong. Drag it, turn it by its handle
  or by a number, choose its side and its country. Each thing keeps its place beside the others; the other side stays the other side.
- What would fall in the water, in a wood, in a village, on a building, on a steep slope or on what is there already goes a little aside, 150 m
  at most (1 km for ships), with its whole site. What finds no room is marked, and you choose: the closest place where it all fits, or as it is.
- It is one step of undo. Names that are taken get a number. A route that does not go through there is left out, and that is said.
- **Six sets for each side are ready to place**, beside the templates: a defended helicopter base, a fire base, a supply depot, a field
  headquarters, a checkpoint on a road, a camp. They are made of our templates, so that the year, the country and the level change them too.
- Your sets are kept on the device with your templates, and go out and come in by the same file. Files of templates from before still open; a
  file that holds a set has a new format, which older pages do not read.
- Vehicles and ships keep their livery when a set is placed.

**Transport, by hand.**

- **Transport.** In the settings of a group of infantry, "Transport" has it taken somewhere: choose a flight of players, one of the AI or a
  new one, then touch the drop-off on the map. A flight of the AI gets its points and its orders; for players, a sentence of the triggers does
  it, with no script and no menu: one lands at the pick-up, waits twenty seconds, and the same men appear at the drop-off. Any aircraft of
  the flight takes the next group, an empty seat stops nothing, and the men of an aircraft that is lost are lost. Squads of eight, 100 kg a
  man: both can be changed, and the page says what fuel or weapons must come off. A second group given to the same flight goes with the
  first one, and success counts once; taken elsewhere, it has its own marks, and an aircraft never has both aboard. Men who are destroyed
  before they are taken do not climb aboard. The mark of the pick-up is beside the men. **Nobody has seen this play in DCS yet.**
- **The briefing tells the transport**: who waits and where, what the crews have to do and for how long, where the men get off, how many trips
  it takes and when it is a success; the same for a crate, and for what a flight of the AI carries. A flight of players without a route gets
  its two points in one touch. Where an aircraft cannot land, the closest place where it can is offered.
- A flight that is too heavy with its men leaves with less fuel, or without its weapons, in one touch, beside the check as in the sentence.
- **Crates to sling**, twenty-four of them, in the "Building" tool, with the mass that you want. "Deliver there…" writes the sentence "A load
  is delivered", and changes it when it is touched again; the page says which helicopters can lift it, and that the limits of DCS are not known.
- Only infantry can be told to wait for a helicopter: the DCS editor takes that away from a tank. For an aircraft in which nobody saw men
  climb aboard, "Pick some troops up" says so.
- In a new mission, the stocks let their goods out as crates, as the DCS editor sets them. A mission that you open keeps its own.

**Known defects put right.**

- The trucks of a FARP can be chosen, on a placed pad and in the order: the usual types of the year first, then the others with why.
- A weapon reach of more than 60 km is drawn as a line only; a shorter one is hatched lightly and leaves the map readable.
- On a short landscape screen, the templates show the filters, a long list and the chosen one side by side.
- « Go by the tanker » is beside the check that says the fuel is short, for each flight that lacks some, and at the head of the route.
- Airfields that DCS names by a code read as « Hospital 01 » or « Helipad 01 », with the name of DCS beside.
- One length for the way of a flight, one family of units on the card of a tanker, and « Undo » says which setting of a circuit it takes back.
- The 3D view of a flotilla opens close on its ships and can be recentred.
- On a phone: the steppers of a circuit are no longer cut, the name of the map has more room, and small buttons are 44 px high.
- The ship of a draw keeps its distance from every patch of land, however small: the two that were left out are land in DCS.

## MG-V0.10.0 — 2027-01-01

**Prepare a mission from an event of a Squadron Ready Room.** When the page is served by a Ready Room, the address of an event fills in the
name, the map and the length, and gives the players their flights, by aircraft type, four places to a flight and six flights at most, from
what those present have ticked. Nothing is drawn by itself, and a work in progress is never replaced without asking. « Save… » then gives the Mission Plan work and the flight packages back to
the mission, and the `.miz` to those in charge of it when the Ready Room takes it. Without a Ready Room nothing changes, and nothing is
asked of the network for it.

The roads are those of DCS World itself, on Syria, Germany and the Caucasus. The terrain files are new ones, downloaded once: 12.8 MB for
Syria (7.4 before), 13.5 for Germany, 4.5 for the Caucasus. An older page keeps its own.

- **One year for each aircraft**, that of the very model, in the lists, on the cards and in the checks, which now name every aircraft that
  is not of the year. In every list of an order, players and AI alike, the aircraft of the year come first, then the other ones by year, each
  with one reason.
- The date of the mission is at the top of the order, and changes the one of the settings. An order starts in 1944: the field refuses an
  earlier date, and when the mission already has one, the order says so and dates the mission of the usual day of its period.
- **A carrier that the draw puts stays near the objective**: 250 km at most. When none is found that near, it takes the nearest sea,
  and the true distance is said. When no session holds the way of a flight, the draw says so as the checks do, whoever flies it.
- The flight of a full base no longer goes to one next door to the objective.
- A rescue helicopter or an escort that is not of the year says so on its card, and dragging a column says that only its start moves.
- The year advises: the AI's aircraft list shows the other types with their reason, a role whose weapons come later can be chosen,
  and so can a later fighter escort or rescue helicopter. A ship's rescue helicopter is now of its own camp first.
- **On Syria every road is known**, and not only those around Homs: 396,000 km instead of 49,000, of which 280,000 of tracks. The generator
  starts from any base, and its columns drive anywhere. On Germany, one road in five that we had was none for DCS: they are gone, with 281
  bridges that stood on them.
- **The way of a column is the one that DCS will take.** Of ten ways that DCS found by itself, eight are the same as ours to 1 %; six of
  them were before. On the two others, in Germany, DCS leaves out a turn and drives 6 % further than we say.
- One-way roads are only driven one way. Columns start, meet the players and end on roads; they go by tracks when nothing else leads there.
- 730 viaducts of the game are bridges, with their true length: they can be the objective of a strike. None has been destroyed in DCS yet.
- Buildings are looked for around the towns where some are known: on Syria, those around Homs. When a building or a bridge is asked and no
  base is, one from where there is one is looked for among all the airfields, and no longer among twelve.
- On Syria, the woods, the villages and the buildings are still those of 150 × 180 km around Homs: further away the generator knows the
  roads, the slope and the water, and may put a group in a village that it does not see. Look at the places in DCS.
- Looking for the way of a column stops at the longest one that will do: a strike in the north of Germany took two seconds and a half.

What the new roads brought to light in the generator, on every map:

- **Planes keep clear of the helicopters at the hour when they do come.** An attack of the AI that somebody makes start later met the
  helicopters on their way home, once in ten: its way was drawn for the usual hour.
- A flight whose route is yours sets the hour of the others: a patrol that is a minute short no longer puts all of them back, and more than
  a minute between them is said. It was three.
- From a base that is very far (780 km for a helicopter), or from a runway, the hours of a flight follow each change: they stopped at the
  first one, and were up to a quarter of a minute wrong.
- A column that you kept is met as soon as the way that was drawn allows: the players could wait for ten minutes on the ground, and have
  12 minutes left to stop it instead of 21.
- In the files, the take-off of a flight whose route is told elsewhere was a minute too late from a large airfield.
- On a phone, the letter of a flight no longer covers the number of flights of its base.
- An arrow that is being turned stays in hand when the ground of the map arrives at that moment: it stopped where it was.

## MG-V0.9.0 — 2026-12-31

Leave from a ship, choose your stand on the plan, and put any aircraft of DCS on the map.

Placing by hand, the stand plan and the escort:

- The number and the formation of the unit tool are kept for vehicles and for ships apart: a ship goes by one. An aircraft found by the
  search goes to the side that usually has it.
- The stand plan opens with free stands in sight; when none is left, it says so instead of asking for a touch.
- A ship with a single platform refuses more helicopters than it holds; a helicopter that nobody saw DCS put on a ship is said when placed.
- The escort of a radar aircraft or of a tanker is chosen first among the fighters that a draw puts on air patrol, of its country and then
  of its allies.
- A draw where nobody refuels says it as a note; the years of radar aircraft and tankers are known to the check of the material.
- "Nothing found" is not shown above suggestions; "who can refuel here" keeps its title when there is nobody.

The Persian Gulf, the fourth map with its ground:

- 6 MB to download once: 51,700 km of roads, 1,200 km of railways, 344 bridges, 73,900 buildings, the towns, the water,
  the slopes, the altitude, and the 1,289 stands of its 29 airfields. The generator draws there in its four genres, for both sides. There
  is no front line and no wood.
- Its roads are known within 120 km of an airfield, on both shores, around Shiraz and on the islands. Around Bandar-e-Jask, south of Liwa,
  north of Kerman and between Shiraz and Lar the page has the ground, the water and the slopes, says that no road is known, and draws no
  objective.
- Two of its airfields, Bandar-e-Jask and Tunb Kochak, have their stands but no runway that we could measure: the generator sends no plane
  there.
- The places of the Persian Gulf are named after OpenStreetMap (ODbL), where DCS has houses: nobody can read the names that its own map
  draws.
- Around an island, a helicopter comes over the water when there is no ground to come over: it went straight in and home by the same way.
- On every map, the road or the water between the two forces of a close support is looked for between their vehicles too, and not only
  between the two places that were drawn.
- Nothing drawn on this map has been opened in DCS yet.

Leaving from a ship:

- The base of a flight, in the order, has three buttons: airfields, ships, pads. The ships of the mission come first, with the places
  left for this aircraft; then **a ship that the draw puts**: the carrier or the amphibious ship of the year and of the side, alone or
  with its escort, with or without a rescue helicopter. The draw puts it at sea, behind the front line, out of reach of the defences,
  20 to 80 km from the objective for helicopters and 80 to 250 km for planes, and it sails to and fro along the coast for the whole
  session. The briefing tells it, it goes away at the next draw unless it is locked, and a training keeps it. When there is no such sea,
  the mission is drawn from an airfield and says why.
- **The year forbids no ship.** Below those of the year and of the side, "Of another time or of another country" has every deck where the
  aircraft was seen to stand, with its years. The draw puts the one that is chosen, for the side of the players, and says that it is of
  another time. By itself, it still takes those of the year.
- **15 km from every coast, on the whole way**, islands included, and for the escorts too: the page reads the map square by square. Where
  there is less room, the ship goes a shorter way. The distance to the nearest land that the sheet says is measured the same way.
- **The rescue helicopter keeps 150 m from every hull**, at every second and through every turn, of a ship that the draw puts or of one
  put by hand. It used to cross the deck each time that the ship turned back. The sheet of the ship says between which distances it
  flies, and says it when the turns or the ships are too tight. A ship of a draw turns back in two corners. A ship told to go round has
  its helicopter go round with it.
- A pad of the mission can be the base of a flight of helicopters.
- **The plan of the deck**: a flight that starts from a ship has the button « Plan » too, for the ten decks that DCS Airfield Charts has
  drawn. The bow is up; a touch gives a numbered place to an aircraft; a place without a number is where DCS puts the next ones.
- With the tool of the flights and an aircraft that goes on ships, those that take it stand out on the map, with the places left.
- **What DCS did with decks** (31 December 2026) is in the tables. A Mi-24P was never put on an Essex, on a Type 071, nor on any of the
  nineteen pads of frigates and other ships: it is refused there, by hand and in a draw, and the checks say it of a mission that was
  opened. A helicopter that nobody tried on a ship can be put there, with a line in the checks; the draw does not do it by itself.
- The F-14A-135-GR early, the F-14A-95-GR and the F-14B(U) go on the carriers with a catapult, as the two other F-14 do.
- The way back to a ship keeps away from the way out, up to where the landing is written.
- The places of a deck are counted as DCS was seen to use them, helicopters and planes apart: six Mi-24P at least on a Tarawa, where the
  page counted four aircraft of any sort. Their numbers are not the same places either: both sorts now have their own. A number that
  a deck does not have for a type is said by the checks.

Radar aircraft and tankers in the generator:

- "Other AI flights" has two boxes, "Radar aircraft" and "Tanker". The draw puts them on the side of the players, more than 80 km from the
  known enemy and out of reach of its defences, in a circuit along the front, in place as the mission starts. Each box says which type of
  the year and of the country comes; when the year has none, the nearest one does, and it is said. The tanker has a boom or a basket for the flights of the mission; there are two when
  both are needed. They go away with the next draw unless somebody holds them, and the enemy's briefing knows nothing of them.
- When a flight goes beyond its fuel, a button adds a tanker to the same draw: nothing else moves.
- The route of a plane that a tanker of its side can serve has a box, "Go by the tanker". Once ticked, the route goes along its circuit
  (points `AAR` and `AAR-2`) with the refuelling task, and the hours follow. The next draw leaves such a flight its tanker.
- The tool of the flights puts a tanker or a radar aircraft of the AI in a circuit, as the templates do: they used to leave at 1,000 m
  without one, and two tankers had the same TACAN channel.

Choosing a stand on the plan of the airfield:

- A flight that starts on a parking has a button « Plan » for its airfield and for each aircraft. The plan, from DCS Airfield Charts,
  shows the stands of the aircraft, of its flight, the free ones that fit, and who has the others. A touch takes a stand, in one step of
  undo; a button parks the rest of the flight beside it. Without a plan or without network, the stands are shown alone.
- Two stands of an airfield that have the same name can now be told apart.

Choosing quickly, with a finger:

- Buttons of categories stand above the long lists: units, buildings, aircraft, bases, weapons, templates. Vehicles that had only their
  identifier take the name that DCS gives them.
- The preview in 3D of a flotilla shows all of it, on the sea, with the names of its ships.
- The tool of the flights puts a flight of players or of the AI. For the AI it offers every type: tankers, radar aircraft, bombers,
  transports, drones. A flight that its base has no room for starts in the air.
- The search of the units says which tool puts an aircraft, and the names that players use find the right type.

Smaller things:

- On a road that turns back on itself, two vehicles of a column could stand 6 m from each other: another road is taken.
- Aircraft that no player flies are shown under a readable name (KC-135 MPRS, not KC135MPRS); their type in DCS is still found by a search.
- In a window wider than tall, the plan of an airfield or of a deck takes all the height.
- The helicopter that a draw puts beside a ship is no longer listed as put by hand.
- In 3D, the helicopters of a deck that has a plan stand on its places.
- A helicopter may ask the draw for other ships, alone, such as HMS Invincible.
- Once a flight goes by the tanker, the fuel warning says so.
- A value typed on the card of a tanker is no longer changed by the card being written again.
- Words: a ship is called by its family; the other ships each say why they are one; names in place of DCS identifiers; a name for each
  sort of a battery in 3D; a long name of map is cut on a narrow window.

### Added
- **Helicopters leave from ships in the generator.** Any ship with a deck can be chosen as the base of a flight of helicopters, as long as
  it has a place for each; its places are shown. By itself, the draw takes one only when it is made for helicopters, within 60 km of the
  objective, and when nobody else uses it. The route is above the sea over water, and brings them back to where the ship will be (point
  `SHIP`), which the briefing says.
- The task "close support" of a flight has a distance, as "engage targets" has: how far from its way it goes for what it sees.

### Changed: what DCS World did with our missions on 31 December 2026

Corrected, not yet seen again in DCS:

- **Close support**: three quarters of the pairs of the two forces see each other, on the relief that the page knows. In the mission that was played, a crest that our heights showed kept them
  from it, and nobody fired for twelve minutes. Every close support draws another place; the search is longer, and goes 32 km from a place
  that is asked, instead of 20.
- **Columns** are reckoned at nine tenths of the speed that is written, a force across the fields at eight: they were 1 to 4 minutes late at
  the meeting, and the tanks 8.
- **Engines**: four helicopters have 13 minutes before the wheels leave the ground, the type that took the longest 16 for two, instead of 10
  for all.
- **Planes** have the time to climb: the legs of their climb are flown slower, and their hours follow.
- **A support that the AI flies stays with its target**: it hunts nothing further than 2 km from its way.
- A site of missiles that would look away from the way that is flown is placed again.
- Bombing a runway is written as the one script that was seen to drop its bombs: all of them, once. The task says it has not been seen yet.
- The rescue helicopter has two points at each corner of its ship, one for each heading, at 60 m above the sea; its card says how far it may
  be after a turn.
- A temperature out of the bounds of the season is said, with the value to set, on Syria; on the other maps the page says it does not know
  them.
- The two types of fighter that use Link 16 have it (numbers, wingmen, channels) without a trip through the DCS editor.
- The heading of an aircraft is written between -π and π, as the editor writes it.
- The briefing warns of power lines when players fly under 150 m.
- Tasks of the AI seen done in DCS are no longer marked as never seen; the warning of a crowded deck says what DCS did.

Radar aircraft and tankers. None of it has been seen in DCS yet:

- « Air support » in the window of the templates: one tap on the map puts a radar aircraft or a tanker, already going round along the front;
  a second one shows the other end of its circuit. The aircraft is one of the year and of the side; it may also leave from an airfield.
- A section « Circuit » on the card of such a flight, whoever made it: axis, length, height, indicated speed, callsign, frequency, TACAN of
  the tanker, data link, « Invulnerable », « Invisible to the AI », and an escort in one button. A file that is opened is not written again
  until you change something.
- The card of a tanker says which flights of its side can take fuel from it, boom or basket, and which could not stay behind it. Two checks
  warn of a flight that is told to refuel and has no tanker for it, or none that flies at a speed it holds. This comes from what is known
  of the aircraft, not from DCS, which does not say it; what we do not know is said.
- The briefing, the packages, the work file, the layers and the map have them, for their own side only.

## MG-V0.8.0 — 2026-12-31

- In the 3D view, a finger on a name, the scale or a mark counts as a finger on the view, so two fingers slide and zoom wherever they are;
  a short tap still chooses.
- The 3D view slides without a jump: the ground stays under the fingers from one end of the gesture to the other, comes by pieces ahead of
  it, and the table, its frame and its cardinal points go along, always around the middle of what one sees. Turning and coming closer are
  done around that middle too.
- The 3D view shows more of the ground: the panel says what is chosen, with its altitude and range, and the view no longer says it again;
  where there is no panel, one line does, that a touch unfolds. “From the unit” is in the editing bar, the scale is on one line, the
  sentences fold under an “i”, and on a touch screen the arrows wait for a button. New: “Centre again”.
- **Iraq and the Marianas of 1944** open, without their ground, like the nine others: 31 airfields and 1,909 parking stands, and the open
  sea. Their projections, airfields and stands come from **dcs-retribution/pydcs** (LGPL-3.0).
- The briefing tells hostile armed ships and missile batteries that are under way, each on its own line with its place, course and speed;
  what waits (“hold” for ever, halted by a trigger, leaving later) is never given a course; a carrier is told as an aircraft carrier,
  without its hull name, short of the “exact” level. At “known”, the line of an empty list says “No fixed air defence”.
- The briefing names the Marianas of 1944 as such.
- The 3D view opened from an overview goes to the objective, else to the largest group, and says so when there is nothing to see.
- A flotilla put on the closest free place leaves with its route.
- Armed ships count in the check “Threat against budget”, apart from what is ashore; a draw spends nothing for them.
- The time of the way is that to the firing point for a flight that strikes from afar. Plan views show every ship; a few words fixed.
- The page and the README say what DCS showed on 31 December: what was seen, and what is known not to work there yet.

## MG-V0.7.0 — 2026-12-31

- Touch-ups at sea: a start from a ship has its own words, a flight can be put by touching the ship, the family of a template
  sets the side, copies of ships, wind units and the 3D deck are put right, and armed ships count as threats.
- **Open in the Briefing Generator**: a button of the "Briefing" tab, and a card of "Save…", open DCS Mission Plan in another tab and hand it the mission. The Briefing Generator opens filled in. If there was work there already, Mission Plan asks what to do with it. When it does not answer, does not take the mission, or when the browser refuses its window, the page says so and gives the file. A page opened from the disk gives the file by hand: Mission Plan listens to no such page.
- **The briefing for Mission Plan holds much more**: the map of the briefing and one of the region for the cover, the title and the situation of the cover, the code, the runways and the tower of each airfield, the frequencies of the AI flights and of the towers, the channels of each aircraft that mean something, what each flight goes for beside the objective among the targets and in its card, and the callsigns with their board numbers. The work file that is saved holds it too. It says no more of the enemy than the briefing does.
- **Nine more maps, without their ground**: Persian Gulf, Normandy, The Channel, Nevada, Marianas, Kola, Sinai, Afghanistan and South Atlantic are in the list of the bar, under "Without the ground". You start a mission there, place, equip, fly, write the triggers, the weather and the briefing, and export. Their 299 airfields and 12,393 parking stands come from **pydcs**, and are in the page: nothing is downloaded (the page grows by 0.3 MB).
- **What nobody knows there is said once**, when you choose the map, and in the checks: no slope, no woods, no villages, no roads. The generator, the training mission, the choice of a target on the scenery and the 3D view say it too, and the ground profile is greyed. The open sea, more than 2 km from the coast, is refused to vehicles and buildings, and the land to ships.
- **A draw always answers**: an order whose session is too short, and whose forward pad finds no place, stopped the generator without a word. It now says both.
- **A patrol without open ground around**, deep in a forest, takes another road; where there is none, it halts beside the road, or is not placed, and the reasons say so. You can move any patrol of a draw by hand.
- The columns of a draw no longer drive over a group that stands on their road, be it yours or one of the same draw.
- The copy of a carrier has its Link 4 on a frequency of its own, as its TACAN and ICLS already had their channels; so has a second carrier.
- In 3D, two flights on one ship no longer stand in each other, and the aircraft stay on the deck when the relief is ×2.
- Iraq and the Marianas of 1944 are in the list too, and cannot be taken: the projection of their coordinates is not known.
- A mission of a map without its ground stays on that map when you close it, as on the others.
- **The Caucasus**, the third map with its terrain (5 MB): 19,000 km of roads, 4,300 km of railways, 1,307 bridges, 113,000 buildings, the woods, the villages, the water, the slopes and the 900 stands of its 21 airfields. The generator draws there in its four genres, for both sides. There is no front line.
- **Flights that work together find an airfield each**: the objective is drawn where every flight has one at hand, and no flight leaves from more than 200 km away when another airfield will do. Where airfields are few, as in the Caucasus, a session of an hour was too short for one team in four; it no longer is.
- When the others of a team make them wait, the flights over the objective take a shorter way, and are home within the session.
- An attack that leaves from far away no longer comes over the helicopters: it takes the time to come from another side, even if it is home later, and the page says so.
- A column that you keep from one draw to the next is met where it was, from the same base. It could be met too late, from an airfield much further away.
- Three flights of the AI over the same objective each have their own way, one kilometre apart: two of them could share one.
- An early warning radar stands behind the objective wherever the players come from in the end, as long as the ground there holds it.
- **The open sea is water everywhere**, on the maps with their terrain too: far from the coast, where the map tiles stop, a ship was refused as if on land, over more than half of the open sea of Germany.
- **A short-range missile site stands on the way in** that the players really fly: when they turned away from it, it could be left on their flank, where it guarded nothing.
- **Nobody is placed on a railway** any more: every unit of a draw is at least 15 m from the tracks.
- **At the edges of a map where DCS only has bare ground** (the Crimea, Turkey and the steppe around the Caucasus), no objective is drawn; if you ask for one there, the page says why, and the 3D view says that no road or house is known.
- A training around the same place takes another bridge or another runway when there is one within 10 km, and finds a place more often between the sea and the mountains.
- The terrain of the Caucasus is read on the map tiles of **DCS Olympus**: its team is thanked in the README and in "About".
- **Ships**: the unit tool puts the 57 ships of DCS, by side and by country, on the water only: the hull of a carrier counts, a route does not cross land, and two ships stay clear of each other. A group of ships has a heading, a route, a speed, a layout, and takes more ships.
- **A ship moves with what is on it**, one of an opened mission too: the flights on its deck, those that come back to it, and the objects of its deck, which turn with it.
- **Flotillas**, among the templates: a US carrier group (the carrier of the year, Forrestal before 1990), an amphibious group, fast attack craft, merchant convoys, the Kuznetsov group, a Soviet surface group and a coastal patrol. They sail straight ahead as soon as they are placed.
- **Leave from a carrier, and land on it**: the start of a flight, "Base…" and the flight tool offer the ships that take this aircraft; cold, hot, from the catapult or the deck. The places of the deck are counted, and it is said when there are fewer than aircraft.
- **TACAN, ICLS, Link 4, ACLS and the frequency** of a carrier are set when it is placed, on channels that no other ship has, and changed on its sheet.
- **Rescue helicopter**: a box on the sheet of a ship and beside the template puts a helicopter of the AI 200 m off its starboard quarter, 60 m high, on a route made from that of the ship. Change the route of the ship and it follows.
- In 3D, the aircraft and the objects of a deck stand on it; on a ship with a bridge amidships they are shown on its pad.
- In the unit tool, the ships that were not in service in the year of the mission come last, under a title that says why.
- A ship is duplicated from its sheet, its copy on free TACAN and ICLS channels. It changes sides like another group, with its rescue helicopter.
- An object of a deck that is put back after its ship moved is put back on the deck.
- The rescue helicopter is called "Secours en mer" in French, "Plane guard" in English.
- When no flight goes to the objective, the panel no longer says what the mission is won with; a flight that is not placed is said the same way at the head and under the draw.
- **Wind on the deck**: the sheet of a ship says the wind down its deck and across it, and turns the ship into the wind.
- **The briefing** tells each side its own carriers: position, heading, speed, frequency, beacons, rescue helicopter.
- **The generator** takes a carrier that you placed as a base for the planes that go on its deck, and tries it first when nothing else was asked. It places none.
- **A flight keeps its deck only while the ship takes its aircraft**: another type for the flight, or for the ship, is refused with the reason, and a button leads to the base of that flight. The checks say it of a mission that you open.
- **Copy a carrier with its flights**: the copies leave from the new ship, catapult or parking, on the same places, and those that land on it land on the new one.
- A draw whose players find no room at their base no longer stops the generator when a support is ticked: the mission comes without them, and the page says so.
- A ship that you delete with flights on it leaves them in the air, tied to nothing, and the page says so; a locked one has to be unlocked first.
- A rescue helicopter that you put on the deck stays on it when the ship moves, then flies to its station.
- **Without intelligence, the troops that you support no longer give the objective away**: they are told to the kilometre, and their distance is counted from the centre of the circle, which is drawn from them. The other friendly troops are told to the kilometre too.
- The briefing and the sheet of a ship say where the rescue helicopter really flies: 1,500 m off the beam when the ship has stopped.
- A hunt for radars whose target is the gun radar that guards the armour goes for that gun; it was sent after the tanks beside it.
- When the base that you chose has no room for a flight, the draw says at once from which one it leaves.

## MG-V0.6.0 — 2026-12-31

- **Flights of players, all of the same rank**: the order has one card for each flight that players will fly, "Flight 1", "Flight 2"…, with its aircraft, its number, its role and its base. None is the main one any more, and there may be none at all.
- **The support of a flight, by the AI**, is ticked on its own card: air cover, a hunt for radars, an escort, each with a sentence that says what it does. Only what makes sense for the role is proposed, and what did not exist that year says from when it does. A line says in what the AI comes, and that can be changed. This takes the place of "Compose for me".
- **"Other AI flights"**: those that serve nobody in particular, such as one attack more.
- **A support is there for its flight**: the cover turns over what that one attacks, at its hour; the hunters go for the radars that threaten its way; the escort goes with it. Two flights that go to the same place each have their own, on other racetracks or at other heights. When a flight finds no place, its support goes with it, and the page says so.
- **It follows its flight wherever that one goes**: when you lock a flight, or change its route, the next draw places its cover, its hunters and its escort by its own target and its own hour, and no longer around the new objective. A support that you hold yourself, and whose flight goes elsewhere, says that it no longer covers it; one that arrives after its flight says so too.
- **Told under the flight that it serves**: "Air cover for FLT-01", on the timeline, in the list, in the reasons, in "Who does what" and in the packages for Mission Plan (`serves`). The names and the letters follow the order of the cards: "Flight 1" is `FLT-01` and A.
- **The racetrack of a cover or of a hunter no longer shows the objective**: with the enemy told as "None", the straight line across it led there. It now leans at random, and its middle slides. The same seed gives another racetrack than before.
- The hours of a support that is there long before or after H are told by the clock, no longer as "H−-43".
- **The card of a flight that stays** as you changed it cannot be changed any more, says so, and "Draw it again" gives the flight back to the draw.
- Without a role of its own, a flight does what the kind of mission asks, even when another one does it too.
- A flight that is late opens the timeline, which starts folded when there are more than three flights.
- A mission of the 0.4.0 or the 0.5.0 opens as before: its main flight is the first of the players, and those of the AI that can help it are its support.
- **Loadout…**: a window shows the aircraft from the front, with what hangs under each pylon and its name. Touch a pylon, on the drawing, on its button or in the list, and choose among what DCS takes there, by family, with a search and the masses. The opposite pylon follows if you want. A weapon that does not go with another one says which, and choosing it takes the other off; the pylon that was emptied says why. The mass at take-off, the fuel, the flares, the chaff and the rounds are under the aircraft. **Start from** a ready loadout, from another aircraft of the flight, or from nothing; undo and redo are in the window.
- **A weapon that our tables do not know is kept**: changing another pylon no longer takes it away, and the window says so. Only a choice on its own pylon replaces it.
- The drawings are by **Goldwolf** (DCS Reference Guide), used with his permission: 33 of them, for 45 types of DCS, and for close variants such as the other Mirage F1. An aircraft without a drawing has the same window with its pylons in a row.
- The sheet of a flight shows its aircraft in small, with its loadout and its mass, in the place of the list of its pylons.
- **The view in 3D is a place to work.** Drag a unit, a group or a site with the finger or the mouse, turn it by its handle, undo and redo in the window: the gestures, the refusals and the steps of undo are those of the map.
- **Dragged to the end of the ground that is shown** in 3D, a unit stops there and it is said; put it down, and the view follows.
- **Place in 3D**: the editing bar is in the window. Take a unit, a template or a building and touch the ground; “Delete” takes away what is in hand.
- **The view in 3D moves**: two fingers, the right button, Shift and drag, the arrows on the screen or on the keyboard slide the ground, and the ground goes on beyond the first three kilometres.
- **A place that is refused at the end of a drag** offers the closest one that takes the same thing, on the map as in 3D.
- In the view in 3D, the arrows of the keyboard slide the ground, and turn the view with the Shift key: it was the other way round.
- The view in 3D asks less of a slow device: about twice as many pictures a second while something moves.
- The view from a helicopter, with its distance, is gone from the view in 3D; the view from the unit stays.
- A flight that was asked for and found no stand is said at the top of the panel, with a button that changes its base.
- In the loadout window, a weapon that takes others away says which, before and after, and “Undo” puts them back.
- The README has the shape of those of the family, with screenshots.

## MG-V0.5.0 — 2026-12-30

- After the trial run: one length for a bridge, plainer words for trainings, why the theatre list has one map, “Undo” in the phone
  menu, a “First mission” link on the home page, a long timeline folded at first, and smaller wording and layout fixes.

- **The French page says « vous »**, as the other pages of the family do: the texts, the briefing, the triggers, and those of the map.
- **A wind always says its sense**: "from 070°, toward 250°" where one types it, with an arrow that points to where it blows, and "from 070°" in the summary and in the briefing. The setting for DCS is said the way DCS takes it, "toward 250°".
- **A refused text stays in its field**, marked, with the reason under it and the caret in it, the speeds and the heights of a route included. The mark goes away with the next letter.
- **The aircraft of a flight change together**: no need to bring it down to one first. The page says what goes away with the old aircraft (its loadout, its livery, its channels), and one step undoes it all.
- **Undoing says what it undid**, in the place of the message of what is gone.
- **"Save…" takes the place of "Finish…"**: the mission is its full button, the files for Mission Plan and Mission Map come under their own title, and the page then says where the `.miz` goes.
- **A briefing that comes from the file in the other language is said**, with a button that writes it again in the language of the page; the lines of its author stay as he wrote them.
- **"First mission"**, in "About": five steps, each with a small drawing.
- The frequency of a flight in FM leaves without its modulation in the files for Mission Plan: the page says so before you save.
- From 1024 px on, the editing bar is one line: what has no room goes under "…".
- One way has one length, in the list, on the card and in the reasons: that of the route that the mission has. The briefing has that of the route that the players are told.
- **The files of the players no longer give the objective away by their hours**: a flight whose point is told elsewhere than it is has its hours, its speeds and its length by the route that is told, in the briefing, the packages, the work file and "Who does what". Its hour over the objective stays, to the minute; the others may be a minute or two from those of the mission, and the page says so.
- "Generate" no longer stays silent when the flight that an escort goes with finds no room: the escort keeps the sky, and the page says which flight is left out. A draw that breaks says so too.
- A flight alone has the hour of the point over its target, and not that of another one put just before it.
- A radio that is set wrong both ways is said one way at a time, each with its button; a channel that goes to another band takes the modulation of that band.
- The jets that one learns on (L-39, C-101, MB-339, Hawk) need 1,000 m of runway, not 600.
- "Generate" is there only once on the home page, which says how far DCS has gone with these missions; the sources of the terrain are in the language of the page; the mark of the red side keeps its shape beside a number.
- **The Archives themes have their fonts**, Courier Prime and Big Shoulders Stencil Display: they no longer change from one device to the next.
- **What is chosen is seen in every theme**: a tint of the accent and a bar of three pixels on the tabs, the kinds of mission, the choices, the lines of the list and the editing bar. The edges of buttons and fields are readable everywhere, the scroll bars follow the theme, and each theme has one rounding.
- **Each kind of mission has its own picture**: a bridge, a tank, a truck, a radar, and a cap for the training. No icon has two meanings any more.
- **The list of the groups starts higher**: how hard the draw is has moved into "Draw", folded, and all the groups of a side are chosen from the head of the list. The titles stand out.
- **The threats of the briefing are in columns**: system, range, position. A touch still corrects the sentence, which is what the `.miz` keeps.
- An empty map offers three things to place: a unit, a template, a flight. An open padlock only shows under the mouse or for the chosen group.
- On a phone, "Undo" and "Redo" are on the map while you edit or draw.
- **One letter for each flight**, that no other has: before its name on the map ("A · FLT-01"), at the start of its route, in the lists, on its sheet, on the timeline and on the map of the briefing. Each route has its own pattern of dashes, in the colour of its side; the chosen flight is a full line. The files for Mission Plan hold the flights in the same order.
- **One package for all the flights** of the players; one file for each flight is still there, under "Other files".
- **The hour over the target is in the package** (`route.times`), with those that you locked in the mission; the version of the page is in the work file.
- **AM or FM is offered only where DCS offers it**: A-10C II, F/A-18C, MiG-29 Fulcrum and JF-17. Elsewhere the radio or the band fixes it, and the page writes it. A mission that holds another modulation is not corrected: the checks say so.
- **What Mission Plan cannot take is said before you save**: a channel in FM, or one that has a name. The `.miz` keeps both.
- "Save…" says that the DCS editor wipes our notes when it saves a mission: the locks, the draw, the corrections of the briefing.
- In the work file, the first point of a flight is a plain waypoint, as Mission Plan wants it.
- The names of the files follow the language of the page, and "About" credits the VEAF, who measured the wind of DCS.
- **Cold War Germany**: the whole map, with every road, railway, bridge, wood, village and building that the F10 map draws, 247 airfields and their stands. Choose it in the list of the bar, before you start; a mission that is open keeps its own map. Its terrain (13 MB) is downloaded once. Nothing drawn there has been flown yet.
- **The page answers while it reads a terrain**: it no longer stands still for a second or more, above all on a phone, and says that it reads.
- **One offline page a map**: `dcs_mission_generator_offline_syria.html` (18 MB) and `dcs_mission_generator_offline_germanycw.html` (26 MB), in the place of `dcs_mission_generator_offline.html`.
- **A training mission**: a kind of mission among the others once the generator has drawn one ("Training" in the order), and a file of "Save…". The main flight and the supporting ones, with their loadouts, their stands, their parts, their hours among them and their frequencies, on the same day and under the same weather, against another enemy: around the same objective or 5 to 40 km away, as hard or one step easier. The mission that is open does not change, and nothing of it is in the training: the page says first what stays and what is left out.
- Flights that work together have the same frequencies from one draw to the next: they go by the number of flights and the place of each. A frequency that you chose stays in the training, and the page names its flight; one that the draw of an older version may have given is changed there, since it would lead back to the real mission.
- **The objective of a flight is one point, whoever tells it**: with other waypoints beside it, and the one that has the hour moved away, the timings and Mission Plan gave the name and the hour of the closest one. All of them now follow the timeline.
- With nothing told of the enemy, a flight that you kept and **renamed** no longer shows the hidden battery that it went for.
- After another draw, the message names what stays: "FLT-02 keeps the route that you changed".
- The briefing no longer finds its way by a cathedral or a television tower, and knows the towns whose name ends with a bracket.
- **A front line in Germany**: the inner border of 1985. The objective and everything of the enemy are on his side of it, 2 to 80 km away when the session allows, a close support is fought on it, our troops and our bases are on ours, and every airfield goes to the side of its ground. A place that you ask for, or an airfield that you gave to a side, comes first, and the page says so. Nothing changes over Syria.

## MG-V0.4.0 — 2026-12-30

- **The hours follow the route.** Move, add or remove a waypoint, change a speed, a base or a start: a flight of a team keeps its hour over the objective and leaves sooner or later, a flight alone keeps its departure. One that cannot be there in time shows its true hour in amber in the timeline, with how late it is and a button to set the others by it. The timeline, « Who does what », the briefing and Mission Plan say the same hour.
- **Another base from the map.** Drag a flight from its parking onto another airfield, or tap « Base… » and then an airfield or a FARP: each one shows how many free stands it has for this aircraft. The start, the return or both; when a base cannot take the flight, the closest one that can is one tap away. The base stays yours at the next draw.
- **For every squadron, and for who makes the mission**: the order begins with the mission (kind, side, period, length), then the main flight, then the supporting flights. "Generate" works at once: the aircraft of the main flight is up to the draw, which takes one that suits the kind of mission, the side and the year, shows it on its card and keeps it at the next draws; choose another whenever you like, plane or helicopter, for players or the AI. "Compose for me" gives the AI the roles that the main flight does not have, in aircraft that change with the side, the year and the number of the draw. The device remembers the kind of mission, the side, the period and the length, and puts the last five aircraft used at the top of the lists, that of the "Flight" tool too. An aircraft that attacks nothing is said, with a button that adds an attack flight. Missions made before keep their flights.
- **An hour that you set yourself stays yours**, from draw to draw: the hours of the generator make way for it, and an hour that cannot be held is refused with the first one that can.

## MG-V0.3.0 — 2026-12-30

- On a phone or a tablet held upright, leaving the drawing for another tab shows that tab; back to the map, you are drawing again. The flights that the AI flies are listed with the flights.
- **What you type is kept**: when you go from one field to the next, by a finger, the mouse or the Tab key, the next one stays in hand (on a phone, the field that you touch is brought to the middle of the screen); a button that you touch after a field needs one touch, and a text that was refused stays with its reason.
- **The border between Lebanon and Syria is no longer a road**: the map draws both almost alike, and nearly one convoy in ten was sent along it, over the mountains. A new terrain file of Syria, downloaded once. With the same seed, about one draw in fifteen is not the same as before.
- **The radio follows the flight**: when you change the frequency of a flight, the channel that DCS ties to it changes too, in the cockpit of each player, for the 44 types where DCS does so. A channel that you set yourself stays; a check says that the two differ, and one touch puts it right. A new flight has its frequency on that channel from the start.
- The time of flight stays the same after you touch a flight: it no longer takes in the wait on the ground, which is said apart, like the time on a racetrack.
- **A flight that you take away goes out of the order too**: the next draw no longer brings it back, a message says so, and undoing gives both back. The last flight of pilots stays in the order, and that is said.
- So does a flight taken away from a mission that an older version made, and changing the aircraft or the number of a flight no longer adds one at the next draw.
- **An hour typed on the keyboard is heard once it is whole**. One that is before the start of the mission is refused, instead of counting as that of the next day; when it is the next day, the field says so.
- **"Enemy fighters" is obeyed**: a flight that gets the air cover or the escort ticks the box, and the page says so. Unticked afterwards, no fighter comes, and it says that nobody will be met.
- **The planes that go with your helicopters are for the AI** when you ask for a set, or change a flight for a plane. The folded line says "players" or "AI".
- **Easier, harder**: two buttons at the top of the mission, which draw it again with the same number.
- **Taking away what a flight attacks**: the question no longer has the names of DCS. It offers the enemy that is the closest to the objective, a touch on the map, or no target, in one step of undo.
- **"Another draw" is away from "Finish…"**. Its message says the new objective, the new base, what stayed and the trigger sentences to look at again, with "Undo" in it.
- Clearer words: the number of the draw, its settings, the threat placed, what is counted, one file per flight, the points that are moved in the files of the players. "What the players see" also speaks of the F10 map in the game.
- When a flight behind a padlock leaves no timeline, a sentence says which one, with the button that opens the padlock. A flight whose base you changed goes back to that of the draw in one touch. A target that a task has lost is said with the tasks, no longer with the triggers.
- **Where flights work together, these sentences keep their hours**: enemy fighters that come later meet your cover, your escort or planes that you fly, or are not offered; an ambush waits for the helicopters, not for the planes that open their way.
- **"One of our helicopters"**: "When a player comes near", an ambush and a convoy can watch the helicopters of your side alone, those of the AI too, and no longer any aircraft. Nobody has seen it play in DCS yet, and the screen says so.
- The end of the mission waits until everybody has landed, for a flight alone too, be it flown by the AI, and for players whom you add after the draw: it no longer comes ten minutes after the start, with everybody still in the air. When a flight comes back more than 24 hours after the start, it is not offered: no sentence waits that long.
- **A trigger started from a group is about this group**: "A player comes near" goes around it, or around the place of its road where the players cross it, and no longer around the objective; "Reinforcements on time", for a convoy far from the objective, no longer waits until the players have passed.
- **Another draw no longer breaks a trigger**: one on the objective goes to the new one; the group that it makes appear goes with its draw and gives way to the one that has the same part, unless you moved it, set it, renamed it or locked it; the hour worked out for the end of the mission or for reinforcements is that of the new routes, unless you typed it. The others say what they lost, and one touch puts back all that is missing.
- Reinforcements come as the players are over the objective: until now the time to start the engines counted twice, and fighters, which come from far behind, arrived once everybody had left.
- **Your drawings on the F10 map**: lines, zones, circles and texts drawn here go in the `.miz`. Those of the file do not move. Written as the DCS editor does, not seen in the game yet.
- **Who sees your drawings**, layer by layer: blue, red, everybody or nobody. One choice for the F10 map, the map of the briefing, Mission Plan and the layers. A new layer is for the side that plays; when both do, the page asks. "Finish…" says how many go, to whom, and how many stay. A drawing that DCS cannot take is left out and named; it no longer holds the file back.
- **A briefing of your own**: add a line, take one away, in both languages, and put it back. The page says who reads a line, and which ones were written when the players knew more of the enemy. What you wrote does not move when the mission changes: the page says when it no longer agrees, and that it is not translated.
- **Notes for whoever runs the mission**: what it does by itself, the radio commands, what is not certain. To copy: they are in no file, since they tell what the players must not read.
- **A map in the briefing of DCS**, if you tick it: the objective, the threats and their range, the ways, the bases, as precise as what the players are told. It joins the pictures that the mission has; not seen in the game yet. With several flights, each has its name on its way, and the main one alone its points. What you drew too far away to be on it is named.
- When another draw takes the objective away from what you drew, it says which drawings stay behind and go in the `.miz`, and shows them.
- A work that an older version kept on the device is given with its briefing and its drawings up to date.
- A briefing that would run over 6,000 characters for a side tells twelve flights, all those whose lines you corrected first, and counts the others. The Mission Plan file still has the way of each.
- The timeline and "Who does what" are there for patrols alone too, and for a flight whose route you drew or locked, at the hours of that route. The draw says when it comes apart from the others, or goes somewhere else.
- Said as well: a flight that stays in the air longer than its fuel lets.
- **The searches know the other names of things**: "convoi" finds the columns, "DCA" the anti-aircraft guns, "Hind" the Mi-24, "Osa" the SA-8, "bidon" the fuel tanks, "Palmyre" Palmyra. A Russian name is found as a French or an English ear writes it (Chtourm, Shturm), without accents nor hyphens, and with one wrong letter in a long word. It holds for the templates, units, weapons, aircraft, tasks, bases, the groups of your file and the search of the map. When nothing answers, three examples say what can be searched.
- **What you change on a flight holds**: "engines running" and "on the runway" stay from draw to draw, on its new base too. A flight armed against radars that starts too late for the others says so. When the session is too short for the others to wait for a flight, the draw says that, and not that the flight itself has no time. A flight of the AI that waits to be called keeps its hours. A team whose flights you all changed still works together, each in its part, the AI with its orders. A flight that keeps your route is told at the hours when it is somewhere, and not when it lands. An airfield that you gave to the enemy far away no longer stops the draw: it says where the objective is.
- With nothing told of the enemy, the route of a flight that you kept no longer shows the hidden site that it went for. The hours of a patrol alone say how long they leave for the engines.
- **One hour for one flight**: when its route or its start is yours, "Timings" and Mission Plan say the same hour over the objective as "Who does what" and the timeline. They left out the time to start the engines. A patrol has its hours in Mission Plan too, and the briefing no longer says that hours leave the engines out when they do not.
- **The common frequency is told as long as every player has it.** Change that channel in one aircraft and the line goes; a check names the flight, and puts it back in one touch. The next draw keeps the frequency that a flight of yours has. With one flight of players there is none: the AI hears its own alone.
- **Every file has its day and its hour** behind the name of the mission: `Tonnerre_lointain_2026-12-28_0745.miz`, and the same for Mission Plan, the packages and the layers. A `.miz` that you opened keeps its name, with one day and one hour behind it.

## MG-V0.2.0 — 2026-12-28

- **Three more kinds of mission**: close support (our troops hold or advance against a stronger force, with smoke on request from the radio menu), interdiction (a column and its escort to stop before it reaches the front, with a decoy when it is hard) and air defence (a site to silence; the flights armed against radars go first, helicopters stay close to the ground). Each flight has its hour over the objective, the engines counted. The draw and the briefing say what the mission is won with, and when it happens. How long our troops hold is an estimate, and none of this was tried in DCS yet.
- **Several flights, each with its part**: a card says what each flight does (attack, close support, against radars, air cover, escort), and who flies it, players or the AI. "Compose for me" fills the cards in one touch: helicopters alone, helicopters with support, or a complete strike, with what each side flew in that year; you can change everything afterwards, and what you had made comes back in one touch. The East has no aircraft against radars in the Cold War set, and the card says so. A flight that is told to go round shows its oval on the map while it is chosen.
- **The flights work together**: helicopters are over the objective at H-hour; before them, planes silence the radars from afar, then strike the guns on their way, while others hold the sky, each from its own side and at its own height. The draw works out when each one starts its engines, takes off and leaves, chooses where it flies from, and the timeline and "Who does what" show it. The AI is told its part. The enemy answers: fighters for whoever keeps the sky, a radar for whoever hunts one. What cannot be is said: a weapon that did not exist yet, a session too short. None of it was tried in DCS yet.
- A site that your flights against radars silence first is no longer an alert for those who come behind them: it is said with their route. When its range is long, the hunters are there earlier.
- Flights that work together each have their frequency, and one in common: it is in "Who does what", and on the first two channels of the players' radio.
- **Put right in the flights that work together**: another draw is no longer refused when the AI flies a flight that you changed, or a transport; hunters go for a real radar, never for missiles that home on heat; the patrol stays on the enemy's side, or it is said where it is; the AI attacks a column and no longer the empty road; two flights of the AI never fly one inside the other; the session that is advised is long enough; an aircraft on "attack" has bombs, not only missiles against aircraft.
- A start time that you gave to a flight is kept, draw after draw: the others wait for it, or the draw says that the session is too short for that. So are a base and a route that you chose. A flight that players take over from the AI is there from the beginning. Whatever goes wrong with one flight, the mission is made, and the draw says what that flight goes without.
- Said when it is so: an AI flight that is home after the end, a type without weapons, weapons that did not exist yet, an escort that cannot keep the pace.
- With nothing told of the enemy, the point where a flight attacks a site is as vague as the objective.
- **A forward pad for helicopters**, with its trucks, when all your airfields are too far: the draw says so first, and one touch places it. A pad and a base of your choice exclude each other, and the order says which holds.
- **Another draw keeps what you gave to a flight**: with only its loadout, its paint or its name changed, it follows the new objective; a route that you drew, or a padlock, holds it where it is.
- In close support, our troops are on a line of their own, "Our troops": choosing or moving them no longer takes the enemy with them.
- The time that a flight waits on the ground is no longer hidden in the speed of its first leg (37 km/h): it leaves later, and flies at its pace.
- **What you placed yourself counts**: the column of an interdiction stays 5 km away from your troops, and nothing drives over what stands there; a column of yours is met where it will be, and when the flights cannot stop it in time, the draw and the briefing say that it is to be destroyed where it halts.
- **In air defence, what you tick comes first**: enemy fighters and patrols have their share of the threat before the rest is filled, and the draw says what found no room, and why.
- What a trigger brings in or wakes is a secret like patrols: the players read nothing of an ambush or of reinforcements, unless you choose "Exact". A fog that comes later, or that DCS makes by itself, is in the briefing.
- The flights of your side that the AI flies are in the briefing, one sentence each: what they attack, cover, escort or refuel, when, and on which frequency.
- **Triggers in sentences**: "When a player comes within 8 km of the objective, make the patrol appear". Twelve sentences, by what you want to happen: surprise, bring in, react, say something, end. Each is shown as it would read in your mission; one touch adds it, and any underlined word changes where it stands, from a list or with a finger on the map. No script: they open in the mission editor of DCS. What DCS does with a sentence is said under it, and so is what nobody has seen play yet.
- After a draw, two or three sentences that suit the mission are offered, each with a box to tick. A group can be made to appear from its own settings. The zone of the open sentence is on the map, and slides.
- **The radio menu keeps your secrets**: "Switch a threat off" names it only if the briefing gives it to the players; a text that they read from the start and that names what they do not know is said under the sentence and in the checks, with a word to put instead.
- **Around a column that rolls, the zone of a sentence rolls too**: "When a player comes within 8 km of the objective" now goes off where the flight meets the column, not where it started. Written as the DCS editor does; nobody has seen it play yet, and the screen says so.
- Also said under a sentence, with the gesture that puts it right: its group no longer waits for it (late activation unticked), or a group has changed sides and the message goes to the enemy.
- Taking away a group that a sentence names asks first, and can take the sentence with it. The triggers of your file are listed in plain words, kept to the byte, and their names lead to the map.
- **Scripts**: add your own `.lua` files, change their order and when they load, type a few lines. Each is checked as DCS would read it. The tool gives none.
- **Equip and command by hand**: each flight has its start, loadout, livery, radio and settings, folded, with a summary. A loadout that is ready comes first, for the role and the year; then station by station, where only what DCS takes is offered, with the mass at take-off that follows. What one aircraft has can be copied to its flight in one touch: what the file holds and the editor cannot write is left out, and named. The start changes base, stand, pad or engines, or goes to a place shown on the map.
- **Tasks in sentences**: "Escort …", "Attack …", "Circle at …": the target is shown on the map. The 31 tasks of the tool are there; 19 of them were written from the files of DCS and have not been seen in a real mission yet: the screen says which. The options of the AI are set from the start or from any point of the route. Changing a task of your file changes that alone: the rest of it stays as DCS wrote it. A task that the flight cannot do in its role brings the role that serves it, by its target: close support, against radars, fighter; the list says which, and the loadout of the new role is offered.
- What an airfield or a pad offers to players who come during the game: aircraft, running engines, and how many of each aircraft, how much of each fuel, or no limit.
- The callsign of a flight, the number of each aircraft, the hour at which it starts; a task that ends at an hour, an escort as far as a point of the others, and the order of the tasks of a point. A helicopter route that ends on a pad can come down there and fill up.
- The ground profile follows the relief when a flight keeps a height above the ground. "Another draw" keeps the same flight in hand, and says beside it what the draw says first.
- **See in 3D**: a command on the map opens three kilometres around the chosen group, or around the middle of the map: the relief of DCS, the map lying on it, the buildings, the units at their size and heading, flights at their altitude. It follows what you change, and what you choose in it is chosen everywhere: as on the map, the first touch takes the whole site or group, the next ones a group, then a unit. "From the unit" and "From a helicopter" show what one sees from there; the second says whether the unit is in sight, or what hides it, 30 m above the ground and from 500 m to 5 km. The size of the vehicles is the one that DCS gives; the height of the buildings and the trees are supposed, and most houses are not recorded: the view says so. On a phone, what you choose is shown above the card and the scale, not under them.
- **The templates, 38 now, seen before they are placed**: each one from above, to scale, with the true size of its vehicles, or in 3D. The list is searched by name, role or vehicle, and filtered by period: the year of the mission, the Cold War, or today.
- **Templates of your own**: start from one of ours, from a group of the map or from nothing; drag its units, turn them, add or take away, choose the DCS group of each. They are kept on the device, a file carries them to another one, and they are placed like ours. Ours never change. A building or any static of an opened mission can be one too, even of a type that the tool does not know: it is put again as that mission describes it. What could not be placed is refused at once, with the reason; in a file, a template that is spoilt is named and left out, and the others are there.
- **Several groups at once**: a tool, a frame drawn on the map, or Shift with a mouse; a whole side or a whole kind from the list. Move, turn, duplicate, remove, lock or change side, in one step of undo. The settings of a group can be copied to others, part by part. A padlock on a group, or on a kind, keeps it where it is.
- A patrol that comes back to its start takes its loop with it when it moves, and its points go back to the road.
- **A locked group stays where it is, whatever you do**, until you unlock it: its settings stay open. Of several groups, the one that cannot move stays, and the message says why.
- **A group that changes side** drops what no longer makes sense, and the page says so: nobody attacks a friend or escorts an enemy. The sentences of the triggers that speak of it change side too.
- When a target of the map moves, the bombs that were meant for it follow.
- **The whole weather**: the 34 cloud presets of DCS with the height that each allows, each drawn with its layers, its shade and its rain, and named in your language, wind at three heights, temperature, pressure, turbulence, fog, dust, or a dynamic weather with its highs and lows. The wind is the one that you want on the base: the tool works out what to set, since DCS blows harder higher up; this rule comes from the measures of VEAF and was not checked by us.
- **Ctrl+S** opens "Finish…", with the files to take.
- A mission of ours that was opened, changed, and found again after the page was loaded once more is given back with its changes in the briefing too: it was taken for an untouched file.
- A mission that you open never gets our briefing by itself, even when it has none: you tick the box if you want it. It is only ticked for you when a mission was drawn in a file without a briefing.
- A briefing that would run over 6,000 characters for a side tells twelve flights, those whose lines you corrected first, and counts the others. The Mission Plan file still has the way of each.
- The briefing names the FARP that a flight leaves, stands beside or comes back to, and never gives an airfield by its number: "an airfield" when nobody knows its name.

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
- 36 templates of ground groups, East and NATO, at three levels, with the vehicles of the year of the mission.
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
