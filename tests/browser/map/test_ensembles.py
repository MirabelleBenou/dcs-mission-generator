"""Ensembles on the map: gathered in a circle, kept, shown before they are put, turned, and put elsewhere in one step."""
import json
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from editor import FIELD, SEA, TEXTS

SAID = '.mg-ensemble-said'
STORE = 'missionGenerator.store'
MANY = 'missionGenerator.session.many.get()'
GHOST = 'missionGenerator.session.tool.get().options.spot'
AWAY = (40900, 9300)                                  # a little to the east
SHORE = (40400, 2400)                                 # in the water, and the land is less than a kilometre away
VILLAGE = (37600, 3700)
# what the window of the templates keeps on the device
KEPT = "JSON.parse(localStorage.getItem('templates_v1') ?? '[]')"


def fill(editor, heading=None):
    """A little base: three groups, a pad with its trucks, a zone, a drawing and a flight over it."""
    for i, kind in enumerate(('T-72B', 'Ural-375')):
        editor.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0] + 200 * i, 'y': FIELD[1]},
                   units=[{'type': kind, 'count': 2}], name=f'Group {i}', headingDeg=heading or 0)
    editor.ask('add_static', side='red', country='USSR', type='FARP Tent', pos={'x': FIELD[0] + 60, 'y': FIELD[1] + 90}, name='Tent')
    editor.ask('add_zone', name='Gate', shape='circle', pos={'x': FIELD[0] + 80, 'y': FIELD[1] + 45}, radiusM=40)
    editor.page.evaluate("""([x, y]) => {
      const { lat, lon } = RPMM.dcsToLl('Syria', x, y), store = missionGenerator.store;
      const items = [{ id: 'a', type: 'circle', name: 'Stores', lat, lon, radiusNm: .01, color: '#c02020' }];
      store.run('set_drawings', { layers: [{ id: 'l', name: 'Mine', to: 'red', visible: true, source: { kind: 'drawn' }, items }] }, 'op');
    }""", [FIELD[0] + 80, FIELD[1] + 30])
    editor.ask('add_flight', side='red', country='USSR', type='Mi-24P', count=1, player=False, start='air',
               pos={'x': FIELD[0] + 100, 'y': FIELD[1]},
               route=[{'pos': {'x': FIELD[0] + 9000, 'y': FIELD[1]}, 'altM': 300, 'altRef': 'AGL', 'speedKmh': 200}])


def circle(editor, at=(FIELD[0] + 80, FIELD[1] + 20), zoom=15):
    """The circle that gathers, in the middle of the map."""
    editor.look(at, zoom)
    editor.button('choose.several').click()
    editor.button('ensemble.circle').click()


def keep(editor, name='Base'):
    """Keeps what is in hand, and takes it to put it elsewhere."""
    editor.button('ensemble.keep').click()
    window = editor.page.locator('.mg-window')
    window.locator('[name="ensemble.name"]').fill(name)
    window.locator('[name="ensemble.keep"]').click()
    editor.page.locator('#toast').get_by_text(TEXTS['ensemble.placeElsewhere']).click()


def widen(editor, metres):
    field = editor.page.locator('.mg-tools [name="ensemble.radius"]')
    field.fill(str(metres))
    field.press('Enter')


def says(editor):
    return editor.page.locator(SAID).inner_text()


def press(editor, name):
    editor.page.locator(f'.mg-tools [name="ensemble.{name}"]').click()


def standing(editor):
    """Each group by its name, with the places of its units."""
    return {group['name']: [(unit['x'], unit['y']) for unit in group['units']] for group in editor.groups()}


