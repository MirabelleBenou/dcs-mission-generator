"""The window of the templates, with a mouse and with a finger: ours are looked at, those of the user are made, kept and placed."""
import json
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from common import ROOT
from editor import FIELD, TEXTS, in_a_row

ENGLISH = json.loads((ROOT / 'src' / 'i18n' / 'en.json').read_text(encoding='utf-8'))
AWAY = 'g => { const { left, right } = g.querySelector("circle").getBoundingClientRect(); return (left + right) / 2; }'


def window_of(editor):
    """The window: the tool opens it by itself as long as it has no template in hand."""
    editor.tool('template')
    window = editor.page.locator('.mg-window')
    if not window.is_visible():
        editor.page.locator('.mg-tools [name="tool-template"]').click()
    return window


def field(window, name):
    return window.locator(f'[name="templates.{name}"]')


def press(window, name):
    field(window, name).click()


def copy_of(editor, radio):
    """A template of the user, made from one of ours that is in the list."""
    window = window_of(editor)
    window.get_by_role('radio', name=radio).click()
    press(window, 'copy')
    return window


def place(editor, window):
    """Places what is chosen in the window, and gives its units as they stand."""
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    editor.tap(FIELD)
    return standing(editor)


def standing(editor):
    return [(unit['type'], round(unit['x']), round(unit['y'])) for group in editor.groups() for unit in group['units']]


def plan(window):
    """Each unit of the plan, where it is."""
    return window.locator('.mg-plan [data-unit]').evaluate_all('units => units.map(unit => unit.getAttribute("transform"))')


def middle(window, unit):
    """Where a unit of the plan is on the screen, once the plan is in sight."""
    window.locator('.mg-plan').scroll_into_view_if_needed()
    box = window.locator(f'.mg-plan [data-unit="{unit}"] circle').bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def drag(editor, window, unit, right, down):
    """A unit of the plan, by its middle."""
    x, y = middle(window, unit)
    editor.press(x, y)
    for i in range(1, 5):
        editor.move(x + right * i / 4, y + down * i / 4)
    editor.release()


def test_a_copy_is_placed_like_the_one_it_comes_from_but_for_the_unit_that_was_moved(editor):
    window = window_of(editor)
    window.get_by_role('radio', name='SA-8').click()
    ours = place(editor, window)
    editor.undo()
    window = copy_of(editor, 'SA-8')
    ahead = window.locator('.mg-plan [data-unit]').evaluate_all(f'units => units.map({AWAY})')
    last = ahead.index(max(ahead))                               # nothing stands to the right of it
    before = plan(window)
    drag(editor, window, last, 30, 0)
    assert [i for i, (one, other) in enumerate(zip(before, plan(window))) if one != other] == [last]
    moved = place(editor, window)
    different = [(one, other) for one, other in zip(ours, moved, strict=True) if one != other]
    assert len(different) == 1
    [(kind, x, y), (same, x2, y2)] = different[0]
    assert same == kind and abs(x2 - x) <= 1 and y2 - y > 3
    editor.undo()
    assert editor.groups() == []                                 # one step, as for ours
    editor.redo()
    assert standing(editor) == moved


def test_ours_never_change(editor):
    window = window_of(editor)
    window.get_by_role('radio', name='SA-8').click()
    drawn = plan(window)
    drag(editor, window, 0, 40, 40)
    assert plan(window) == drawn                                 # a hand does nothing to it
    press(window, 'copy')
    drag(editor, window, 0, -40, 40)
    press(window, 'family=east')
    window.get_by_role('radio', name='SA-8').click()
    assert plan(window) == drawn


def test_a_place_that_is_refused_says_why_and_leaves_the_unit_at_the_last_good_one(editor):
    window = copy_of(editor, 'SA-8')
    x, y = middle(window, 0)
    to_x, to_y = middle(window, 1)
    editor.press(x, y)
    editor.move((x + to_x) / 2, (y + to_y) / 2)
    kept = plan(window)[0]
    editor.move(to_x, to_y)                                      # right on another one
    assert window.locator('.mg-plan-said').inner_text() == TEXTS['refusal.TOO_TIGHT'].replace('{minimum}', '8')
    assert plan(window)[0] == kept
    editor.release()
    assert plan(window)[0] == kept


def test_the_keyboard_moves_takes_away_undoes_and_the_mission_hears_nothing(desk):
    [tanks] = in_a_row(desk, 1)
    window = copy_of(desk, 'SA-8')
    window.locator('.mg-plan').focus()
    first, count = plan(window), len(plan(window))
    desk.page.keyboard.press('Shift+ArrowUp')
    desk.page.keyboard.press('ArrowUp')
    assert plan(window)[0] != first[0] and plan(window)[1:] == first[1:]
    desk.page.keyboard.press('Delete')
    assert len(plan(window)) == count - 1
    for _ in range(3):
        desk.undo()
    assert plan(window) == first
    desk.redo()
    assert plan(window) != first
    assert [group['id'] for group in desk.groups()] == [tanks]


