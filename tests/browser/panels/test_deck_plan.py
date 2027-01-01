"""Where the aircraft of a ship are expected, on the sheet of the flight and on the plan of the deck. Nothing is chosen there."""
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


def test_the_plan_shows_where_the_aircraft_are_expected_and_a_touch_changes_nothing(online):
    mission = aboard(online(), count=2)
    sheet = mission.page.locator('.mg-panel').inner_text()
    assert mission.text('start.deck.place', n=2, stand='H2') in sheet
    plan = open_plan(mission)
    assert said(mission) == mission.texts['deckPlan.hint']
    seen = kinds(mission)
    assert [seen[f'helicopter H{i}'] for i in range(1, 9)] == ['own', 'flight'] + ['next'] * 6
    assert not any(name.startswith('plane') for name in seen)
    # the bow is up, and the outline of the ship is there
    box = {name: mission.page.locator(f'.mg-standmap [data-stand="{name}"] .mg-hit').bounding_box() for name in seen}
    assert box['helicopter H1']['y'] < box['helicopter H4']['y'] < box['helicopter H8']['y']
    assert mission.page.locator('.mg-deck .mg-deck-hull').count() == 1
    assert mission.page.locator('.mg-standcredit').inner_text() == mission.texts['standPlan.credit']
    assert mission.page.locator('[name="standPlan.beside"]').count() == 0

    before = held(mission)
    touch(mission, 'helicopter H6')
    assert mission.texts['deckPlan.empty'] in said(mission)
    touch(mission, 'helicopter H2')
    assert mission.page.locator('[name="standPlan.unit.1"]').get_attribute('aria-pressed') == 'true'
    assert mission.text('deckPlan.spot', stand='H2') in said(mission)
    assert held(mission) == before and plan.count() == 1


def test_the_other_flights_are_named_with_their_places(online):
    mission = aboard(online(), count=2)
    helicopters, harriers = put(mission, count=2), put(mission, 'AV8BNA', 1)
    plan = open_plan(mission)
    seen = kinds(mission)
    assert seen['helicopter H3'] == 'taken' and seen['plane A1'] == 'taken' and 'plane A2' not in seen
    text = plan.inner_text()
    for other, places in ((helicopters, '(H3, H4)'), (harriers, '(A1)')):
        assert mission.group(other)['name'].split()[0] in text and places in text
    touch(mission, 'plane A1')
    assert mission.group(harriers)['name'].split()[0] in said(mission)


@pytest.mark.parametrize('ship, type, sort, places', [('PERRY', 'UH-1H', None, 0), ('Stennis', 'FA-18C_hornet', 'plane', 1),
                                                      ('KUZNECOW', 'Mi-24P', 'helicopter', 1)])
def test_a_ship_without_a_plan_has_no_button_and_planes_have_places_of_their_own(online, ship, type, sort, places):
    mission = aboard(online(), ship, type, 1)
    assert mission.field('start.plan').count() == (1 if sort else 0)
    if sort:
        open_plan(mission)
        assert [one for one in kinds(mission).values() if one in ('own', 'flight', 'taken')] == ['own'] * places
        assert all(name.startswith(sort) for name in kinds(mission))