def test_what_a_circle_holds_is_kept_and_put_elsewhere_in_one_step(editor):
    fill(editor)
    circle(editor)
    bar = editor.page.locator('.mg-tools')
    assert bar.locator('.mg-tool-name').inner_text() == '3 groupes, 5 unités, 1 zone et 1 dessin'
    editor.button('ensemble.keep').click()
    window = editor.page.locator('.mg-window')
    left = window.locator('.mg-notice').inner_text()
    assert '1 vol' in left and 'déclencheurs' in left
    assert window.locator('.mg-plan [data-unit]').count() == 5
    window.locator('[name="ensemble.keep"]').click()
    editor.page.locator('#toast').get_by_text(TEXTS['ensemble.placeElsewhere']).click()
    before = standing(editor)
    editor.look(AWAY, 15)
    editor.tap(AWAY)
    editor.page.locator(SAID).wait_for()
    # it only shows: nothing of the mission has changed
    assert standing(editor) == before and editor.page.evaluate(f'{STORE}.state.meta.drawings.length') == 1
    spot = editor.page.evaluate(GHOST)
    press(editor, 'place')
    after = standing(editor)
    assert len(after) == len(before) + 3 and len(set(after)) == len(after)
    moved = {(round(a - c), round(b - d)) for name in ('Group 0', 'Group 1') for (a, b), (c, d) in zip(after[f'{name}-1'], before[name])}
    assert len(moved) == 1, 'each thing keeps its place beside the others'
    assert editor.page.evaluate(f'{STORE}.state.meta.drawings.length') == 2
    assert abs(spot['x'] - AWAY[0]) < 30 and abs(spot['y'] - AWAY[1]) < 30
    assert len(editor.page.evaluate(MANY)) == 3, 'what was put is in hand'
    editor.undo()
    assert standing(editor) == before and editor.page.evaluate(f'{STORE}.state.meta.drawings.length') == 1


def test_the_circle_slides_and_widens(editor):
    fill(editor)
    circle(editor, zoom=14)
    now = 'missionGenerator.session.tool.get().options.circle'
    editor.drag('circle', (FIELD[0] + 80, FIELD[1] + 20))             # it comes in the middle of what the bar leaves of the map
    widen(editor, 600)
    editor.look((FIELD[0] + 80, FIELD[1] + 20), 14)
    first = editor.page.evaluate(now)
    assert first['radiusM'] == 600 and len(editor.page.evaluate(MANY)) == 4
    x, y = editor.hold('circle-edge')
    for i in range(1, 5):
        editor.move(x - 4 * i, y)
    editor.release()
    smaller = editor.page.evaluate(now)
    assert 400 <= smaller['radiusM'] < 600 and (smaller['x'], smaller['y']) == (first['x'], first['y'])
    far = (FIELD[0] + 80, FIELD[1] + 1000)
    editor.drag('circle', far)
    after = editor.page.evaluate(now)
    assert after['radiusM'] == smaller['radiusM'] and abs(after['y'] - far[1]) < 50
    assert editor.page.evaluate(MANY) == []
    widen(editor, 1500)
    assert len(editor.page.evaluate(MANY)) == 4, 'the flight is in the circle too'
    # the circle goes, and what it took stays in hand
    editor.page.evaluate("document.querySelector('.mg-tools [name=\"choose-circle\"]').click()")
    assert editor.page.evaluate(now) is None and len(editor.page.evaluate(MANY)) == 4


def test_it_turns_by_its_handle_and_by_a_number_and_slides_by_its_middle(editor):
    fill(editor)
    circle(editor)
    keep(editor)
    editor.look(AWAY, 15)
    editor.tap(AWAY)
    assert editor.page.evaluate(GHOST)['headingDeg'] == 0, 'as it was on the map that it comes from'
    spot = editor.page.evaluate(GHOST)
    editor.drag('ghost-turn', (spot['x'], spot['y'] + 300))
    assert abs(editor.page.evaluate(GHOST)['headingDeg'] - 90) <= 5
    field = editor.page.locator('.mg-tools [name="ensemble.heading"]')
    field.fill('180')
    field.press('Enter')
    assert editor.page.evaluate(GHOST)['headingDeg'] == 180
    there = (spot['x'] + 60, spot['y'] - 150)
    editor.drag('ghost', there)
    now = editor.page.evaluate(GHOST)
    assert now['headingDeg'] == 180 and abs(now['x'] - there[0]) < 15 and abs(now['y'] - there[1]) < 15
    assert says(editor)
    press(editor, 'cancel')
    assert editor.page.evaluate(GHOST) is None and editor.page.locator('.mg-mark[data-grip="ghost"]').count() == 0
    assert len(standing(editor)) == 4


def test_a_place_that_does_not_do_is_said_and_another_is_offered(editor):
    fill(editor)
    circle(editor)
    keep(editor)
    editor.look(SHORE, 14)
    editor.tap(SHORE)
    assert 'dans l’eau' in says(editor)
    before = editor.page.evaluate(GHOST)
    press(editor, 'elsewhere')
    editor.page.locator(f'{SAID}:not(.mg-wrong)').wait_for()
    after = editor.page.evaluate(GHOST)
    assert after != before and len(standing(editor)) == 4, 'the other place is shown, and nothing is put'
    press(editor, 'place')
    assert len(standing(editor)) == 7


