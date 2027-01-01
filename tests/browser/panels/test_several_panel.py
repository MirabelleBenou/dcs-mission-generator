"""Several groups from the panel: a whole side or a whole kind at one touch, and what is done to them all, each time one step of undo."""
import pytest

PLACES = [(40400, 7600), (41200, 7600), (42000, 7600)]


@pytest.fixture(params=[(1440, False), (390, True)], ids=['mouse', 'phone'])
def three(online, request):
    """Two red groups of tanks and a blue one, in edit mode; `mission.ids`."""
    width, finger = request.param
    mission = online(width, 900 if width > 1000 else 844, touch=finger)
    mission.start('blank')
    mission.ids = [mission.ask('add_group', side=side, country=country, name=name, pos={'x': x, 'y': y},
                               units=[{'type': kind, 'count': 2}])['groupId']
                   for (x, y), side, country, name, kind in zip(PLACES, ('red', 'red', 'blue'), ('USSR', 'USSR', 'USA'),
                                                               ('Un', 'Deux', 'Trois'), ('T-55', 'T-55', 'M-60'))]
    mission.edit()
    mission.tab('mission')
    return mission


def click(mission, name):
    mission.page.locator(f'.mg-panel [name="{name}"]').click()


def many(mission):
    return mission.page.evaluate('missionGenerator.session.many.get()')


def one_step(mission, gesture, label):
    """As `Mission.step`, without its buttons: on a phone, they are on the map."""
    page = mission.page
    page.evaluate('void (window.before = missionGenerator.store.state)')
    gesture()
    page.wait_for_function('missionGenerator.store.state !== before')
    assert page.evaluate('missionGenerator.store.undoLabel') == label
    back, again = page.evaluate("""() => {
      const { store } = missionGenerator, after = store.state;
      store.undo();
      const back = store.state === before;
      store.redo();
      return [back, store.state === after];
    }""")
    assert back and again, label


def choose_all(mission):
    mission.page.evaluate('ids => missionGenerator.session.many.set(ids)', mission.ids)
    mission.tab('mission')
    mission.unfold()


def test_a_whole_side_or_a_whole_kind_at_one_touch_and_out_again_at_the_next(three):
    first, second, third = three.ids
    click(three, 'all.side.red')
    assert many(three) == [first, second]
    click(three, 'all.side.blue')
    assert many(three) == [first, second, third]
    click(three, 'all.side.red')
    assert many(three) == [third]
    click(three, 'all.placed')
    assert sorted(many(three)) == three.ids
    click(three, 'all.placed')
    assert many(three) == []


def test_while_several_are_being_chosen_a_line_of_the_list_adds_its_group_or_takes_it_out(three):
    first, second, _ = three.ids
    click(three, 'all.side.blue')
    for wanted in (3, 2):
        three.page.locator(f'.mg-panel [name="pick.{first}"]').click()
        assert len(many(three)) == wanted - 1
    # both at one moment, found and measured together: the list is written again when the terrain comes
    outer, box = three.page.evaluate("""name => {
      const line = document.querySelector(`.mg-panel [name="${name}"]`);
      return [line, line.querySelector('.mg-tickbox')].map(one => {
        const { x, y, width, height } = one.getBoundingClientRect();
        return { x, y, width, height };
      });
    }""", f'pick.{first}')
    assert outer['x'] < box['x'] < outer['x'] + outer['width'] and outer['y'] < box['y'] < outer['y'] + outer['height']
    click(three, 'several.stop')
    assert many(three) == []


def test_a_kind_is_locked_and_freed_in_one_step(three):
    locked = lambda: [three.group(id)['meta'].get('locked', False) for id in three.ids]
    one_step(three, lambda: click(three, 'lock.placed'), 'op.lock')
    assert locked() == [True] * 3
    one_step(three, lambda: click(three, 'lock.placed'), 'op.unlock')
    assert not any(locked())
    lock = f'lock.group {three.ids[1]}'
    if not three.field(lock).is_visible():                        # with a finger, an open padlock comes with the chosen group
        three.select('group', three.ids[1])
        lock = 'group.lock'
    one_step(three, lambda: click(three, lock), 'op.lock')
    assert [bool(one) for one in locked()] == [False, True, False]


def test_what_is_done_to_all_of_them_is_one_step(three):
    choose_all(three)
    places = lambda: [(round(group['x']), round(group['y'])) for group in map(three.group, three.ids)]
    before = places()
    one_step(three, lambda: three.fill('several.turn', 90), 'op.turnSeveral')
    assert places()[1] == before[1] and places() != before
    choose_all(three)
    one_step(three, lambda: click(three, 'several.side.blue'), 'op.side')
    assert {three.group(id)['side'] for id in three.ids} == {'blue'}
    choose_all(three)
    one_step(three, lambda: click(three, 'several.duplicate'), 'op.duplicateSeveral')
    choose_all(three)
    one_step(three, lambda: click(three, 'several.delete'), 'op.deleteSeveral')


def test_the_settings_of_one_go_to_the_others_section_by_section(three):
    first, second, third = three.ids
    three.ask('set_group', groupId=first, orders={'roe': 4, 'alarm': 2})
    for unit in three.page.evaluate("""id => missionGenerator.store.run('get_object', { ref: { kind: 'group', id }, parts: ['units'] }, 'x')
      .object.units.map(unit => unit.id)""", first):
        three.ask('set_unit', unitId=unit, skill='Excellent')
    three.select('group', first)
    three.tab('mission')
    three.unfold()
    click(three, 'group.copySettings')
    choose_all(three)
    assert three.field('several.source').input_value() == str(first)
    three.field('several.copy.skill').set_checked(False)
    one_step(three, lambda: click(three, 'several.copy'), 'op.copySettings')
    for id in (second, third):
        group = three.page.evaluate("""id => missionGenerator.store.run('get_object', { ref: { kind: 'group', id }, parts: ['units'] }, 'x')
          .object""", id)
        assert (group['orders']['roe'], group['orders']['alarm']) == (4, 2)
        assert {unit['skill'] for unit in group['units']} == {'Average'}
