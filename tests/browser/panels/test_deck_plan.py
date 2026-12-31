"""The place of an aircraft, chosen on the plan of the deck of its ship. Nothing is asked of the network for it."""
import pytest

from flights import ROUTE

SEA = {'x': 20000, 'y': -60000}


def aboard(mission, ship='LHA_Tarawa', type='Mi-24P', count=4):
    """A mission with a ship and a flight of players on its deck, the flight in hand."""
    mission.with_terrain()
    mission.start('blank')
    mission.edit()
    mission.deck = mission.run('add_ships', {'side': 'blue', 'country': 'CJTF Blue', 'pos': SEA, 'units': [{'type': ship}]})['unitIds'][0]
    mission.id = put(mission, type, count)
    mission.select('group', mission.id)
    mission.unfold()
    return mission


def put(mission, type='Mi-24P', count=4):
    return mission.run('add_flight', {'side': 'blue', 'country': 'CJTF Blue', 'type': type, 'count': count, 'player': True,
                                      'start': 'parkingCold', 'padId': mission.deck, 'route': ROUTE})['groupId']


def open_plan(mission):
    mission.field('start.plan').click()
    mission.page.wait_for_selector('.mg-standmap .mg-stand')
    return mission.page.locator('.mg-standplan')


def kinds(mission):
    """What each place shows, by its name."""
    return dict(mission.page.locator('.mg-standmap .mg-stand').evaluate_all(
        "all => all.map(one => [one.dataset.stand, one.dataset.kind])"))


def held(mission):
    return [unit['stand'] for unit in mission.group(mission.id)['units']]


def touch(mission, stand):
    mission.page.locator(f'.mg-standmap [data-stand="{stand}"] .mg-hit').click(force=True)


def said(mission):
    return mission.page.locator('.mg-standsaid').inner_text()


def test_a_touch_gives_a_numbered_place_and_one_without_a_number_says_who_goes_there(online):
    mission = aboard(online(), count=2)
    assert held(mission) == ['1', '2']
    plan = open_plan(mission)
    assert 'LHA_Tarawa' in plan.locator('.ui-title').inner_text() or 'LHA-1' in plan.locator('.ui-title').inner_text()
    seen = kinds(mission)
    assert [seen[f'helicopter H{i}'] for i in range(1, 9)] == ['own', 'flight', 'free', 'free'] + ['next'] * 4
    assert not any(name.startswith('plane') for name in seen)
    # the bow is up, and the outline of the ship is there
    box = {name: mission.page.locator(f'.mg-standmap [data-stand="{name}"] .mg-hit').bounding_box() for name in seen}
    assert box['helicopter H1']['y'] < box['helicopter H4']['y'] < box['helicopter H8']['y']
    assert mission.page.locator('.mg-deck .mg-deck-hull').count() == 1
    assert mission.page.locator('.mg-standcredit').inner_text() == mission.texts['standPlan.credit']

    touch(mission, 'helicopter H4')
    assert held(mission) == ['4', '2']
    assert mission.text('standPlan.took', stand='n° 4', n=1) in said(mission)
    touch(mission, 'helicopter H6')
    assert mission.texts['deckPlan.next.helicopter'] in said(mission)
    assert held(mission) == ['4', '2']
    mission.page.locator('[name="standPlan.beside"]').click()
    assert held(mission) == ['4', '3']
    mission.page.keyboard.press('Escape')
    mission.page.keyboard.press('Control+z')
    mission.page.wait_for_function('id => window.missionGenerator', arg=None)
    assert held(mission) == ['4', '2']


def test_the_places_of_the_others_say_who_has_them(online):
    mission = aboard(online(), count=2)
    harriers = put(mission, 'AV8BNA', 1)
    name = mission.group(harriers)['name']
    open_plan(mission)
    seen = kinds(mission)
    assert seen['plane A1'] == 'taken' and 'plane A2' not in seen
    touch(mission, 'plane A1')
    assert name.split()[0] in said(mission)
    assert held(mission) == ['1', '2']


def test_six_helicopters_the_last_two_without_a_number(online):
    mission = aboard(online())
    put(mission, count=2)
    plan = open_plan(mission)
    assert '(2)' in plan.inner_text()


@pytest.mark.parametrize('ship, type, places', [('PERRY', 'UH-1H', 0), ('Stennis', 'FA-18C_hornet', 4), ('KUZNECOW', 'Su-33', 3)])
def test_a_ship_without_a_plan_has_no_button_and_planes_have_places_of_their_own(online, ship, type, places):
    mission = online()
    mission = aboard(mission, ship, type, 1) if type != 'Su-33' else aboard(mission, ship, 'Mi-24P', 1)
    assert mission.field('start.plan').count() == (1 if places else 0)
    if places:
        open_plan(mission)
        sort = 'plane' if ship == 'Stennis' else 'helicopter'
        assert len([one for one in kinds(mission).values() if one in ('own', 'free')]) == places
        assert all(name.startswith(sort) for name in kinds(mission))
