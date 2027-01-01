« Generate… » works again on a mission that was made elsewhere.

- **A mission opened from a file, with a flight of players in it**: « Generate… » placed nothing, and only said for a few seconds that the page had failed. This was so since 0.2.0. It draws now, and the flight of the author stays where it was: its base, its route, its hour. Without a route, it is given one from where it stands.
- **A training of such a mission** opens again when its objective is a group of the file.
- **If a draw breaks on the way**, the mission and the order are as they were.

If you have tried to complete one of your own missions and nothing came, this is why. [Tell us](https://github.com/MirabelleBenou/dcs-mission-generator/issues) if it happens again.

Not tried in DCS: a mission made elsewhere, completed here, then opened in the DCS editor. Keep a copy of your mission before you replace it.

**[Use it online](https://mirabellebenou.github.io/dcs-mission-generator/)**, or download one of the four offline pages below: each has one map inside, and opens from the disk. Online, the page downloads the ground of a map once (Syria 13 MB, Germany 13 MB, the Caucasus 5 MB, the Persian Gulf 6 MB).

## Version numbers

Each release is a GitHub release tagged `MG-V<major>.<minor>.<patch>`:
- **major**: a redesign, or a file format that breaks;
- **minor**: a new screen or function, or a change visible everywhere;
- **patch**: fixes.

Between two releases, the page shows its build number at the foot of the panel — `MG-V0.1.0+3` is the third update since 0.1.0. A released file shows none.
