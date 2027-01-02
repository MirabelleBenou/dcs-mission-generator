"""Several groups at once: gathered by a touch or by a frame, without the Shift key; whatever is done to them is one step."""
import math

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from editor import FIELD, TEXTS, Editor

MANY = 'missionGenerator.session.many.get()'
CENTRE = 'RPMM.map().getCenter().lat'
APART = 700


def row(editor, count=3):
    """Groups of one tank, far enough from each other to be told apart; none is in hand."""
    places = [(FIELD[0] + (i - 1) * APART, FIELD[1]) for i in range(count)]
    groups = [editor.put_tanks(place, 1) for place in places]
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    return groups


def several(editor):
    editor.button('choose.several').click()


def many(editor):
    return editor.page.evaluate(MANY)


def places(editor, groups):
    return [(group['x'], group['y']) for group in map(editor.group, groups)]


def shifts(before, after):
    return [(round(b[0] - a[0]), round(b[1] - a[1])) for a, b in zip(before, after)]


def draw_frame(editor, first, last):
    """A finger, or the mouse, from one place of the ground to another."""
    (x, y), (to_x, to_y) = editor.spot(first), editor.spot(last)
    editor.press(x, y)
    for i in range(1, 5):
        editor.move(x + (to_x - x) * i / 4, y + (to_y - y) * i / 4)
    editor.release()


def steps(editor):
    return editor.page.evaluate("""() => {
      const { store } = missionGenerator;
      let count = 0;
      while (store.canUndo) { store.undo(); count += 1; }
      for (let i = 0; i < count; i += 1) store.redo();
      return count;
    }""")


def test_each_touch_adds_a_group_or_takes_it_out_and_a_finger_beside_loses_nothing(editor):
    first, second, third = row(editor)
    several(editor)
    for group in (first, second, third):
        editor.tap_mark(f'group {group}')
    assert many(editor) == [first, second, third]
    editor.tap((FIELD[0], FIELD[1] - 900))
    editor.tap_mark(f'group {first}')
    assert many(editor) == [second, third]
    assert editor.page.locator('.mg-tool-name').inner_text() == TEXTS['several.chosen.other'].replace('{n}', '2')
    assert editor.mark('several').inner_text() == '2' and editor.page.locator('.mg-mark.mg-on').count() == 2
    several(editor)
    assert many(editor) == [] and editor.page.locator('.mg-mark.mg-on').count() == 0


def test_a_frame_takes_what_it_holds_and_the_map_stays(editor):
    groups = row(editor)
    several(editor)
    centre = editor.page.evaluate(CENTRE)
    draw_frame(editor, (FIELD[0] + 300, FIELD[1] - 700), (FIELD[0] - 1000, FIELD[1] + 700))
    assert many(editor) == groups[:2] and editor.page.evaluate(CENTRE) == centre
    draw_frame(editor, (FIELD[0] + 1000, FIELD[1] - 700), (FIELD[0] + 400, FIELD[1] + 700))
    assert many(editor) == groups, 'a second frame adds to the first'
    assert not editor.page.locator('.mg-frame').is_visible()


def test_two_fingers_still_move_the_map_while_several_are_chosen(open_page):
    from editor import Editor
    editor = Editor(open_page(390, 844, touch=True), True).start()
    row(editor)
    several(editor)
    before = editor.page.evaluate('RPMM.map().getZoom()')
    editor._touch('touchStart', [(150, 300)])
    editor._touch('touchStart', [(150, 300), (240, 300)])
    for far in (20, 50, 90):
        editor._touch('touchMove', [(150 - far, 300), (240 + far, 300)])
    editor._touch('touchEnd', [])
    editor.page.wait_for_function('before => RPMM.map().getZoom() > before', arg=before)
    assert many(editor) == []