def test_one_from_nothing_is_there_once_it_has_a_unit(editor):
    window = window_of(editor)
    press(window, 'family=own')
    assert window.get_by_role('button', name=TEXTS['templates.place']).is_disabled()
    press(window, 'new')
    assert window.get_by_role('button', name=TEXTS['templates.place']).is_disabled()
    press(window, 'add')
    press(window, 'add')
    assert len(plan(window)) == 2
    assert [kind for kind, _, _ in place(editor, window)] == ['T-72B', 'T-72B']


def test_they_are_kept_on_the_device_until_they_are_deleted_and_a_file_brings_them_back(desk):
    window = copy_of(desk, 'SA-8')
    field(window, 'name').fill('Osa à moi')
    field(window, 'name').press('Tab')
    drawn = plan(window)
    desk.page.reload()
    desk.page.wait_for_function('window.missionGenerator')
    desk.start(terrain=False)
    window = window_of(desk)
    press(window, 'family=own')
    assert window.get_by_role('radio', name='Osa à moi').count() == 1 and plan(window) == drawn
    with desk.page.expect_download() as download:
        press(window, 'export')
    assert download.value.suggested_filename == 'Osa à moi.json'
    file = download.value.path()
    press(window, 'delete')
    desk.page.locator('#ui-confirm').get_by_role('button', name=TEXTS['templates.delete'], exact=True).click()
    window.get_by_text(TEXTS['templates.own.none']).wait_for()
    for said in (TEXTS['templates.added.one'].replace('{n}', '1'), TEXTS['templates.addedNone']):
        with desk.page.expect_file_chooser() as chooser:
            press(window, 'openFile')
        chooser.value.set_files(file)
        window.get_by_text(said).wait_for()
        assert window.locator('.mg-template').count() == 1 and plan(window) == drawn


def test_a_file_that_holds_no_template_says_so(desk, tmp_path):
    window = window_of(desk)
    press(window, 'family=own')
    (tmp_path / 'other.json').write_text('{"type": "FeatureCollection"}', encoding='utf-8')
    with desk.page.expect_file_chooser() as chooser:
        press(window, 'openFile')
    chooser.value.set_files(tmp_path / 'other.json')
    window.get_by_text(TEXTS['refusal.NOT_TEMPLATES']).wait_for()
    assert window.locator('.mg-template').count() == 0


def test_a_building_that_we_do_not_know_makes_a_template_that_is_placed_and_comes_back_from_a_file(desk, tmp_path):
    look = {'category': 'Fortifications', 'shape_name': 'a_shape', 'rate': 100}
    x, y = FIELD
    desk.ask('place_template', templateId='elsewhere', level='normal', side='red', country='USSR',
             groups=[{'category': 'static', 'units': [{'type': 'Odd house', 'pos': {'x': x + 300, 'y': y}, 'look': look}]}])
    [building] = desk.groups()
    desk.choose('group', building['id'])
    desk.page.locator('.mg-panel [name="group.toTemplate"]').click()
    window = desk.page.locator('.mg-window')
    assert [kind for kind, _, _ in place(desk, window)] == ['Odd house'] * 2
    window = window_of(desk)
    with desk.page.expect_download() as download:
        press(window, 'export')
    content = json.loads(download.value.path().read_text(encoding='utf-8'))
    # one that is spoilt, and one with a vehicle that nobody knows, leave the good ones alone
    [house] = content['templates']
    truck = {'type': 'Ural-375', 'part': 'site', 'ahead': 0, 'right': 0, 'headingDeg': 0}
    content['templates'] = [{**house, 'name': 'Spoilt', 'units': []}, {**house, 'name': 'Truck', 'units': [truck]},
                            {**house, 'name': 'From a mod', 'units': [{**truck, 'type': 'Mod-1'}]}]
    (tmp_path / 'three.json').write_text(json.dumps(content), encoding='utf-8')
    with desk.page.expect_file_chooser() as chooser:
        press(window, 'openFile')
    chooser.value.set_files(tmp_path / 'three.json')
    window.get_by_text(TEXTS['templates.added.one'].replace('{n}', '1')).wait_for()
    said = window.locator('.mg-template-said').inner_text()
    assert 'Spoilt' in said and 'From a mod' in said and 'Mod-1' in said and 'Truck' not in said
    assert window.locator('.mg-template').count() == 2