def test_when_nothing_around_takes_it_that_is_said_and_it_stays_where_it_was_shown(desk):
    fill(desk)
    circle(desk)
    keep(desk)
    desk.look(SEA, 14)
    desk.tap(SEA)
    before = desk.page.evaluate(GHOST)
    press(desk, 'elsewhere')
    assert desk.message() == TEXTS['ensemble.noRoom'] and desk.page.evaluate(GHOST) == before


def test_it_goes_as_it_is_in_a_village_when_one_wants_it_and_never_into_the_water(desk):
    fill(desk)
    circle(desk)
    keep(desk)
    desk.look(SEA, 14)
    desk.tap(SEA)
    put = desk.page.locator('.mg-tools [name="ensemble.place"]')
    assert put.inner_text() == TEXTS['ensemble.placeAsIs'] and put.is_disabled()
    assert TEXTS['check.BAD_GROUND.water'].split('{type}')[1] in says(desk)
    desk.look((VILLAGE[0] + 600, VILLAGE[1] + 600), 14)          # not where the last tap was, which would be a second tap on it
    desk.tap(VILLAGE)
    assert put.inner_text() == TEXTS['ensemble.placeAsIs'] and put.is_enabled()
    press(desk, 'place')
    assert len(standing(desk)) == 7
    assert 'BAD_GROUND' in [check['code'] for check in desk.ask('check_mission')['findings']]


def test_groups_taken_one_by_one_are_kept_too_with_or_without_what_is_among_them(desk):
    fill(desk)
    desk.button('choose.several').click()
    desk.page.evaluate("""missionGenerator.session.many.set(
      missionGenerator.store.run('list_objects', { kind: 'group', limit: 50 }, 'x').items.map(({ id }) => id))""")
    desk.button('ensemble.keep').click()
    window = desk.page.locator('.mg-window')
    total = window.locator('.mg-ensemble-sum')
    assert total.inner_text() == '3 groupes, 5 unités, 1 zone et 1 dessin'
    window.locator('[name="ensemble.zones"]').uncheck(force=True)
    window.locator('[name="ensemble.drawings"]').uncheck(force=True)
    assert total.inner_text() == '3 groupes et 5 unités'
    window.locator('[name="ensemble.name"]').fill(' ')
    window.locator('[name="ensemble.name"]').press('Enter')
    assert window.get_by_text(TEXTS['ensemble.name.empty']).is_visible()
    window.locator('[name="ensemble.name"]').fill('Three')
    window.locator('[name="ensemble.keep"]').click()
    [kept] = desk.page.evaluate(KEPT)
    assert kept['name'] == 'Three' and len(kept['groups']) == 3 and kept['zones'] == kept['drawings'] == []


def own(editor):
    """The window of the templates, on those of the user."""
    editor.tool('template')
    window = editor.page.locator('.mg-window')
    if not window.is_visible():
        editor.page.locator('.mg-tools [name="tool-template"]').click()
    window.locator('[name="templates.family=own"]').click()
    return window


