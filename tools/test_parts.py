"""The browser tests, cut in three parts which the action Tests plays side by side.

    python tools/test_parts.py 1    the files of the first part, on one line

A file of tests under tests/browser that no part names, a name with no file, or a file named twice stops the
script, and the action with it. A new file goes to the shortest part; the log of the action gives the durations.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PARTS = ['''
    map/test_offer.py map/test_retouches.py map/test_hand_ground.py
    map/test_profile.py
    map/test_several.py
    map/test_categories.py map/test_flights.py map/test_tools.py panels/test_order_ship.py
    panels/test_assistant_touch.py
    map/test_way.py
    panels/test_bare_maps.py panels/test_decks.py panels/test_deck_plan.py
    panels/test_finds.py
    panels/test_life_decks.py
    panels/test_looks.py
    panels/test_mission_tabs.py
    panels/test_parking_stands.py
    panels/test_search.py
    panels/test_shared_frequency.py
    panels/test_stand_plan.py
    panels/test_year_advice.py
    panels/test_tasks.py
    panels/test_theatres.py
    panels/test_training.py panels/test_waiting_fight.py panels/test_fight_asked.py
    test_hand_over.py
    test_offline.py
    test_open_in_mission_plan.py
    test_prepare.py
    test_parts.py
    view3d/test_flotilla.py view3d/test_preview.py view3d/test_slide.py
''', '''
    map/test_formation.py
    map/test_gestures.py
    map/test_hand.py
    map/test_map.py
    map/test_templates.py
    map/test_units.py map/test_by_hand.py
    panels/test_after_the_draw.py
    panels/test_another_base.py
    panels/test_assistant.py
    panels/test_big.py
    panels/test_display.py
    panels/test_equipment.py
    panels/test_generate.py
    panels/test_group.py
    panels/test_load.py
    panels/test_says.py
    panels/test_scripts.py
    panels/test_terrain.py
    panels/test_typing.py
    view3d/test_view3d.py view3d/test_overview.py
''', '''
    map/test_drawings.py map/test_ensembles.py
    map/test_air_support.py map/test_folded.py
    map/test_in_the_way.py
    panels/test_about.py
    panels/test_life.py
    panels/test_briefing.py
    panels/test_drawing_and_list.py
    panels/test_dress.py
    panels/test_live_hours.py
    panels/test_open_and_keep.py
    panels/test_player_flights.py
    panels/test_posts.py
    panels/test_radio.py
    panels/test_several_panel.py
    panels/test_together.py
    panels/test_transport.py
    panels/test_transport_drawn.py
    panels/test_triggers.py
    panels/test_weather.py
    panels/test_whole_way.py
    test_page.py
    view3d/test_edit3d.py
''']


def main(part):
    named = [name for text in PARTS for name in text.split()]
    there = {path.relative_to(ROOT / 'tests/browser').as_posix()
             for pattern in ('test_*.py', '*_test.py') for path in (ROOT / 'tests/browser').rglob(pattern)}
    wrong = ['in no part: ' + name for name in sorted(there - set(named))]
    wrong += ['in a part, but no such file: ' + name for name in sorted(set(named) - there)]
    wrong += ['named twice: ' + name for name in sorted(set(named)) if named.count(name) > 1]
    if wrong:
        sys.exit('tools/test_parts.py\n' + '\n'.join(wrong))
    print(' '.join('tests/browser/' + name for name in PARTS[part - 1].split()))


if __name__ == '__main__':
    main(int(sys.argv[1]))
