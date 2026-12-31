"""The theatre is that of the open mission; while there is none, the user takes it in the bar, and what he makes is there."""
import pytest

from common import ROOT
from test_open_and_keep import contents, give
from user import ANY_ORIGIN

OFFERED, LIST = '#theatre option', '[aria-controls=tbm-list-theatre]'
# those that can be taken: the maps with their ground, then the others (test_bare_maps.py)
ALL = ['Caucasus', 'GermanyCW', 'Syria', 'PersianGulf', 'Normandy', 'TheChannel', 'Nevada', 'MarianaIslands', 'MarianaIslandsWWII',
       'Kola', 'SinaiMap', 'Iraq', 'Afghanistan', 'Falklands']
NAMES = {'Caucasus': 'Caucase', 'GermanyCW': 'Allemagne', 'PersianGulf': 'Golfe Persique', 'Syria': 'Syrie'}


def any_terrain(route):
    """Each file of data/terrain/, as the network has it."""
    name = route.request.url.rsplit('/', 1)[1]
    route.fulfill(body=(ROOT / 'data' / 'terrain' / name).read_bytes(), headers=ANY_ORIGIN)


def offered(page):
    """By name, but for the maps that nobody can take."""
    return page.locator(OFFERED).evaluate_all('all => all.filter(one => !one.disabled || !one.value).map(one => one.value)')


def go_to(mission, theatre):
    """As a user does, in the list of the bar."""
    mission.page.locator(LIST).click()
    mission.page.locator('#tbm-list-theatre').get_by_role('option', name=NAMES[theatre]).click()
    mission.page.wait_for_function(f"missionGenerator.terrain?.theatre === '{theatre}'")


def test_a_mission_is_drawn_on_the_map_that_the_bar_shows(online):
    mission = online(terrain=any_terrain).with_terrain()
    page = mission.page
    assert page.evaluate('RPMM.state().theatre') == 'Syria' and offered(page) == ALL
    go_to(mission, 'GermanyCW')
    mission.draw('FULDA-1')
    assert page.evaluate('missionGenerator.store.state.theatre') == 'GermanyCW' and offered(page) == ['GermanyCW', '']
    why = page.locator('#theatre option[disabled]')                     # a line that cannot be taken says why there is one map
    assert why.all_text_contents() == [mission.text('theatre.locked')]
    assert contents(give(mission).path())['theatre'] == b'GermanyCW'
    mission.tab('mission')
    mission.button('mission.close').click()
    page.wait_for_function('!missionGenerator.store')
    assert offered(page) == ALL, 'the choice comes back'
    shown = page.evaluate('[RPMM.state().theatre, document.getElementById("theatre").value]')
    assert shown == ['GermanyCW'] * 2, 'the map stays where it was'


def test_an_empty_map_is_that_of_the_bar_on_a_phone_too(online):
    mission = online(390, 844, touch=True, terrain=any_terrain).with_terrain()
    go_to(mission, 'GermanyCW')
    assert mission.page.locator(LIST).is_visible(), 'the name is short enough for the list to stay in the bar'
    mission.start('blank')
    assert mission.page.evaluate('missionGenerator.store.state.theatre') == 'GermanyCW'


@pytest.mark.parametrize('field, value', [('order.near', 'Homs'), ('order.base.0', '38')])
def test_the_order_forgets_the_places_of_the_other_map(online, field, value):
    mission = online(terrain=any_terrain).with_terrain()
    mission.start('generate')
    mission.unfold()
    mission.choose(field, value)
    assert mission.field(field).input_value() == value
    go_to(mission, 'GermanyCW')
    mission.unfold()
    assert mission.field(field).input_value() == ''
