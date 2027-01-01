"""« Donner de la vie »: one touch and the base looks lived in, another and all of it is gone."""
import pytest

from flights import put_flight

SIZES = {'tablet': (800, 1090), 'wide': (1280, 650), 'phone': (390, 844)}
#: The groups that give life to a base, and whether the map shows something of them.
LIFE = """() => missionGenerator.store.run('list_objects', { kind: 'group', limit: 1000 }).items
  .filter(({ name }) => /^AMB-/.test(name)).length"""
LAST = 'missionGenerator.store.state.meta.life?.asked ?? null'


def button(mission, name):
    return mission.page.locator(f'.mg-panel [name="{name}"], .mg-foot [name="{name}"]')


def life(mission):
    return mission.page.evaluate(LIFE)


INCIRLIK = "missionGenerator.terrain.airfields.find(({ name }) => name === 'Incirlik').id"


def park(mission):
    mission.start('blank')
    mission.with_terrain()
    mission.base = mission.page.evaluate(INCIRLIK)
    put_flight(mission)
    mission.select_nothing()
    return mission


@pytest.fixture
def parked(online):
    """Two aircraft of players on the stands of an airfield, and nothing in hand."""
    return park(online())


def test_one_touch_gives_life_and_another_takes_it_away(parked):
    assert life(parked) == 0
    button(parked, 'life.give').click()
    assert life(parked) > 10
    assert parked.text('life.line.other', n=life(parked)) in button(parked, 'life.line').inner_text()
    button(parked, 'life.remove').click()
    assert life(parked) == 0 and parked.page.evaluate(LAST) is None
    assert button(parked, 'life.give').is_visible()


def test_one_undo_takes_all_of_it_back(parked):
    button(parked, 'life.give').click()
    parked.page.evaluate('missionGenerator.store.undo()')
    assert life(parked) == 0


def test_the_panel_says_how_many_before_it_puts_them(parked):
    button(parked, 'life.settings').click()
    plans = []
    for level in ('light', 'normal', 'rich'):
        button(parked, f'life.level={level}').click()
        plans.append(int(parked.page.locator('.mg-life-plan b').inner_text().split()[0]))
    assert plans == sorted(plans) and len(set(plans)) == 3 and life(parked) == 0
    button(parked, 'life.put').click()
    assert life(parked) == plans[-1]
    assert parked.page.locator('.mg-panel').get_by_text(parked.text('life.none.pads')).is_visible()
    button(parked, 'life.again').click()
    assert life(parked) > 10
    button(parked, 'life.back').click()
    assert button(parked, 'life.line').is_visible()


def test_an_empty_map_asks_which_base(online):
    mission = online()
    mission.start('blank')
    mission.with_terrain()
    button(mission, 'life.give').click()
    assert mission.page.locator('.mg-life-plan').get_by_text(mission.text('life.nobody')).is_visible()
    button(mission, 'life.where=chosen').click()
    mission.choose('life.add', str(mission.page.evaluate("missionGenerator.terrain.airfields.find(({ name }) => name === 'Hama').id")))
    button(mission, 'life.side=red').click()
    button(mission, 'life.put').click()
    assert life(mission) > 10
    assert mission.page.evaluate("missionGenerator.store.run('list_objects', { kind: 'group' }).items.every(({ side }) => side === 'red')")


def test_from_afar_one_sign_and_from_close_each_thing(parked):
    button(parked, 'life.give').click()
    button(parked, 'life.line').click()
    parked.page.locator('.mg-life .mg-set-pieces button').first.click()
    marks = parked.page.locator('.mg-life-mark')
    parked.page.wait_for_function("document.querySelectorAll('.mg-life-mark').length > 5")
    button(parked, 'life.eye').click()
    parked.page.wait_for_function("document.querySelectorAll('.mg-life-mark').length === 0")
    button(parked, 'life.eye').click()
    parked.page.wait_for_function("document.querySelectorAll('.mg-life-mark').length > 5")
    for _ in range(3):
        parked.page.locator('.leaflet-container').press('-')
        parked.page.wait_for_timeout(300)
    assert marks.count() == 1 and parked.text('life.sign.other', n=life(parked)) in marks.inner_text()


@pytest.mark.parametrize('size', SIZES)
def test_at_each_size_everything_is_under_the_finger(online, size):
    mission = park(online(*SIZES[size], touch=size != 'wide'))
    if size != 'wide':
        mission.tab('mission')
    button(mission, 'life.give').click()
    button(mission, 'life.settings').click()
    for name in ('life.level=light', 'life.remove', 'life.back', 'life.again'):
        box = button(mission, name).bounding_box()
        assert box['height'] >= 40 and box['x'] >= 0 and box['x'] + box['width'] <= SIZES[size][0] + 1, name
    assert mission.page.evaluate('document.documentElement.scrollWidth') <= SIZES[size][0]


def test_traffic_and_fights_are_asked_for_and_say_what_they_lack(parked):
    button(parked, 'life.settings').click()
    for kind in ('traffic', 'battles'):
        assert not button(parked, f'life.kind.{kind}').is_checked()
        button(parked, f'life.kind.{kind}').click()
    plan = parked.page.locator('.mg-life-plan')
    before = plan.inner_text()
    # nobody is on the other side: the page asks who, and there is no fight until it knows
    assert parked.page.locator('.mg-panel').get_by_text(parked.text('life.foe')).is_visible()
    parked.choose('life.foe', 'USSR')
    assert plan.inner_text() != before
    button(parked, 'life.level=rich').click()
    button(parked, 'life.put').click()
    count = parked.page.evaluate('missionGenerator.store.state.meta.life.count')
    assert count['statics'] > 20 and count['flights'] > 0
    what = f"{parked.text('life.pieces.other', n=count['statics'])}, {parked.text('life.flights.other', n=count['flights'])}"
    button(parked, 'life.back').click()
    line = button(parked, 'life.line')
    assert what in line.inner_text() and parked.text('life.fight') in line.inner_text()
    button(parked, 'life.remove').click()
    assert life(parked) == 0 and parked.page.evaluate(LAST) is None


def test_in_the_list_the_traffic_goes_with_its_base(parked):
    button(parked, 'life.settings').click()
    button(parked, 'life.kind.traffic').click()
    button(parked, 'life.put').click()
    button(parked, 'life.back').click()
    button(parked, 'life.line').click()
    flights = parked.page.evaluate('missionGenerator.store.state.meta.life.count.flights')
    [base] = parked.page.locator('.mg-life .mg-set-pieces button').all()
    assert 'Incirlik' in base.inner_text()
    assert flights == 0 or parked.text(f'life.flights.{"one" if flights == 1 else "other"}', n=flights) in base.inner_text()
