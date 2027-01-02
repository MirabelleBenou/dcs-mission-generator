"""The version of Mission Generator, read by build_mission_generator.py. The rule of the numbers is at the head of CHANGELOG.md."""
# the last release, MG-V<SUITE_VERSION>
SUITE_VERSION = '0.13.1'
# the rank of this build since that release: the page shows MG-V<SUITE_VERSION>+<DEV_BUILD>; 0 makes a release
DEV_BUILD = 1
# what DCS has done with a mission written by this tool: 'no', nothing yet; 'opened', loaded and played; 'flown', by players. Until the
# last one the page says how far it went
IN_DCS = 'opened'
