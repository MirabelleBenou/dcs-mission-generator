"""What the user does to the flights of a draw, and what the next one makes of it: taken away, locked, or sent from another base."""
import pytest

from checks import OVERFLOW, SMALL_TARGETS
from user import draw_together

SIZES = pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])


@pytest.fixture
def drawn(online):
    """drawn(width, touch): four flights that work together, the list on the screen."""
    def start(width=1440, touch=False):
        mission = draw_together(online(width, 844, touch=touch).with_terrain())
        mission.press = lambda button: button.tap() if touch else button.click()
        mission.tab('mission')
        return mission
    return start


def flights(mission):
    """`{type and slot: id}` of the flights that the draws put here."""
    ours = [mission.group(item['id']) for item in mission.ask('list_objects', kind='group', side='blue', limit=200)['items']]
    return {f"{group['units'][0]['type']} {group['meta']['slot']}": group['id'] for group in ours
            if (group.get('meta') or {}).get('role') == 'flight'}


def again(mission):
    seed = 'missionGenerator.store.state.meta.generator.order.seed'
    before = mission.page.evaluate(seed)
    mission.select_nothing()
    mission.tab('mission')
    mission.press(mission.button('order.again'))
    mission.page.wait_for_function(f'before => {seed} !== before', arg=before)


def take_away(mission, id):
    mission.select('group', id)
    mission.tab('mission')
    mission.press(mission.button('group.delete'))
    mission.page.wait_for_function('id => !missionGenerator.store.run("list_objects", { kind: "group", limit: 200 }).items'
                                   '.some(item => item.id === id)', arg=id)


@SIZES
def test_a_flight_that_is_taken_away_is_no_longer_asked_for_and_that_is_said(drawn, width, touch):
    mission = drawn(width, touch)
    before = flights(mission)
    cover = next(name for name in before if name.endswith(' flight3'))
    take_away(mission, before[cover])
    mission.page.locator('#toast.show', has_text=mission.text('delete.outOfOrder')).wait_for()
    # undoing gives back the flight, and the order with it
    mission.page.keyboard.press('Control+z')
    assert flights(mission) == before
    again(mission)
    assert len(flights(mission)) == 4
    take_away(mission, flights(mission)[cover])
    again(mission)
    types = lambda names: sorted(name.split(' flight')[0] for name in names)
    assert types(flights(mission)) == types(name for name in before if name != cover)


@SIZES
def test_the_card_of_a_flight_that_stays_cannot_be_changed_and_gives_it_back_to_the_draw(drawn, width, touch):
    mission = drawn(width, touch)
    (first, group), *_ = [(name, group) for name, group in flights(mission).items() if name.endswith(' flight1')]
    fields = [mission.field(f'order.{name}.0') for name in ('type', 'count', 'role')]
    mission.page.evaluate("id => { missionGenerator.store.run('set_payload', { groupId: id, fuelShare: 0.4 }); }", group)
    fuel = lambda id: mission.ask('get_object', ref={'kind': 'group', 'id': id}, parts=['payload'])['object']['payload'][0]['fuel']
    half = fuel(group)
    mission.unfold()
    mission.press(mission.in_panel('list.changeOrder'))
    note = mission.page.locator('.mg-panel', has_text=mission.text('order.held.touched'))
    note.wait_for()
    assert all(field.is_disabled() for field in fields)
    assert not mission.field('order.support.0.cap').is_disabled(), 'what helps it is still to be chosen'
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []
    mission.press(mission.field(f'order.again.{group}'))
    note.wait_for(state='detached')
    assert not any(field.is_disabled() for field in fields)
    # undoing holds it again; given back, it leaves the mission with the next draw, and another one comes from the same card
    mission.page.keyboard.press('Control+z')
    note.wait_for()
    mission.press(mission.field(f'order.again.{group}'))
    note.wait_for(state='detached')
    mission.press(mission.page.locator('[name=generate]:visible'))
    mission.field('order.seed').wait_for(state='detached')
    assert fuel(flights(mission)[first]) > 1.5 * half


def test_the_last_flight_of_pilots_says_that_it_comes_back(online):
    mission = online().with_terrain().draw('TIR-1')
    mission.press = lambda button: button.click()
    take_away(mission, flights(mission)['Mi-24P flight1'])
    said = mission.text('delete.lastPilots', flight='4 × Mi-24P')
    mission.page.locator('#toast.show', has_text=said).wait_for()
    again(mission)
    assert len(flights(mission)) == 1


@SIZES
def test_without_a_timeline_a_sentence_says_why_and_opens_the_padlock(drawn, width, touch):
    mission = drawn(width, touch)
    page, notice = mission.page, mission.page.locator('.mg-no-timeline')
    main = flights(mission)['Mi-24P flight1']
    name = mission.group(main)['name']
    assert notice.count() == 0 and page.locator('.mg-timeline').count() == 1
    # a draw that could not set the others by it, whatever the generator can do of a locked flight today
    page.evaluate("""id => {
      const { store } = missionGenerator, { order, tries, slots, summary: { package: _, ...summary } } = store.state.meta.generator;
      store.run('apply_batch', { label: 'x', operations: [{ op: 'lock_groups', input: { groupIds: [id], locked: true } },
        { op: 'set_generator', input: { order, tries, slots, summary,
          refused: [{ role: 'flight', code: 'ROUTE_KEPT', params: { groupId: id } }] } }] }, 'x');
    }""", main)
    assert mission.text('timeline.locked', name=name) in notice.inner_text()
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.tab('briefing')
    assert name in notice.inner_text(), 'in the place of « Who does what »'
    mission.press(mission.field('timeline.unlock'))
    assert notice.inner_text() == mission.text('timeline.unlocked', name=name)
    again(mission)
    assert notice.count() == 0 and page.locator('.mg-timeline').count() == 1


@SIZES
def test_a_base_that_the_user_chose_goes_back_to_that_of_the_draw(drawn, width, touch):
    mission = drawn(width, touch)
    mirages = flights(mission)['Mirage-F1CE flight3']
    base = lambda: mission.group(mirages)['route'][0]['airbaseId']
    if not touch:
        mission.edit()                                               # beside the map in read mode, the list stays
    mission.select('group', mirages)
    mission.tab('mission')
    back, given = mission.field('start.baseOfDraw'), base()
    assert back.count() == 0
    others = [one for one in mission.ask('list_airbases', side='blue', limit=100)['airbases'] if one['id'] != given]
    for one in others:                                               # the first that has the stands
        if mission.page.evaluate("""([groupId, airbaseId]) => missionGenerator.store.run('set_start',
            { groupId, start: 'parkingCold', airbaseId }).ok""", [mirages, one['id']]):
            break
    assert base() != given
    assert back.evaluate('button => button.scrollWidth <= button.clientWidth')
    mission.press(back)
    assert base() == given and back.count() == 0
