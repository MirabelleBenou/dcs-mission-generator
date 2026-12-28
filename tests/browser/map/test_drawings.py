"""What is drawn by hand on the map belongs to the open mission."""
from editor import FIELD, TEXTS

DRAWN = "missionGenerator.store.state.meta.drawings.flatMap(layer => layer.items)"
ON_THE_MAP = "RPMM.layers().flatMap(layer => layer.items).length"


def draw_circle(editor, place=FIELD):
    editor.page.locator('#tapmode [data-tap=draw]').click()
    editor.page.locator('[data-tool=circle]').click()
    editor.tap(place)


def test_a_drawing_is_undone_and_done_again_like_the_rest(editor):
    page = editor.page
    draw_circle(editor)
    assert [item['type'] for item in page.evaluate(DRAWN)] == ['circle'] and page.evaluate(ON_THE_MAP) == 1
    page.get_by_role('button', name=TEXTS['undo.named'].replace('{action}', TEXTS['op.draw'])).click()
    assert page.evaluate(DRAWN) == [] and page.evaluate(ON_THE_MAP) == 0
    editor.redo()
    assert len(page.evaluate(DRAWN)) == 1 and page.evaluate(ON_THE_MAP) == 1


def test_a_drawing_goes_with_its_mission_and_comes_back_with_it(desk):
    page = desk.page
    draw_circle(desk)
    page.get_by_role('button', name=TEXTS['mission.close'], exact=True).click()
    page.wait_for_function('!missionGenerator.store')
    assert page.evaluate(ON_THE_MAP) == 0
    page.get_by_role('button', name=TEXTS['start.blank.title']).click()
    assert page.evaluate(ON_THE_MAP) == 0 and page.evaluate(DRAWN) == []
    page.get_by_role('button', name=TEXTS['mission.close'], exact=True).click()
    page.locator('.mg-kept-line .mg-card').first.click()
    page.wait_for_function('missionGenerator.store')
    assert page.evaluate(ON_THE_MAP) == 1 and page.evaluate('missionGenerator.store.canUndo') is False


def test_drawing_without_a_mission_starts_one_as_editing_does(open_page):
    page = open_page()
    page.locator('#tapmode [data-tap=draw]').click()
    assert page.evaluate('Boolean(missionGenerator.store)') and page.locator('.dr-bar').first.is_visible()


NAMED = """([north, east, name, source]) => {
  const { lat, lon } = RPMM.dcsToLl('Syria', north, east), { store } = missionGenerator;
  const items = [{ id: name, type: 'circle', name, lat, lon, radiusNm: 1, color: '#c02020', showName: true }];
  const layer = { id: name, name, visible: true, source: { kind: source, file: '' }, items };
  return store.run('set_drawings', { layers: [...store.state.meta.drawings, layer] }, 'op.draw').ok;
}"""
SPOTS = """places => places.map(([x, y]) => {
  const { lat, lon } = RPMM.dcsToLl('Syria', x, y), map = RPMM.map(), at = map.latLngToContainerPoint([lat, lon]), size = map.getSize();
  return at.x > 0 && at.y > 0 && at.x < size.x && at.y < size.y;
})"""


def overview(editor):
    editor.page.get_by_role('button', name=TEXTS['map.overview.mission'], exact=True).click()


def test_the_whole_mission_is_shown_with_what_the_players_will_see_of_its_drawings(editor):
    editor.put_tanks()
    mine, imported = (FIELD[0] + 6000, FIELD[1] - 5000), (FIELD[0] + 90000, FIELD[1] + 80000)
    assert editor.page.evaluate(NAMED, [*mine, 'Attente', 'drawn']) and editor.page.evaluate(NAMED, [*imported, 'Fond', 'combatflite'])
    overview(editor)
    assert editor.page.evaluate(SPOTS, [list(FIELD), list(mine), list(imported)]) == [True, True, False]
    editor.ask('show_drawings', layerId='Fond', to='all')                                 # it is now for the F10 map as well
    overview(editor)
    assert editor.page.evaluate(SPOTS, [list(FIELD), list(mine), list(imported)]) == [True, True, True]


def test_what_the_display_menu_hides_does_not_count(desk):
    desk.put_tanks()
    far = (FIELD[0] + 60000, FIELD[1])
    desk.page.evaluate(NAMED, [*far, 'Attente', 'drawn'])
    desk.page.locator('#btn-display').click()
    desk.page.locator('.dsp-panel [data-k=draw]').click()
    desk.page.keyboard.press('Escape')
    overview(desk)
    assert desk.page.evaluate(SPOTS, [list(FIELD), list(far)]) == [True, False]


def test_our_names_leave_those_of_the_drawings_to_be_read(desk):
    """The name of a group would stand on the right of its symbol: there is the name of a circle."""
    group = desk.put_tanks()
    desk.look(FIELD, 12)
    desk.page.evaluate('missionGenerator.session.selection.set(null)')
    desk.ask('set_objective', groupId=group)
    tag = desk.page.locator('#map .mg-tag > span').first
    before = tag.bounding_box()
    # where that place is: from the symbol, by the width of a kilometre on the screen
    (x, y), (_, far) = desk.spot(FIELD), (0, desk.spot((FIELD[0], FIELD[1] + 1000))[0])
    by_px = 1000 / (far - x)
    middle = (FIELD[0] - (before['y'] + before['height'] / 2 - y) * by_px, FIELD[1] + (before['x'] + before['width'] / 2 - x) * by_px)
    desk.page.evaluate(NAMED, [*middle, 'Attente', 'drawn'])
    desk.page.wait_for_function("document.querySelector('#map .cf-name')")
    name, after = desk.page.locator('#map .cf-name').first.bounding_box(), tag.bounding_box()
    assert after['x'] + after['width'] <= name['x'] or name['x'] + name['width'] <= after['x'] \
        or after['y'] + after['height'] <= name['y'] or name['y'] + name['height'] <= after['y']
