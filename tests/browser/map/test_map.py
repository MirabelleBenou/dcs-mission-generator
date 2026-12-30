"""What the map shows, and what the keyboard does on it."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from editor import FIELD, TEXTS, Editor, in_a_row

TOOLS = ('choose', 'unit', 'template', 'building', 'target', 'flight')


def only_the_map(page):
    """The panels have tests of their own."""
    page.add_style_tag(content='#mg { display: none !important; }')


def mode(editor, name):
    editor.page.locator(f'#tapmode [data-tap={name}]').click()


def test_what_is_chosen_never_folds(desk):
    group = in_a_row(desk, 4)[2]
    desk.choose('group', group)
    desk.look(FIELD, 11)
    assert desk.mark(f'group {group}').count() == 1 and desk.page.locator('.mg-mark[data-grip^=group]').count() == 2


def test_only_what_changed_is_drawn_again(desk):
    first, second = desk.put_tanks(count=1), desk.put_tanks((FIELD[0] + 1500, FIELD[1]), 1)
    desk.page.evaluate("document.querySelector('[data-grip=\"group %d\"]').firstChild.kept = true" % first)
    desk.drag(f'group {second}', (FIELD[0] + 1500, FIELD[1] + 900))
    desk.look((FIELD[0] + 200, FIELD[1]), 13)
    assert desk.page.evaluate("document.querySelector('[data-grip=\"group %d\"]').firstChild.kept" % first)


def test_in_read_mode_a_tap_says_what_it_is_and_moves_nothing(editor):
    group = editor.put_tanks()
    mode(editor, 'read')
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.tap_mark(f'group {group}')
    card = editor.page.locator('.mg-card-map')
    assert card.is_visible() and '4 × T-72B' in card.inner_text()
    before = editor.group(group)
    editor.drag(f'group {group}', (FIELD[0], FIELD[1] + 1200))
    assert editor.group(group) == before
    card.get_by_role('button', name=TEXTS['card.edit']).click()
    assert not card.is_visible() and editor.page.locator('.mg-tools').is_visible()


def test_the_card_leaves_its_place_to_the_ruler_and_to_the_pencil(editor):
    editor.put_tanks()
    card = editor.page.locator('.mg-card-map')
    for name, shown in (('read', True), ('ruler', False), ('read', True), ('draw', False)):
        mode(editor, name)
        assert card.is_visible() is shown, name


def test_a_message_never_covers_the_bar_of_the_ruler_nor_that_of_the_pencil(editor):
    for name, bar in (('ruler', '.rl-bar'), ('draw', '#dr-bar')):
        mode(editor, name)
        editor.page.locator('[data-tool=circle]').click() if name == 'draw' else None
        editor.tap(FIELD)                                         # the first circle says that it makes a layer
        editor.page.evaluate("RPMM.showToast('Fait', { type: 'ok' })")
        editor.page.wait_for_timeout(400)
        message, below = (editor.page.locator(at).bounding_box() for at in ('#toast', bar))
        assert message['y'] + message['height'] <= below['y'], name


def test_the_whole_mission_is_its_buildings_its_targets_and_its_routes_too(desk):
    away = [(FIELD[0] + 60000, FIELD[1]), (FIELD[0], FIELD[1] + 70000), (FIELD[0] - 40000, FIELD[1] + 50000)]
    places = [{'x': x, 'y': y} for x, y in away]
    desk.page.evaluate('missionGenerator.setTerrain(null)')
    desk.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0], 'y': FIELD[1]}, units=[{'type': 'T-72B'}],
             route=[{'pos': places[0]}])
    desk.ask('add_static', side='red', country='USSR', type='Warehouse', pos=places[1])
    desk.ask('add_target', kind='free', pos=places[2])
    desk.page.get_by_role('button', name=TEXTS['map.overview.mission']).click()
    left, top, right, bottom = desk.page.evaluate("""() => {
      const box = document.getElementById('map').getBoundingClientRect();
      return [box.left, box.top, box.right, box.bottom];
    }""")
    for place in [FIELD, *away]:
        x, y = desk.spot(place)
        assert left < x < right and top < y < bottom, place


@pytest.mark.parametrize('theme', THEMES)
def test_every_command_of_the_map_has_the_dress_of_the_theme_and_the_size_of_a_finger(desk, theme):
    set_theme(desk.page, theme)
    looks = desk.page.evaluate("""() => [...document.querySelectorAll('.rp-search-btn, .rp-full-btn, .mg-commands button')].map(e => {
      const { width, height, bottom, top, left } = e.getBoundingClientRect(), { backgroundColor, color } = getComputedStyle(e);
      return { look: `${backgroundColor} ${color}`, small: Math.min(width, height) < 43.5, top, bottom, left };
    })""")
    assert len(looks) == 6 and len({(one['look'], one['left']) for one in looks}) == 1 and not any(one['small'] for one in looks), looks
    assert all(above['bottom'] <= below['top'] for above, below in zip(looks, looks[1:])), looks


def test_the_display_menu_is_obeyed(desk):
    desk.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0], 'y': FIELD[1]}, units=[{'type': 'Osa 9A33 ln'}])
    threat = desk.page.locator('.mg-tag:has-text("SA-8 ·")')      # with its range: the name of the group can hold the system too
    assert threat.count() == 1
    mark = desk.page.locator('.mg-mark[data-grip^=group]')
    mark.click()
    symbol, look = mark.inner_html(), mark.get_attribute('class')
    desk.page.locator('#btn-display').click()
    desk.page.locator('.dsp-panel [data-ss=sil]').click()
    assert mark.inner_html() != symbol and mark.get_attribute('class') == look and 'mg-on' in look      # still in hand
    desk.page.locator('.dsp-panel [data-k=threats]').click()
    assert threat.count() == 0


@pytest.mark.parametrize('side,country,colour', [('blue', 'USA', '#1f5fa8'), ('red', 'USSR', '#b3261e')])
@pytest.mark.parametrize('width,height,finger', [(1440, 900, False), (390, 844, True)])
def test_a_flight_in_hand_shows_where_it_goes_round(open_page, side, country, colour, width, height, finger):
    editor = Editor(open_page(width, height, touch=finger), finger).start(terrain=False)      # the land of the tests is too small for it
    leg = [{'pos': {'x': FIELD[0], 'y': FIELD[1] + east}, 'altM': 6000, 'speedKmh': 700} for east in (40000, 70000)]
    flight = editor.ask('add_flight', side=side, country=country, type='F-4E-45MC', count=2, role='cap', player=False, start='air',
                        pos={'x': FIELD[0], 'y': FIELD[1] + 20000}, route=leg)['groupId']
    editor.ask('add_task', groupId=flight, index=1, task='orbit', params={'pattern': 'raceTrack', 'altM': 6000})
    editor.look((FIELD[0], FIELD[1] + 50000), 9)
    ovals = editor.page.locator('path.mg-orbit')
    assert ovals.count() == 0
    editor.choose('group', flight)
    assert ovals.count() == 1 and ovals.get_attribute('stroke') == colour
    box = ovals.bounding_box()
    assert box['width'] > box['height'] > 10                          # along the leg, which goes east
    mode(editor, 'read')
    assert ovals.count() == 1
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    assert ovals.count() == 0


def test_the_arrows_move_what_has_the_focus_and_a_press_is_one_step(desk):
    group = desk.put_tanks()
    before, page = desk.group(group), desk.page
    centre = page.evaluate('RPMM.map().getCenter().lat')
    desk.mark(f'group {group}').focus()
    page.keyboard.down('ArrowRight')
    page.keyboard.down('ArrowRight')
    page.keyboard.up('ArrowRight')
    after = desk.group(group)
    assert after['y'] > before['y'] + 100 and abs(after['x'] - before['x']) < 20
    assert page.evaluate('RPMM.map().getCenter().lat') == centre
    assert page.evaluate("document.activeElement.dataset.grip") == f'group {group}'      # and goes on from there
    desk.undo()
    assert desk.group(group) == before
    desk.mark('heading').focus()
    page.keyboard.press('ArrowRight')
    assert desk.group(group)['headingDeg'] == 5


def test_delete_and_escape(desk):
    group, page = desk.put_tanks(), desk.page
    desk.ask('add_waypoint', groupId=group, point={'pos': {'x': FIELD[0] + 1500, 'y': FIELD[1]}})
    desk.tap_mark('point 1')
    page.keyboard.press('Delete')
    assert len(desk.group(group)['route']) == 1
    page.keyboard.press('Delete')
    assert desk.groups() == []
    desk.tool('unit')
    page.keyboard.press('Escape')
    assert page.evaluate('missionGenerator.session.tool.get().name') == 'choose'


def test_a_group_can_be_placed_without_a_mouse(desk):
    desk.tool('unit')
    desk.page.locator('#map').focus()
    desk.page.keyboard.press('Enter')
    [group] = desk.groups()
    assert abs(group['x'] - FIELD[0]) < 40 and abs(group['y'] - FIELD[1]) < 40


def test_a_name_of_the_file_is_shown_as_text(desk):
    group = desk.put_tanks()
    desk.ask('set_group', groupId=group, name='<img src=x onerror=alert(1)>')
    assert desk.page.locator('.mg-tag').inner_text().startswith('<img') and desk.page.locator('#map img[src=x]').count() == 0


def test_a_mission_that_is_opened_is_in_sight_and_what_a_trigger_names_is_not_lost_by_surprise(open_page, small_miz):
    editor = Editor(open_page()).open(small_miz())
    page = editor.page
    assert page.locator('.mg-mark[data-grip^=group]').count() > 3
    mode(editor, 'wp')
    editor.choose('group', 4)
    editor.button('choose.delete').click()
    question = page.get_by_role('dialog').or_(page.get_by_role('alertdialog'))
    assert TEXTS['retarget.title.one'].replace('{flights}', 'Strike') in question.text_content()        # a flight attacks it
    page.keyboard.press('Escape')
    assert 4 in [group['id'] for group in editor.groups()]
    editor.button('choose.delete').click()
    question.get_by_role('button', name=TEXTS['retarget.leave.one'], exact=True).click()
    assert 4 not in [group['id'] for group in editor.groups()]


@pytest.mark.parametrize('width,height', [(360, 740), (768, 1024), (1024, 768), (1440, 900), (1920, 1080)])
@pytest.mark.parametrize('language', ['fr', 'en'])
def test_the_bar_holds_in_every_width(open_page, width, height, language):
    page = open_page(width, height, language=language, touch=width <= 1024)
    page.locator('.mg-card').nth(1).click()
    editor, wrong = Editor(page), {}
    only_the_map(page)
    editor.put_tanks()
    for index, name in enumerate(TOOLS):
        page.locator('.mg-tool-row button').nth(index).click()
        page.keyboard.press('Escape') if name == 'template' else None          # the window of the templates
        if name == 'choose':
            editor.choose('group', 1)
        found = page.evaluate(OVERFLOW) + (page.evaluate(SMALL_TARGETS) if width <= 1024 else [])
        if found:
            wrong[name] = found
    assert wrong == {}


@pytest.mark.parametrize('theme', THEMES)
def test_the_bar_and_the_card_can_be_read_in_every_theme(desk, theme):
    set_theme(desk.page, theme)
    only_the_map(desk.page)
    wrong = {}
    desk.put_tanks()
    for name in ('choose', 'unit', 'target', 'flight'):
        desk.tool(name)
        if name == 'choose':
            desk.choose('group', 1)
        if found := desk.page.evaluate(CONTRAST):
            wrong[name] = found
    desk.choose('group', 1)
    mode(desk, 'read')
    if found := desk.page.evaluate(CONTRAST):
        wrong['card'] = found
    assert wrong == {}
