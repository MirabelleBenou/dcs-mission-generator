"""The deck of a ship: something put on it by hand, on its plan, and its life in one touch."""
import pytest

SEA = {'x': 20000, 'y': -60000}
BLUE = {'side': 'blue', 'country': 'CJTF Blue'}
SIZES = {'tablet': (800, 1090), 'wide': (1280, 650), 'phone': (390, 844)}
#: What stands on the deck of the ship: the type of each thing, and where, in metres from its point.
ABOARD = """shipId => missionGenerator.store.run('list_objects', { kind: 'group', limit: 1000 }).items
  .map(({ id }) => missionGenerator.store.run('get_object', { ref: { kind: 'group', id } }).object)
  .filter(({ category, units }) => category === 'static' && units[0].linkedTo === shipId).map(({ units }) => units[0].type)"""


def at_sea(mission, ship='LHA_Tarawa', flies=None, count=4):
    """A mission with a ship in hand, and a flight of players on its deck."""
    mission.with_terrain()
    mission.start('blank')
    mission.edit()
    made = mission.run('add_ships', {**BLUE, 'pos': SEA, 'units': [{'type': ship}]})
    mission.ship, mission.deck = made['groupId'], made['unitIds'][0]
    if flies:
        mission.run('add_flight', {**BLUE, 'type': flies, 'count': count, 'player': True, 'start': 'parkingCold', 'padId': mission.deck,
                                   'name': 'Ride'})
    return show(mission)


def show(mission):
    mission.select('group', mission.ship)
    mission.tab('mission')
    if not mission.field('onDeck.open').is_visible():
        mission.fold('group.ship')
    return mission


def aboard(mission):
    return mission.page.evaluate(ABOARD, mission.deck)


def choose(mission, what):
    mission.page.locator('.mg-standplan [name="onDeck.what"]').evaluate("""(list, value) => {
      list.value = value;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    }""", what)


def touch(mission, stand):
    mission.page.locator(f'.mg-standmap [data-stand="{stand}"] .mg-hit').click(force=True)


def said(mission):
    return mission.page.locator('.mg-standplan .mg-standsaid').inner_text()


def button(mission, name):
    return mission.page.locator(f'.mg-window [name="{name}"]')


def kinds(mission):
    return dict(mission.page.locator('.mg-standmap .mg-stand').evaluate_all(
        "all => all.map(one => [one.dataset.stand, one.dataset.kind])"))


@pytest.mark.parametrize('size', SIZES.values(), ids=SIZES)
def test_a_touch_on_a_free_place_puts_it_and_the_others_say_who_is_hindered(online, size):
    mission = at_sea(online(*size), flies='UH-1H')
    mission.field('onDeck.open').click()
    choose(mission, 'UH-1H')
    seen = kinds(mission)
    assert [seen[name] for name in ('A1', 'A7', 'A6', 'H1', 'A5')] == ['free', 'free', 'small', 'small', 'small']
    touch(mission, 'A7')
    assert aboard(mission) == ['UH-1H']
    touch(mission, 'H1')
    assert mission.text('onDeck.why.flight', names='«\u202fRide\u202f»', spot='H1') in said(mission)
    assert aboard(mission) == ['UH-1H'], 'nothing is put before one insists'
    button(mission, 'onDeck.anyway').click()
    assert aboard(mission) == ['UH-1H', 'UH-1H'] and said(mission).startswith('⚠')
    thing = next(name for name, kind in kinds(mission).items() if kind == 'static')
    touch(mission, thing)
    button(mission, 'onDeck.remove').click()
    assert aboard(mission) == ['UH-1H']
    assert not mission.page.evaluate('document.documentElement.scrollWidth > innerWidth')


def test_the_gear_and_the_men_have_their_own_places_and_one_undo_takes_each_away(online):
    mission = at_sea(online())
    mission.field('onDeck.open').click()
    choose(mission, 'us carrier tech|yellow')
    touch(mission, '1')
    choose(mission, 'CV_59_MD3')
    touch(mission, '2')
    assert aboard(mission) == ['us carrier tech', 'CV_59_MD3']
    mission.page.evaluate('missionGenerator.store.undo()')
    assert aboard(mission) == ['us carrier tech']
    assert list(kinds(mission).values()).count('static') == 1


def test_a_deck_is_given_life_in_two_touches_and_a_plane_that_comes_sends_it_away(online):
    mission = at_sea(online(), flies='UH-1H')
    mission.field('life.here').click()
    assert mission.field('life.kind.decks').is_checked()
    mission.page.locator('.mg-foot [name="life.put"], .mg-panel [name="life.put"]').click()
    there = aboard(mission)
    assert len(there) > 6 and 'us carrier tech' in there
    mission.run('add_flight', {**BLUE, 'type': 'AV8BNA', 'count': 1, 'player': True, 'start': 'parkingCold', 'padId': mission.deck})
    assert aboard(mission) == []


def test_a_deck_that_waits_for_a_trial_says_so(online):
    mission = at_sea(online(), 'Stennis', 'FA-18C_hornet', 2)
    mission.field('life.here').click()
    assert mission.text('life.told.DECK_UNSEEN', ship='CVN-74 John C. Stennis') in mission.page.locator('.mg-life-plan').inner_text()


def test_a_ship_that_nobody_knows_the_deck_of_offers_nothing(online):
    mission = online()
    mission.with_terrain()
    mission.start('blank')
    mission.ship = mission.run('add_ships', {**BLUE, 'pos': SEA, 'units': [{'type': 'PERRY'}]})['groupId']
    mission.select('group', mission.ship)
    mission.unfold()
    assert mission.field('ship.tacan').count() + mission.field('ship.tower').count() > 0
    assert mission.field('onDeck.open').count() == 0 and mission.field('life.here').count() == 0


def test_the_plan_of_a_flight_shows_what_stands_on_its_deck(online):
    mission = at_sea(online(), flies='UH-1H', count=2)
    mission.run('add_static', {**BLUE, 'type': 'UH-1H', 'onShip': {'shipId': mission.deck, 'aheadM': -69.8, 'rightM': 14, 'turnDeg': 288}})
    flight = mission.page.evaluate("""missionGenerator.store.run('list_objects', { kind: 'group', limit: 1000 }).items
      .find(({ name }) => name === 'Ride').id""")
    mission.select('group', flight)
    mission.unfold()
    mission.field('start.plan').click()
    mission.page.wait_for_selector('.mg-standmap .mg-stand')
    assert list(kinds(mission).values()).count('static') == 1
