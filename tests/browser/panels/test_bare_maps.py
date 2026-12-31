"""The maps of DCS whose ground we do not have: they are in the list, a mission is made there, and what nobody knows is said."""
import pytest

from common import ROOT
from test_open_and_keep import contents, give
from user import ANY_ORIGIN

BARE = {'PersianGulf': 'Golfe Persique', 'Normandy': 'Normandie', 'TheChannel': 'Manche', 'Nevada': 'Nevada', 'MarianaIslands': 'Mariannes',
        'Kola': 'Kola', 'SinaiMap': 'Sinaï', 'Afghanistan': 'Afghanistan', 'Falklands': 'Atlantique Sud'}
LIST = '[aria-controls=tbm-list-theatre]'
FAMILIES = """[...document.querySelectorAll('#theatre optgroup')].map(group =>
  [group.label, [...group.children].map(one => one.value), [...group.children].every(one => one.disabled)])"""
# the first airfield where two helicopters find a place, and a point of land beside it
BASE = """() => {
  const { airfields } = missionGenerator.terrain, base = airfields.find(one => one.stands.filter(s => s.helicopter).length > 3);
  return { id: base.id, name: base.name, x: base.x, y: base.y };
}"""


def any_terrain(route):
    route.fulfill(body=(ROOT / 'data' / 'terrain' / route.request.url.rsplit('/', 1)[1]).read_bytes(), headers=ANY_ORIGIN)


def go_to(mission, theatre):
    mission.page.locator(LIST).click()
    mission.page.locator('#tbm-list-theatre').get_by_role('option', name=BARE[theatre], exact=True).click()
    mission.page.wait_for_function(f"missionGenerator.terrain?.theatre === '{theatre}'")


def fly_from(mission, base):
    """Two helicopters of players on the stands of an airfield, and somewhere to go."""
    return mission.ask('add_flight', side='red', country='USSR', type='Mi-24P', count=2, player=True, start='parkingCold',
                       airbaseId=base['id'], route=[{'pos': {'x': base['x'] + 3000, 'y': base['y'] + 20000}}])['groupId']


def test_the_list_has_every_map_of_dcs_in_families(online):
    mission = online(terrain=any_terrain).with_terrain()
    assert mission.page.evaluate(FAMILIES) == [
        [mission.text('theatre.withGround'), ['Caucasus', 'GermanyCW', 'Syria'], False],
        [mission.text('theatre.withoutGround'), list(BARE), False],
        [mission.text('theatre.unplaced'), ['MarianaIslandsWWII', 'Iraq'], True]]


@pytest.mark.parametrize('theatre', BARE)
def test_a_new_mission_of_each_map_has_its_airfields_and_leaves_in_a_file(online, theatre):
    asked = []
    mission = online(terrain=lambda route: (asked.append(route.request.url), any_terrain(route))).with_terrain()
    page = mission.page
    asked.clear()
    go_to(mission, theatre)
    line = page.locator('.mg-status', has_text=mission.text('terrain.bare.text'))
    assert mission.text('terrain.bare.title', name=BARE[theatre]) in line.inner_text()
    mission.start('blank')
    base = page.evaluate(BASE)
    group = mission.group(fly_from(mission, base))
    assert group['route'][0]['airbaseId'] == base['id'] and all(unit['stand'] for unit in group['units'])
    mission.tab('settings')
    mission.fill('settings.name', 'Ailleurs')
    files = contents(give(mission).path())
    assert files['theatre'] == theatre.encode() and f'["theatre"] = "{theatre}"'.encode() in files['mission']
    assert not asked, 'nothing is downloaded for these maps'


def test_what_needs_the_ground_says_that_nobody_knows_it(online):
    mission = online(terrain=any_terrain, allow='GPU stall due to ReadPixels').with_terrain()
    page = mission.page
    go_to(mission, 'Kola')
    mission.start('generate')
    cannot = page.locator('.mg-panel .mg-notice', has_text=mission.text('order.cannot'))
    assert mission.text('order.cannot.bare', name='Kola') in cannot.inner_text() and mission.button('order.generate').is_disabled()
    mission.button('order.back').click()
    mission.start('blank')
    mission.select('group', fly_from(mission, page.evaluate(BASE)))
    unseen = {one['code'] for one in page.evaluate("missionGenerator.store.run('check_mission', {}, 'x').notLooked")
              if one['why'] == 'noGround'}
    assert unseen == {'RUNWAY_SHORT', 'BAD_GROUND', 'WATER_ON_ROUTE', 'NO_ROAD_PATH'}
    page.locator('.mg-commands [name=view3d]').click()
    page.locator('.mg-3d-notes', has_text=mission.text('view3d.lack.relief.flat')).wait_for()


def test_the_open_sea_takes_ships_and_nothing_else(online):
    mission = online(terrain=any_terrain).with_terrain()
    go_to(mission, 'Falklands')
    mission.start('blank')
    sea, land = {'x': 150000, 'y': -60000}, {'x': 88500, 'y': 26650}
    ship = dict(side='blue', country='USA', units=[{'type': 'PERRY'}])
    tank = dict(side='red', country='USSR', units=[{'type': 'T-55'}])
    run = "([op, input]) => { const { ok, error } = missionGenerator.store.run(op, input, op); return ok || error.params.why; }"
    asked = [('add_ships', {**ship, 'pos': sea}), ('add_group', {**tank, 'pos': sea}), ('add_group', {**tank, 'pos': land}),
             ('add_ships', {**ship, 'pos': land})]
    assert [mission.page.evaluate(run, list(one)) for one in asked] == [True, 'water', True, 'land']