@pytest.mark.parametrize('grip', ['several', 'one of them'])
def test_they_move_together_in_one_step_by_the_disc_or_by_one_of_them(editor, grip):
    groups = row(editor)
    several(editor)
    for group in groups:
        editor.tap_mark(f'group {group}')
    before, count = places(editor, groups), steps(editor)
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', groups)
    start = 'several' if grip == 'several' else f'group {groups[0]}'
    origin = FIELD if grip == 'several' else before[0]
    editor.drag(start, (origin[0], origin[1] + 900))
    after = places(editor, groups)
    moved = shifts(before, after)
    assert max(math.hypot(a[0] - b[0], a[1] - b[1]) for a in moved for b in moved) < 520 and all(east > 350 for _, east in moved)
    assert steps(editor) == count + 1
    editor.undo()
    assert places(editor, groups) == before


def test_among_them_a_patrol_takes_its_round_along_and_a_convoy_still_goes_where_it_was_going(editor):
    patrol, convoy = row(editor, 2)
    rounds = {patrol: ((900, 0), (900, 600), (0, 0)), convoy: ((900, 0), (1500, 0))}
    before = {}
    for group, legs in rounds.items():
        x, y = places(editor, [group])[0]
        editor.ask('set_route', groupId=group, points=[{'pos': {'x': x + north, 'y': y + east}} for north, east in legs])
        before[group] = editor.group(group)['route']
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', [patrol, convoy])
    editor.drag('several', (FIELD[0] - 350, FIELD[1] + 900))
    after = {group: editor.group(group)['route'] for group in rounds}
    moved = {group: shifts(*([(point['x'], point['y']) for point in route[group]] for route in (before, after))) for group in rounds}
    assert len(set(moved[patrol])) == 1 and moved[patrol][0] != (0, 0)
    assert moved[convoy][0] != (0, 0) and moved[convoy][1:] == [(0, 0), (0, 0)]


def test_the_handle_turns_them_around_their_middle(editor):
    groups = row(editor)
    editor.page.evaluate("ids => { missionGenerator.setTerrain(null); missionGenerator.session.many.set(ids); }", groups)
    before = places(editor, groups)
    editor.drag('several-turn', (FIELD[0], FIELD[1] + 1200))
    after = places(editor, groups)
    assert math.dist(after[1], before[1]) < 2
    assert abs(after[0][1] - (FIELD[1] - APART)) < 40 and abs(after[2][1] - (FIELD[1] + APART)) < 40
    assert {editor.group(group)['headingDeg'] for group in groups} == {90}
    editor.undo()
    assert places(editor, groups) == before


def test_with_the_keyboard_the_arrows_move_the_disc_and_delete_takes_them_away(desk):
    groups = row(desk)
    desk.page.evaluate('ids => missionGenerator.session.many.set(ids)', groups)
    before = places(desk, groups)
    desk.mark('several').focus()
    desk.page.keyboard.down('ArrowRight')
    desk.page.keyboard.down('ArrowRight')
    desk.page.keyboard.up('ArrowRight')
    assert all(east > 100 for _, east in shifts(before, places(desk, groups)))
    desk.page.keyboard.press('Delete')
    assert desk.groups() == []
    desk.undo()
    assert len(desk.groups()) == 3


def test_shift_does_the_same_for_the_mouse_and_a_plain_click_comes_back_to_one(desk):
    first, second, third = row(desk)
    desk.tap_mark(f'group {first}')
    desk.page.keyboard.down('Shift')
    desk.tap_mark(f'group {second}')
    assert many(desk) == [first, second]
    draw_frame(desk, (FIELD[0] + 1000, FIELD[1] - 700), (FIELD[0] + 400, FIELD[1] + 700))
    desk.page.keyboard.up('Shift')
    assert many(desk) == [first, second, third] and desk.page.evaluate('RPMM.map().getZoom()') == 13
    desk.page.wait_for_timeout(100)                      # right after a drag, a click is the one that the browser makes up
    desk.tap_mark(f'group {second}')
    assert many(desk) == [] and desk.chosen() == ('group', second, False)