def test_a_device_that_keeps_nothing_says_so_for_a_template_from_a_file_too(desk, tmp_path):
    window = copy_of(desk, 'SA-8')
    with desk.page.expect_download() as download:
        press(window, 'export')
    file = json.loads(download.value.path().read_text(encoding='utf-8'))
    file['templates'][0]['name'] = 'Other'
    (tmp_path / 'other.json').write_text(json.dumps(file), encoding='utf-8')
    assert window.get_by_text(TEXTS['templates.notKept.title']).count() == 0
    desk.page.evaluate("() => { Storage.prototype.setItem = () => { throw new Error('full'); }; }")
    with desk.page.expect_file_chooser() as chooser:
        press(window, 'openFile')
    chooser.value.set_files(tmp_path / 'other.json')
    window.get_by_text(TEXTS['templates.notKept.title']).wait_for()


def test_a_whole_site_of_the_map_makes_a_template(desk):
    window = window_of(desk)
    window.get_by_role('radio', name='SA-6').click()
    site = place(desk, window)
    assert len(desk.groups()) > 1
    desk.page.locator('.mg-panel [name="group.toTemplate"]').click()
    window = desk.page.locator('.mg-window')
    assert len(plan(window)) == len(site)
    desk.page.keyboard.press('Escape')
    desk.page.keyboard.press('Delete')
    window.get_by_role('button', name=TEXTS['choose.wholeSite']).click()
    assert desk.groups() == []
    window = window_of(desk)
    press(window, 'family=own')
    again = place(desk, window)
    assert sorted(kind for kind, _, _ in again) == sorted(kind for kind, _, _ in site)
    near = lambda one: any(one[0] == kind and abs(one[1] - x) <= 1 and abs(one[2] - y) <= 1 for kind, x, y in again)
    dx, dy = again[0][1] - site[0][1], again[0][2] - site[0][2]
    assert all(near((kind, x + dx, y + dy)) for kind, x, y in site)


def test_the_list_narrows_as_one_types_and_the_field_keeps_the_hand(desk):
    window = window_of(desk)
    search = field(window, 'search')
    search.click()
    desk.page.keyboard.type('sa-8')
    names = window.locator('.mg-template b').all_inner_texts()
    assert names and search.evaluate('field => document.activeElement === field')
    everything = window.locator('.mg-template')
    search.fill('zzz')
    assert everything.count() == 0 and window.get_by_role('button', name=TEXTS['templates.place']).is_disabled()
    said = window.locator('.mg-template-list').inner_text()
    examples = re.findall(r'«\s(.+?)\s»', said)
    assert said.startswith(TEXTS['search.nothingAtAll']) and len(examples) == 3
    for word in [*examples, 'convoi']:
        search.fill(word)
        assert everything.count() > 0, word
    search.fill('')
    counts = {}
    for period in ('year', 'coldWar', 'modern'):
        press(window, f'period={period}')
        counts[period] = everything.count()
    assert all(counts.values()) and len(set(counts.values())) > 1


def test_a_template_that_is_deleted_leaves_the_hand(desk):
    window = copy_of(desk, 'SA-8')
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    desk.page.locator('.mg-tools [name="tool-template"]').click()
    press(window, 'delete')
    desk.page.locator('#ui-confirm').get_by_role('button', name=TEXTS['templates.delete'], exact=True).click()
    desk.page.keyboard.press('Escape')
    desk.tap(FIELD)
    assert desk.groups() == [] and window.is_visible()           # there is nothing to put: the window asks


def screens(page):
    """What the window shows, one after the other."""
    window = page.locator('.mg-window')
    yield 'ours'
    press(window, 'copy')
    yield 'mine'
    field(window, 'name').fill('Osa du col, à moi')
    field(window, 'name').press('Tab')
    window.locator('.mg-plan').press('ArrowUp')
    yield 'changed'
    press(window, 'new')
    yield 'empty'


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width', [360, 390, 1024, 1440])
def test_nothing_overflows_every_text_is_readable_and_a_finger_finds_its_place(open_page, width, language):
    texts = TEXTS if language == 'fr' else ENGLISH
    page, wrong = open_page(width, 844 if width < 768 else 900, language=language, touch=width < 1440), {}
    page.get_by_role('button', name=texts['start.blank.title']).click()
    page.locator('.mg-tool-row').get_by_role('radio', name=texts['tool.template'], exact=True).click()
    for screen in screens(page):
        found = page.evaluate(SMALL_TARGETS) if width < 1440 else []
        for theme in THEMES:
            set_theme(page, theme)
            found += page.evaluate(OVERFLOW) + page.evaluate(CONTRAST)
        for one in found:
            wrong.setdefault(re.sub(r'\s+', ' ', one), screen)
    assert not wrong, '\n'.join(f'{one}: first in {screen}' for one, screen in wrong.items())
