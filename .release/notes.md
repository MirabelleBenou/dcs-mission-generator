Describe the mission that you want, in French or in English, and see it on the map before you accept it. Nevada and Normandy have their ground. And DCS has played the transport.

- **The assistant.** « A night strike on a depot near Aleppo, four helicopters, light defence »: it asks the generator for the mission and shows it on the map, as a draft. Then « further from the town », « replace the T-72 by T-55 and make it rain ». The card says what you will fly and against what, all that would change, what was refused and why. **Nothing changes until you press « Apply »**, and one « Undo » takes it back. It never touches your scripts nor what you have locked.
- **With your own key of the Claude API**, kept in the page or on your device, never in a mission or a file, and sent to api.anthropic.com only. The API is paid by use, apart from a Claude subscription: take a key bound to a workspace, and choose in the page the most that a request may cost. **Or without a key**: the page prepares a text for the assistant that you already have, and reads its answer.
- **Nevada and Normandy have their ground**, read on the DCS map tiles that the [DCS Olympus](https://github.com/Pax1601/DCSOlympus) team shares: roads, railways, woods, villages, buildings, slopes. The generator works there as on the four other maps. It is made for 1961 and later: before, the enemy is scarce or from another time, and the page says so.
- **The transport follows what DCS was seen to do.** The sentence « Carry troops » was played by the AI in DCS, four cases out of four as written; no player has tried it yet. « Pick some troops up… » is refused to an aircraft without a cabin, so is a delivery where the crate stands already, and the hour of a drop-off counts the approach and the time on the ground.
- **On a ship, DCS chooses the spot** of a helicopter, whatever the mission says; we think that it does so for a plane too. The plan of the deck no longer offers to choose: it shows the spot that we expect for each aircraft, and says which ones nobody has checked.

**What we have not seen**: neither map has been tried in DCS. Their relief is read on contour lines: often right to twenty metres, sometimes sixty and more. Some railways of Nevada are missing. The assistant has been played with twenty requests by other models, on a bench, never with a real key: what it understands of yours, you will tell us.

Keep a copy of your mission before you replace it, and [tell us](https://github.com/MirabelleBenou/dcs-mission-generator/issues) what you see.

**[Use it online](https://mirabellebenou.github.io/dcs-mission-generator/)**, or download one of the six offline pages below: each has one map inside, and opens from the disk. Online, the page downloads the ground of a map once (Syria 13 MB, Germany 13 MB, the Caucasus 5 MB, the Persian Gulf 6 MB, Nevada 4 MB, Normandy 5 MB).

## Version numbers

Each release is a GitHub release tagged `MG-V<major>.<minor>.<patch>`:
- **major**: a redesign, or a file format that breaks;
- **minor**: a new screen or function, or a change visible everywhere;
- **patch**: fixes.

Between two releases, the page shows its build number at the foot of the panel — `MG-V0.1.0+3` is the third update since 0.1.0. A released file shows none.