def test_one_goes_out_in_a_file_and_comes_back_beside_the_templates(desk, tmp_path):
    fill(desk)
    circle(desk)
    keep(desk, 'Ma base')
    [before] = desk.page.evaluate(KEPT)
    window = own(desk)
    assert window.get_by_role('radio', name='Ma base').count() == 1 and window.locator('.mg-plan [data-unit]').count() == 5
    with desk.page.expect_download() as download:
        window.locator('[name="templates.export"]').click()
    assert download.value.suggested_filename == 'Ma base.json'
    content = json.loads(download.value.path().read_text(encoding='utf-8'))
    assert content['format'] == 'dcs-mission-generator-templates-v2'
    window.locator('[name="templates.delete"]').click()
    desk.page.locator('#ui-confirm').get_by_role('button', name=TEXTS['templates.delete'], exact=True).click()
    window.get_by_text(TEXTS['templates.own.none']).wait_for()
    # with it, a template of the file of before, and an ensemble that somebody spoilt
    old = {'id': 'own-old', 'name': 'Ancien', 'from': None, 'role': None, 'level': 'normal', 'alarm': 2, 'dispersalS': 0, 'moving': False,
           'units': [{'type': 'T-55', 'part': 'site', 'ahead': 0, 'right': 0, 'headingDeg': 0}]}
    content['templates'] += [old, {**before, 'name': 'Spoilt', 'groups': [{**before['groups'][0], 'script': 'x'}]}]
    (tmp_path / 'three.json').write_text(json.dumps(content), encoding='utf-8')
    with desk.page.expect_file_chooser() as chooser:
        window.locator('[name="templates.openFile"]').click()
    chooser.value.set_files(tmp_path / 'three.json')
    window.get_by_text(TEXTS['templates.added.other'].replace('{n}', '2')).wait_for()
    assert 'Spoilt' in window.locator('.mg-template-said').inner_text()
    names = {one['name']: one for one in desk.page.evaluate(KEPT)}
    assert set(names) == {'Ma base', 'Ancien'}
    assert {**names['Ma base'], 'id': ''} == {**before, 'id': ''}
    # a file of the first format alone
    (tmp_path / 'old.json').write_text(json.dumps({'format': 'dcs-mission-generator-templates-v1',
                                                   'templates': [{**old, 'name': 'Plus ancien'}]}), encoding='utf-8')
    with desk.page.expect_file_chooser() as chooser:
        window.locator('[name="templates.openFile"]').click()
    chooser.value.set_files(tmp_path / 'old.json')
    window.get_by_role('radio', name='Plus ancien').wait_for()


def test_it_can_be_named_again_and_copied(desk):
    fill(desk)
    circle(desk)
    keep(desk)
    window = own(desk)
    window.locator('[name="templates.name"]').fill('Autre nom')
    window.locator('[name="templates.name"]').press('Enter')
    window.get_by_role('radio', name='Autre nom').wait_for()
    window.locator('[name="templates.duplicate"]').click()
    assert sorted(one['name'] for one in desk.page.evaluate(KEPT)) == ['Autre nom', 'Autre nom-1']


def test_ours_are_beside_the_templates_and_follow_the_side_and_the_year(editor):
    editor.tool('template')
    window = editor.page.locator('.mg-window')
    for family, side in (('east', 'red'), ('nato', 'blue')):
        window.locator(f'[name="templates.family={family}"]').click()
        window.locator('[name="templates.role.ensemble"]').click()
        ours = window.locator('.mg-template')
        assert ours.count() == 6, family
        ours.first.click()
        assert re.search(r'\d+ groupes et \d+ unités', window.locator('.mg-template-detail').inner_text())
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    editor.look(AWAY, 14)
    editor.tap(AWAY)
    assert editor.page.locator(SAID).count() == 1
    # the country follows the side at once
    country = editor.page.locator('.mg-tools [name="ensemble.country"]')
    blue = country.input_value()
    for side, there in (('red', lambda value: value != blue), ('blue', lambda value: value == blue)):
        editor.page.locator('.mg-tools').get_by_role('radio', name=TEXTS[f'side.{side}']).click()
        assert there(country.input_value()), side
    press(editor, 'place')
    groups = editor.groups()
    assert {group['side'] for group in groups} == {'blue'} and len(groups) > 10
    assert any(unit['type'] == 'FARP' for group in groups for unit in group['units'])


@pytest.mark.parametrize('width, height', [(390, 844), (800, 1090), (1280, 650)])
def test_nothing_is_cut_and_everything_can_be_touched(open_page, width, height):
    from editor import Editor
    editor = Editor(open_page(width, height, touch=True), True).start()
    page, wrong = editor.page, {}

    def look(name):
        if found := page.evaluate(OVERFLOW) + page.evaluate(SMALL_TARGETS):
            wrong[name] = found
    fill(editor)
    circle(editor)
    look('circle')
    editor.button('ensemble.keep').click()
    look('keep')
    page.keyboard.press('Escape')
    keep(editor)
    look('in hand')
    editor.look(SEA, 14)
    editor.tap(SEA)
    look('badly placed')
    for grip in ('ghost', 'ghost-turn'):
        box = editor.mark(grip).bounding_box()
        assert min(box['width'], box['height']) >= 44, grip
    assert wrong == {}


@pytest.mark.parametrize('theme', THEMES)
def test_it_can_be_read_in_every_theme(desk, theme):
    set_theme(desk.page, theme)
    fill(desk)
    circle(desk)
    assert desk.page.evaluate(CONTRAST) == []
    keep(desk)
    desk.look(SEA, 14)
    desk.tap(SEA)
    assert desk.page.evaluate(CONTRAST) == []
