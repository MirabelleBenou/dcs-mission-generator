# Changelog

All notable changes to **DCS Mission Generator**, newest first. Format loosely follows [Keep a Changelog](https://keepachangelog.com).

### Version numbers

Each release is a GitHub release tagged `MG-V<major>.<minor>.<patch>`:
- **major**: a redesign, or a file format that breaks;
- **minor**: a new screen or function, or a change visible everywhere;
- **patch**: fixes.

Between two releases, the page shows its build number at the foot of the panel — `MG-V0.1.0+3` is the third update since 0.1.0. A released file shows none.

## Unreleased

**The page**
- One HTML file, opened from the disk or from a server: the map of Syria, in the eight themes of DCS Mission Plan, in French and in English, on a computer, a tablet and a phone.
- The map is the Route Planner of DCS Mission Plan `MP-V2.5.0`: same backgrounds, display options, search, ruler and drawing tools; symbols are NATO or silhouettes, as you choose.
- Four tabs at the left of the map: Mission, Triggers, Settings, Briefing; below 1024 pixels, five tabs at the bottom, the map being one of them.
- The home page and its three starts. *An empty map* opens the editing mode: a bar of six tools under the map, undo and redo, and *Finish…* with what will come out. What does not work yet says which version brings it.
- The page says that nothing has been tried in DCS yet.

**The offline page**
- `dcs_mission_generator_offline.html`, with each release: the same page with the terrain of Syria inside. Nothing is downloaded, except the map backgrounds when there is a network.
