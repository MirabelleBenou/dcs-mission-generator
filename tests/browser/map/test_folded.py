"""Things that cover each other are one symbol from afar: a hand on it chooses, and never sees the map zoom instead."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from editor import FIELD, TEXTS, in_a_row

ZOOM = 'RPMM.map().getZoom()'
CHOSEN = 'missionGenerator.session.selection.get()'


def folded(editor, count=4, objective=False):
    """Groups under one symbol, none of them chosen; gives their ids."""
    groups = in_a_row(editor, count)
    if objective:
        editor.ask('set_objective', groupId=groups[1])
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(FIELD, 11)
    assert editor.page.locator('.mg-mark[data-grip^=group]').count() == 1
    return groups


def lead(editor):
    return editor.page.locator('.mg-mark[data-grip^=group]').get_attribute('data-grip')


def test_a_tap_lists_what_is_under_the_symbol_and_a_choice_stands_out(editor):
    groups, page = folded(editor), editor.page
    shown = page.locator('.mg-folded-list')
    editor.tap_mark(lead(editor))
    assert shown.locator('.mg-item').count() == 4 and page.evaluate(ZOOM) == 11 and page.evaluate(CHOSEN) is None
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    shown.locator('.mg-item').nth(2).click()
    chosen = page.evaluate(CHOSEN)
    assert chosen['id'] in groups and page.evaluate(ZOOM) == 11 and not shown.is_visible()
    before = editor.group(chosen['id'])
    editor.drag(f"group {chosen['id']}", (FIELD[0] + 700, FIELD[1] + 100))
    assert editor.group(chosen['id'])['x'] != before['x']


def test_the_list_goes_away_without_a_choice(desk):
    folded(desk)
    shown = desk.page.locator('.mg-folded-list')
    for leave in (lambda: desk.page.keyboard.press('Escape'), lambda: desk.tap((FIELD[0] - 1500, FIELD[1]))):
        desk.tap_mark(lead(desk))
        assert shown.is_visible()
        leave()
        assert not shown.is_visible() and desk.page.evaluate(CHOSEN) is None


def test_going_closer_is_a_button_of_the_list(desk):
    folded(desk)
    desk.tap_mark(lead(desk))
    desk.page.get_by_role('button', name=TEXTS['map.closer']).click()
    assert desk.page.evaluate(ZOOM) > 11 and desk.page.locator('.mg-mark[data-grip^=group]').count() == 4


def test_the_objective_comes_first_it_is_chosen_by_a_tap_and_moved_by_a_drag(editor):
    objective = folded(editor, objective=True)[1]
    assert lead(editor) == f'group {objective}'
    editor.tap_mark(lead(editor))
    assert editor.page.evaluate(CHOSEN)['id'] == objective and editor.page.evaluate(ZOOM) == 11
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    centre, before = editor.page.evaluate('RPMM.map().getCenter().lat'), editor.group(objective)
    editor.drag(f'group {objective}', (FIELD[0] + 1500, FIELD[1]))
    assert editor.group(objective)['x'] > before['x'] + 1000 and editor.page.evaluate('RPMM.map().getCenter().lat') == centre


def test_a_second_tap_gives_what_the_chosen_symbol_hides(editor):
    objective = folded(editor, objective=True)[1]
    grip, shown = lead(editor), editor.page.locator('.mg-folded-list')
    editor.tap_mark(grip)
    editor.tap_mark(grip)
    assert shown.locator('.mg-item').count() == 4 and editor.page.evaluate(ZOOM) == 11
    shown.locator('.mg-item').nth(1).click()
    assert editor.page.evaluate(CHOSEN)['id'] != objective


def test_a_drag_of_several_groups_moves_nothing_and_says_why(editor):
    folded(editor)
    before, centre = editor.groups(), editor.page.evaluate('RPMM.map().getCenter().lat')
    editor.drag(lead(editor), (FIELD[0] + 1500, FIELD[1]))
    assert editor.groups() == before and editor.page.evaluate('RPMM.map().getCenter().lat') == centre
    assert editor.message() == TEXTS['map.folded.hold'].replace('{n}', '4')


@pytest.mark.parametrize('theme', THEMES)
def test_the_list_can_be_read_in_every_theme(desk, theme):
    set_theme(desk.page, theme)
    folded(desk)
    desk.tap_mark(lead(desk))
    desk.page.add_style_tag(content='#mg { display: none !important; }')
    assert desk.page.evaluate(CONTRAST) == []
