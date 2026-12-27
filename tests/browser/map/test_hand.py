"""What the hand takes: the whole group first, one unit when it is asked for, and the group again from anywhere."""
import pytest

from editor import FIELD, TEXTS

CLOSE = 16
# a place on the line that goes around what is in hand
ON_THE_LINE = """grip => {
  const path = document.querySelector(`.mg-contour-hand[data-grip="${grip}"]`);
  const box = document.getElementById('map').getBoundingClientRect();
  const at = i => path.getPointAtLength(path.getTotalLength() * i / 24).matrixTransform(path.getScreenCTM());
  const free = [...Array(24).keys()].map(at).find(({ x, y }) => x > box.left && y > box.top && document.elementFromPoint(x, y) === path);
  return [free.x, free.y];
}"""
UNDER_THE_FINGER = '([x, y]) => document.elementFromPoint(x, y).closest("[data-grip]")?.dataset.grip'


def put(editor, tool='unit'):
    """A group put with a tool, from close; gives it."""
    editor.look(FIELD, CLOSE)
    editor.tool(tool)
    editor.tap(FIELD)
    [group] = editor.groups()
    return group


def spots(group):
    return [(unit['x'], unit['y']) for unit in group['units']]


def put_site(editor):
    """A site in two groups, from close; gives its launcher and its support."""
    editor.look(FIELD, CLOSE)
    editor.tool('template')
    window = editor.page.get_by_role('dialog')
    window.get_by_role('radio', name='SA-8').click()
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    editor.tap(FIELD)
    main, support = editor.groups()
    return main, support


def held(editor):
    return editor.page.locator('.mg-tool-name').inner_text()


def test_a_touch_on_the_first_unit_of_what_was_just_put_chooses_the_group_and_puts_nothing(editor):
    group = put(editor)
    assert editor.tool_in_hand() == 'choose' and editor.chosen() == ('group', group['id'], False)
    editor.tap(spots(group)[0])
    assert editor.chosen() == ('group', group['id'], False) and editor.groups() == [group]
    editor.tap(spots(group)[0])
    assert editor.chosen()[:2] == ('unit', group['units'][0]['id']) and editor.groups() == [group]


def test_the_group_comes_first_then_a_unit_which_alone_moves(editor):
    group = put(editor)
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    first, _second, third, _fourth = spots(group)
    for place, wanted in ((third, ('group', group['id'])), (third, ('unit', group['units'][2]['id'])),
                          (first, ('unit', group['units'][0]['id']))):
        editor.tap(place)
        assert editor.chosen()[:2] == wanted
    editor.drag(f'unit {group["units"][0]["id"]}', (first[0], first[1] + 40))
    moved = editor.group(group['id'])
    assert moved['units'][0]['y'] > first[1] + 30 and moved['units'][1:] == group['units'][1:]


def test_every_unit_stays_free_for_the_finger_under_the_handle_and_the_name(editor):
    group = put(editor)
    for unit in (None, *group['units']):
        editor.choose('unit', unit['id']) if unit else editor.choose('group', group['id'])
        for one, place in zip(group['units'], spots(group)):
            assert editor.page.evaluate(UNDER_THE_FINGER, editor.spot(place)) == f'unit {one["id"]}'


