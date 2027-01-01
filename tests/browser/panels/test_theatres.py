"""The theatre is that of the open mission; while there is none, the user takes it in the bar, and what he makes is there."""
import pytest

from common import ROOT
from test_open_and_keep import contents, give
from user import ANY_ORIGIN

OFFERED, LIST = '#theatre option', '[aria-controls=tbm-list-theatre]'
# those that can be taken: the maps with their ground, then the others (test_bare_maps.py)
ALL = ['Caucasus', 'GermanyCW', 'Syria', 'PersianGulf', 'Normandy', 'Nevada', 'MarianaIslands', 'MarianaIslandsWWII',
       'TheChannel', 'Kola', 'SinaiMap', 'Iraq', 'Afghanistan', 'Falklands']
NAMES = {'Caucasus': 'Caucase', 'GermanyCW': 'Allemagne', 'MarianaIslands': 'Mariannes', 'MarianaIslandsWWII': 'Mariannes 44',
         'Nevada': 'Nevada', 'Normandy': 'Normandie',
         'PersianGulf': 'Golfe Persique', 'Syria': 'Syrie'}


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
    mission.page.locator('#tbm-list-theatre').get_by_role('option', name=NAMES[theatre], exact=True).click()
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


def test_a_relief_read_on_contour_lines_is_said_under_the_name_of_the_map_and_at_a_close_support(online):
    mission = online(terrain=any_terrain).with_terrain()
    said = mission.page.locator('.mg-status', has_text=mission.text('terrain.drawnHeights'))
    assert said.count() == 0, 'not on Syria'
    go_to(mission, 'Nevada')
    said.wait_for()
    mission.start('generate')
    mission.field('order.genre=support').click()
    mission.order('SIGHT-1')
    mission.page.locator('[name=generate]:visible').click()
    mission.page.wait_for_function('missionGenerator.store')
    assert 'MAY_NOT_SEE' in mission.page.evaluate('missionGenerator.store.state.meta.generator.refused.map(one => one.code)')


def test_the_relief_of_the_real_world_is_said_on_the_marianas(online):
    mission = online(terrain=any_terrain).with_terrain()
    go_to(mission, 'MarianaIslands')
    mission.page.locator('.mg-status', has_text=mission.text('terrain.worldHeights')).wait_for()
    assert mission.page.get_by_text(mission.text('terrain.drawnHeights')).count() == 0


def test_a_map_of_1944_says_that_the_mission_is_of_another_year(online):
    mission = online(terrain=any_terrain).with_terrain()
    mission.start('generate')
    told = lambda year: mission.page.get_by_text(mission.text('order.mapOfBefore', map=1944, year=year, first=1961))
    assert told(1986).count() == 0, 'not on Syria'
    for theatre in ('MarianaIslandsWWII', 'Normandy'):
        go_to(mission, theatre)
        told(1986).wait_for()
    mission.fill('order.date', '1944-06-15')
    mission.field('order.tooEarly').wait_for()
    assert told(1944).count() == 0


@pytest.mark.parametrize('width', [720, 800, 899])
def test_the_name_of_the_map_is_whole_in_the_bar_of_a_tablet(online, width):
    mission = online(width, 900, terrain=any_terrain).with_terrain()
    label = mission.page.locator(f'{LIST} .tbm-lbl')
    for theatre in ('MarianaIslandsWWII', 'GermanyCW'):
        go_to(mission, theatre)
        assert label.evaluate('one => one.scrollWidth <= one.clientWidth'), label.text_content()
    assert mission.page.evaluate('document.documentElement.scrollWidth') <= width


def test_a_kind_of_mission_without_a_place_on_the_map_is_not_offered_and_that_is_said(online):
    mission = online(terrain=any_terrain).with_terrain()
    mission.start('generate')
    mission.field('order.genre=support').click()
    genres = mission.page.locator('.mg-panel [name^="order.genre="]')
    names = lambda: genres.evaluate_all('all => all.map(one => one.name.split("=")[1])')
    kinds = ['strike', 'support', 'interdiction', 'airDefence', 'transport']
    assert names() == kinds
    for theatre, missing in (('MarianaIslands', ['support']), ('MarianaIslandsWWII', ['support', 'interdiction'])):
        go_to(mission, theatre)
        left = [kind for kind in kinds if kind not in missing]
        mission.page.wait_for_function(f'document.querySelectorAll(\'.mg-panel [name^="order.genre="]\').length === {len(left)}')
        assert names() == left
        assert mission.field('order.genre=strike').get_attribute('aria-checked') == 'true', 'what was chosen has no place there'
        for genre in missing:
            assert mission.page.get_by_text(mission.text(f'genre.{genre}.notHere')).count() == 1
    go_to(mission, 'Syria')
    mission.page.wait_for_function('document.querySelectorAll(\'.mg-panel [name^="order.genre="]\').length === 5')
    assert mission.field('order.genre=support').get_attribute('aria-checked') == 'true', 'and it comes back with the map'


def test_a_map_without_a_sea_offers_no_ship_of_the_draw_and_a_runway_unknown_is_said(online):
    mission = online(terrain=any_terrain).with_terrain()
    mission.start('generate', flown=None)
    mission.choose('order.type.0', 'FA-18C_hornet')
    lines = mission.field('order.base.0').locator('option')
    values = lambda: lines.evaluate_all('all => all.map(one => one.value)')
    assert any(value.startswith('fleet') for value in values()), 'Syria has its sea'
    go_to(mission, 'Nevada')
    mission.page.wait_for_function('document.querySelector(\'.mg-panel [name="order.base.0"]\')')
    assert not any(value.startswith('fleet') for value in values())
    said = lines.all_text_contents()
    assert mission.text('base.noRunway', base='Lincoln County') in said


def test_an_airfield_that_the_map_does_not_show_is_greyed_and_says_why(online):
    mission = online(terrain=any_terrain).with_terrain()
    go_to(mission, 'Normandy')
    mission.start('generate')
    lines = mission.field('order.base.0').locator('option')
    greyed = lines.evaluate_all('all => all.filter(one => one.disabled && !one.value.startsWith("fleet")).map(one => one.textContent)')
    names = ['Alderney', 'Bembridg', 'Guernsey', 'Headcorn', 'Holmsley South', 'Jersey', 'Northolt', 'Saint-Pol-Bryas']
    assert greyed == [mission.text('base.unseen', base=name) for name in names]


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


def test_on_a_narrow_window_the_long_name_of_a_map_is_cut_and_nothing_touches(online):
    page = online(800, 1090, touch=True).page
    page.locator('header.toolbar').get_by_text('Syrie').first.click()
    page.get_by_text('Persique').last.click()
    page.wait_for_selector('header.toolbar [data-w]:has-text("Persique")')
    page.wait_for_timeout(1500)
    edges = page.evaluate("""() => {
      const of = one => document.querySelector(`header.toolbar ${one}`).getBoundingClientRect();
      const map = '[aria-controls="tbm-list-theatre"]', name = document.querySelector(`header.toolbar ${map} .tbm-lbl`);
      return { logo: of('.mg-pictogram').right, title: of('.tb-brand').left, set: of('[aria-controls="tbm-list-theme"]').right,
        flag: of('#btn-lang').left, width: of(map).width, isCut: name.scrollWidth > name.clientWidth };
    }""")
    assert edges['title'] - edges['logo'] >= 4 and edges['flag'] - edges['set'] >= 4, edges
    assert edges['isCut'] and edges['width'] >= 44, edges
