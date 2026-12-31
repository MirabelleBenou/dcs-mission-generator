"""The tool « Flight », for players or for the AI, and what the tool « Unit » says of an aircraft."""
import json
from pathlib import Path
import math
import zipfile

import pytest

from editor import FIELD, TEXTS

AIRFIELD = (42237, 5836)

AIRCRAFT = ['E-3A', 'KC-135', 'B-52H', 'IL-76MD', 'C-130', 'MQ-9 Reaper', 'CH-47D', 'UH-60A', 'Mi-26', 'Tu-22M3']
SHOWN = """() => [...document.querySelectorAll('.tbm-panel .tbm-opt:not(.tbm-off)')].map(line => line.textContent)"""


def open_list(desk, name='tool-type'):
    desk.page.locator(f'.mg-field:has([name="{name}"]) .tbm-trigger').click()
    return desk.page.locator('.tbm-panel')


def flight_tool(desk, who):
    desk.tool('flight', flown=None)
    desk.page.locator(f'[name="tool-who={who}"]').click()
    return open_list(desk)


def test_the_players_have_their_types_and_the_ai_all_of_them(desk):
    panel = flight_tool(desk, 'players')
    assert 'E-3A' not in desk.page.evaluate(SHOWN)
    assert panel.locator('[name="tool-type.category.tanker"]').count() == 0
    desk.page.keyboard.press('Escape')
    panel = flight_tool(desk, 'ai')
    assert len(desk.page.evaluate(SHOWN)) >= 170
    panel.locator('[name="tool-type.category.awacs"]').click()
    assert sorted(set(desk.page.evaluate(SHOWN)) - {TEXTS['tool.flight.choose']}) == ['A-50', 'E-2C', 'E-3A', 'KJ-2000']


def test_a_word_is_found_in_another_category_than_the_one_that_holds(desk):
    panel = flight_tool(desk, 'ai')
    panel.locator('[name="tool-type.category.helicopter"]').click()
    panel.locator('.tbm-q').fill('Sentry')
    assert set(desk.page.evaluate(SHOWN)) == {'E-3A'}


NAMES = [('E-3D', 'E-3A'), ('Sentry', 'E-3A'), ('AWACS', 'E-3A'), ('tanker', 'KC-135'), ('ravitailleur', 'KC-135')]


@pytest.mark.parametrize('word, found', NAMES)
def test_the_names_that_players_use(desk, word, found):
    panel = flight_tool(desk, 'ai')
    panel.locator('.tbm-q').fill(word)
    assert found in desk.page.evaluate(SHOWN)


def test_the_search_of_the_units_leads_to_the_tool_of_the_flights(desk):
    desk.tool('unit')
    panel = open_list(desk)
    panel.locator('.tbm-q').fill('Sentry')
    panel.locator('.mg-elsewhere button', has_text=TEXTS['tool.unit.aircraft'].replace('{type}', 'E-3A')).click()
    assert desk.page.evaluate('missionGenerator.session.tool.get()')['name'] == 'flight'
    options = desk.page.locator('.mg-tool-options')
    assert options.locator('[name="tool-who=ai"]').get_attribute('aria-checked') == 'true'
    assert 'E-3A' in options.inner_text()


def saved(desk):
    """The file of the mission as it is saved."""
    desk.page.locator('.mg-foot .mg-primary').click()
    with desk.page.expect_download() as got:
        desk.page.locator('.mg-window').get_by_role('button', name=TEXTS['output.miz.save']).click()
    return got.value.path()


def by_pydcs(path):
    """Its flights, read by pydcs; the test is left there on a machine that has not got it."""
    dcs = pytest.importorskip('dcs')
    mission = dcs.mission.Mission()
    mission.load_file(path)
    return [group for coalition in mission.coalition.values() for country in coalition.countries.values()
            for group in country.plane_group + country.helicopter_group]


def shown_as(type_):
    """What the list reads for a type that no player flies: its own name when that of DCS reads badly."""
    table = Path(__file__).parents[3] / 'data' / 'tables' / 'aircraft.json'
    return json.loads(table.read_text(encoding='utf-8'))['types'][type_].get('shown', type_)


def test_every_kind_of_aircraft_of_the_ai_is_put_saved_and_read_again(desk):
    for i, type_ in enumerate(AIRCRAFT):
        desk.page.evaluate("missionGenerator.session.tool.set('flight', { who: 'ai', type: null })")
        open_list(desk).locator('.tbm-q').fill(type_)
        desk.page.locator('.tbm-panel .tbm-opt:not(.tbm-off)').get_by_text(shown_as(type_), exact=True).first.click()
        # around the airfield, each away from the flights that are there already
        angle = math.tau * i / len(AIRCRAFT)
        place = (AIRFIELD[0] + 2800 * math.cos(angle), AIRFIELD[1] + 2800 * math.sin(angle))
        desk.tap(place)
        if desk.tool_in_hand() == 'flight':             # in the air: the first point of its route
            desk.tap((place[0] + 500, place[1] + 500))
    groups = desk.groups()
    assert len(groups) == len(AIRCRAFT)
    assert [group['units'][0]['type'] for group in sorted(groups, key=lambda g: g['id'])] == AIRCRAFT
    path = saved(desk)
    text = zipfile.ZipFile(path).read('mission').decode()
    assert all(f'["type"] = "{type_}"' in text for type_ in AIRCRAFT)
    read = by_pydcs(path)
    assert sorted(group.units[0].type for group in read) == sorted(AIRCRAFT)
    assert all(unit.skill.value == 'High' for group in read for unit in group.units)