@pytest.mark.parametrize('back', ['line', 'name', 'button', 'escape', 'beside'])
def test_the_whole_group_is_one_step_back_from_a_unit(editor, back):
    group = put(editor)
    editor.choose('unit', group['units'][1]['id'])
    assert held(editor) == TEXTS['choose.held.unit'].replace('{name}', group['name']).replace('{type}', 'T-72B').replace('{index}', '2')
    if back == 'line':
        editor.tap_at(*editor.page.evaluate(ON_THE_LINE, f'whole {group["id"]}'))
    elif back == 'name':
        editor.page.wait_for_function("!document.querySelector('#toast.show')")            # the message of what was put is in front
        box = editor.page.locator(f'.mg-tag[data-grip="whole {group["id"]}"] span').bounding_box()
        editor.tap_at(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    elif back == 'button':
        editor.button('choose.wholeGroup').click()
    elif back == 'escape':
        editor.page.keyboard.press('Escape')
    else:
        editor.tap((FIELD[0], FIELD[1] - 250))
    assert editor.chosen() == ('group', group['id'], False) and held(editor) == f'{group["name"]} · 4 unités'
    editor.page.keyboard.press('Escape')
    assert editor.chosen() is None


@pytest.mark.parametrize('tool', ['unit', 'building', 'flight', 'template'])
def test_a_tool_that_puts_things_chooses_what_is_there_already(editor, tool):
    group = put(editor)
    places = [editor.spot(spots(group)[2]), None]
    for place in places:
        editor.page.evaluate('missionGenerator.session.selection.set(null)')
        if place is None:                                                                  # from afar, its symbol
            editor.look(FIELD, 12)
            place = editor.spot(FIELD)
        editor.tool(tool)
        editor.page.keyboard.press('Escape') if tool == 'template' and editor.page.get_by_role('dialog').is_visible() else None
        editor.tap_at(*place)
        assert editor.groups() == [group] and editor.chosen() == ('group', group['id'], False) and editor.tool_in_hand() == 'choose'


def test_several_in_a_row_when_it_is_asked_for(editor):
    editor.tool('unit')
    button = editor.button('tool.inARow')
    assert button.get_attribute('aria-pressed') == 'false'
    button.click()
    editor.tap(FIELD)
    editor.tap((FIELD[0] + 700, FIELD[1] + 100))
    assert len(editor.groups()) == 2 and editor.tool_in_hand() == 'unit' and button.get_attribute('aria-pressed') == 'true'


def test_a_site_is_taken_whole_then_a_group_of_it_then_a_unit(editor):
    main, support = put_site(editor)
    assert editor.chosen() == ('group', main['id'], False) and held(editor).endswith('· 2 groupes')
    place, seen = spots(support)[0], []
    for _ in range(3):
        editor.tap(place)
        seen.append(editor.chosen())
    assert seen == [('group', main['id'], False), ('group', support['id'], True), ('unit', support['units'][0]['id'], False)]
    editor.button('choose.wholeGroup').click()
    assert editor.chosen() == ('group', support['id'], True) and held(editor).startswith(support['name'])
    editor.button('choose.wholeSite').click()
    assert editor.chosen() == ('group', main['id'], False)


def test_the_line_around_a_site_is_the_whole_site(editor):
    main, support = put_site(editor)
    editor.choose('unit', support['units'][0]['id'])
    editor.page.keyboard.press('Escape')
    assert editor.chosen() == ('group', support['id'], True)
    editor.tap_at(*editor.page.evaluate(ON_THE_LINE, f'site {support["id"]}'))
    assert editor.chosen() == ('group', main['id'], False)


def test_what_is_in_hand_has_a_line_around_it(desk):
    group, lines = put(desk), desk.page.locator('.mg-contour')
    styles = lambda: {line.get_attribute('stroke-dasharray') for line in lines.all()}
    assert lines.count() == 2 and styles() == {None}
    desk.choose('unit', group['units'][1]['id'])
    assert lines.count() == 2 and len(styles()) == 2                 # lighter, and broken
    assert desk.page.locator('.mg-unit-mark.mg-on').count() == 1
    desk.page.evaluate('missionGenerator.session.selection.set(null)')
    assert lines.count() == 0


def test_the_panel_opens_the_unit_in_the_list_of_its_group(desk):
    group = put(desk)
    unit = group['units'][2]['id']
    desk.tap(spots(group)[2])
    panel = desk.page.locator('.mg-panel')
    assert panel.locator('.mg-units > button').count() == 4 and panel.locator('.mg-unit-open').count() == 0
    desk.tap(spots(group)[2])
    assert panel.locator('.mg-units > button').count() == 4
    assert panel.locator(f'.mg-units > [name="unit.{unit}"] + .mg-unit-open [name="unit.type"]').count() == 1
    desk.page.wait_for_function("""() => {
      const [open, all] = ['.mg-unit-open', '.mg-panel'].map(at => document.querySelector(at).getBoundingClientRect());
      return open.top >= all.top && open.top < all.bottom;
    }""")
    panel.locator(f'[name="unit.{unit}"]').click()
    assert desk.chosen() == ('group', group['id'], False)


def test_when_the_unit_in_hand_goes_away_its_group_is_in_hand(desk):
    group = put(desk)
    for take_away in (lambda: desk.page.keyboard.press('Delete'), lambda: desk.button('choose.count.less').click()):
        desk.choose('unit', desk.group(group['id'])['units'][1]['id'])
        take_away()
        assert desk.chosen() == ('group', group['id'], False)
    assert len(desk.group(group['id'])['units']) == 2


def test_enter_in_the_middle_of_the_map_never_puts_one_thing_on_another(desk):
    desk.tool('unit')
    desk.page.locator('#map').focus()
    desk.page.keyboard.press('Enter')
    desk.tool('building')
    desk.page.locator('#map').focus()
    desk.page.keyboard.press('Enter')
    [group] = desk.groups()
    assert desk.chosen() == ('group', group['id'], False)