def test_a_symbol_that_stands_for_several_gives_them_all_and_says_when_some_are_missing(editor):
    groups = [editor.put_tanks((FIELD[0] + i * 60, FIELD[1]), 1) for i in range(4)]
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(FIELD, 11)
    several(editor)
    editor.page.locator('.mg-mark[data-grip^=group]').click(force=True)
    assert sorted(many(editor)) == groups
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', groups[:2])
    editor.page.evaluate("missionGenerator.session.tool.set('choose', { several: true })")
    texts = ' '.join(editor.page.locator('.mg-tag').all_inner_texts())
    assert TEXTS['several.some'].replace('{n}', '2').replace('{all}', '4') in texts
    assert editor.page.locator('.mg-mark.mg-some').count() == 1


def test_a_padlock_holds_one_group_and_stays_out_of_what_moves(editor):
    first, second, third = row(editor)
    editor.ask('lock_groups', groupIds=[second], locked=True)
    before = places(editor, [first, second, third])
    editor.drag(f'group {second}', (FIELD[0], FIELD[1] + 900))
    assert places(editor, [second]) == before[1:2] and editor.message() == TEXTS['choose.locked']
    assert 'mg-locked' in editor.mark(f'group {second}').get_attribute('class')
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', [first, second, third])
    editor.drag('several', (FIELD[0], FIELD[1] + 900))
    after = places(editor, [first, second, third])
    assert after[1] == before[1] and after[0] != before[0] and after[2] != before[2]
    assert TEXTS['several.stays.locked.one'].replace('{n}', '1') in editor.message()
    editor.choose('group', second)
    editor.button('choose.delete').click()
    assert len(editor.groups()) == 3 and editor.message() == TEXTS['lock.stays']
    editor.button('lock.off').click()
    editor.drag(f'group {second}', (FIELD[0], FIELD[1] - 900))
    assert places(editor, [second]) != before[1:2]


def test_the_flights_follow_an_objective_that_moves_with_others(editor):
    first, objective, third = row(editor)
    editor.ask('set_objective', groupId=objective)
    flight = editor.ask('add_flight', side='blue', country='USA', type='F-16C_50', count=1, player=False, start='air', name='Viper',
                        pos={'x': FIELD[0] + 9000, 'y': FIELD[1]}, route=[{'pos': {'x': FIELD[0], 'y': FIELD[1]}}])['groupId']
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', [first, objective, third])
    editor.drag('several', (FIELD[0], FIELD[1] + 900))
    [place], aim = places(editor, [objective]), editor.group(flight)['route'][1]
    assert place[1] > FIELD[1] + 300 and math.dist(place, (aim['x'], aim['y'])) < 1
    said, wood = editor.message(), TEXTS['check.BAD_GROUND.forest'].split('{type}')[1]      # the first one is left in a wood
    assert wood in said and said.endswith(TEXTS['map.followed.one'].replace('{flights}', 'Viper'))


def test_a_copy_of_each_stands_beside_it_and_is_in_hand(desk):
    groups = row(desk)
    desk.page.evaluate('ids => missionGenerator.session.many.set(ids)', groups)
    desk.button('choose.duplicate').click()
    copies = many(desk)
    assert len(copies) == 3 and not set(copies) & set(groups) and len(desk.groups()) == 6
    desk.undo()
    assert len(desk.groups()) == 3


@pytest.mark.parametrize('width,height', [(360, 740), (390, 844), (1024, 768), (1440, 900)])
@pytest.mark.parametrize('language', ['fr', 'en'])
def test_the_bar_of_several_holds_in_every_width(open_page, width, height, language):
    from editor import Editor
    page = open_page(width, height, language=language, touch=width <= 1024)
    page.locator('.mg-card').nth(1).click()
    editor = Editor(page)
    editor.put_tanks()
    wrong = {}
    for name, ids in (('none', '[]'), ('one', '[1]')):
        page.evaluate(f"missionGenerator.session.tool.set('choose', {{ several: true }}); missionGenerator.session.many.set({ids})")
        if found := page.evaluate(OVERFLOW) + (page.evaluate(SMALL_TARGETS) if width <= 1024 else []):
            wrong[name] = found
    assert wrong == {}


@pytest.mark.parametrize('theme', THEMES)
def test_the_bar_and_the_panel_of_several_can_be_read_in_every_theme(desk, theme):
    set_theme(desk.page, theme)
    row(desk)
    several(desk)
    desk.page.locator('[name="all.side.red"]').click()
    desk.page.evaluate("document.querySelectorAll('.mg-panel .ui-fold-head[aria-expanded=false]').forEach(head => head.click())")
    assert many(desk) and desk.page.evaluate(CONTRAST) == []


# what of the bar leaves it, or is cut; the sentence that gives up its place on a wide screen is hidden on purpose, and read out
IN_THE_BAR = """() => {
  const bar = document.querySelector('.mg-tool-options'), box = bar.getBoundingClientRect(), out = [];
  const children = [...bar.children].filter(child => child.checkVisibility({ visibilityProperty: true })
    && !child.matches('.mg-no-text > .mg-tool-text'));
  for (const child of children) {
    const { left, right, top, bottom } = child.getBoundingClientRect(), name = child.getAttribute('name') ?? child.className;
    if (left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1) out.push('outside: ' + name);
    for (const one of [child, ...child.querySelectorAll('*:not(svg, svg *)')]) {
      if (one.clientWidth && getComputedStyle(one).display !== 'inline'
        && (one.scrollWidth > one.clientWidth + 1 || one.scrollHeight > one.clientHeight + 1)) out.push('cut: ' + name);
    }
  }
  return out;
}"""


# the buttons, in their order, that were in sight when the button of several had a short name: of one group, and of three. On a wide
# screen, French had less room than English for those of three
IN_SIGHT = {
    412: ('less more points details delete', 'details keep lock delete'),
    800: ('less more points details duplicate delete', 'circle details keep duplicate lock delete'),
    1024: ('less more points delete', 'keep'),
    1280: ('less more points duplicate delete', 'circle keep duplicate'),
}
SEEN = """() => [...document.querySelectorAll('.mg-tool-options button')]
  .filter(button => !button.closest('.mg-tool-menu') && button.checkVisibility({ visibilityProperty: true })).map(button => button.name)"""


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width, height', [(412, 915), (800, 1280), (1024, 768), (1280, 800)])
def test_the_bar_holds_the_button_of_several_by_its_full_name(open_page, width, height, language):
    finger = width <= 1024
    editor = Editor(open_page(width, height, touch=finger), finger).start()
    page, wrong = editor.page, {}
    if width < 1024:
        page.locator('[data-tab=map]:visible').click()
    if language == 'en':
        page.evaluate("document.getElementById('btn-lang').click()")
    groups = row(editor)
    label = {'fr': 'Sélection multiple', 'en': 'Multi-select'}[language]

    one, three = (names.split() for names in IN_SIGHT[width])
    if width >= 1024 and language == 'en':
        three += ['lock', 'delete']

    def look(state, names):
        page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        assert page.locator('.mg-tool-options [name="choose-several"]').inner_text().strip() == label
        found = page.evaluate(IN_THE_BAR)
        wanted = ['choose-several', *(f'choose-{name}' for name in names)]
        seen = [name for name in page.evaluate(SEEN) if name in wanted]
        if seen != wanted:
            found.append(f'in sight: {seen}, and not {wanted}')
        if found:
            wrong[state] = found
    editor.choose('group', groups[0])
    look('one group', one)
    page.evaluate('missionGenerator.session.selection.set(null)')
    look('nothing', [])
    page.click('[name="choose-several"]')
    look('several, none yet', ['circle'])
    page.evaluate('ids => missionGenerator.session.many.set(ids)', groups)
    look('several, three', three)
    assert wrong == {}
