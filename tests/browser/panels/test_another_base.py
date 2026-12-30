"""Another base for a flight, on the map: dragged onto an airfield, or « Base… » and a finger on it."""
import pytest

from checks import OVERFLOW, SMALL_TARGETS
from map.editor import SPOT, Editor
from test_live_hours import TEAM, main_flight
from user import draw_together

ROUTE = """id => missionGenerator.store.run('get_object', { ref: { kind: 'group', id }, parts: ['route', 'units'] }).object.route"""
# the airfields of this side or of nobody, with the stands that a type of aircraft finds free there, from the closest to a flight
FIELDS = """([id, type]) => {
  const { store } = missionGenerator, { x, y } = store.run('get_object', { ref: { kind: 'group', id } }).object;
  return store.run('list_airbases', { near: { x, y }, limit: 1000 }).airbases.map(base => ({ ...base,
    free: store.run('list_stands', { airbaseId: base.id, type, freeOnly: true }).stands.length }));
}"""


def scene(online, width=1440, touch=False, **options):
    mission = online(width, 844, touch=touch, **options).with_terrain()
    draw_together(mission)
    name, id = main_flight(mission)
    mission.edit()
    mission.select('group', id)
    now = mission.page.evaluate(ROUTE, id)
    fields = [field for field in mission.page.evaluate(FIELDS, [id, 'Mi-24P']) if field['id'] != now[0]['airbaseId']]
    return mission, Editor(mission.page, touch), name, id, now, fields


def view(mission, *places):
    """All these places on the map, away from its edges."""
    mission.page.evaluate("""places => {
      const at = places.map(([x, y]) => { const { lat, lon } = RPMM.dcsToLl('Syria', x, y); return [lat, lon]; });
      RPMM.map().fitBounds(at, { animate: false, padding: [90, 230], maxZoom: 11 });
    }""", [list(place) for place in places])
    mission.page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')


def fit(fields, count=4):
    return next(field for field in fields if field['side'] != 'red' and field['free'] >= count)


def ends(mission, id):
    route = mission.page.evaluate(ROUTE, id)
    return route[0]['airbaseId'], route[-1]['airbaseId']


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_a_flight_is_dragged_from_its_base_to_another_and_its_hours_follow(online, width, touch):
    mission, editor, name, id, now, fields = scene(online, width, touch)
    page, other = mission.page, fit(fields)
    old = now[0]['airbaseId']
    view(mission, (now[0]['x'], now[0]['y']), (other['x'], other['y']))
    grip = page.evaluate("""id => [...document.querySelectorAll('.mg-mark[data-grip]')].map(({ dataset }) => dataset.grip)
      .find(grip => [`group ${id}`, `whole ${id}`, `site ${id}`].includes(grip))""", id)
    page.evaluate('void (window.before = missionGenerator.store.state)')
    x, y = editor.hold(grip)
    to_x, to_y = editor.spot((other['x'], other['y']))
    editor.move((x + to_x) / 2, (y + to_y) / 2)
    editor.move(to_x + 6, to_y + 4)                                    # near enough: the base draws it in
    hint = page.locator('.mg-hint')
    assert hint.inner_text() == mission.text('base.free.other', base=other['name'], n=other['free'])
    assert page.locator('.mg-base .mg-yes').count() and ends(mission, id) == (other['id'], other['id'])
    editor.release()
    assert page.locator('.mg-base').count() == 0 and hint.is_hidden()
    assert editor.message().startswith(mission.text('base.done.both', name=name, base=other['name']))
    route = page.evaluate(ROUTE, id)
    assert route[1]['etaS'] != now[1]['etaS'] and route[1]['x'] == now[1]['x']
    page.locator('#toast button').click()                              # its former return, one touch away
    assert ends(mission, id) == (other['id'], old)
    if width >= 1024:
        editor.undo()
        editor.undo()
        assert page.evaluate('missionGenerator.store.state === before')


def test_between_two_bases_a_flight_is_where_it_was_and_escape_leaves_it_there(online):
    mission, editor, name, id, now, fields = scene(online)
    page, other = mission.page, fit(fields)
    view(mission, (now[0]['x'], now[0]['y']), (other['x'], other['y']))
    page.evaluate('void (window.before = missionGenerator.store.state)')
    grip = next(grip for grip in (f'group {id}', f'site {id}', f'whole {id}') if editor.mark(grip).count())
    (x, y), (to_x, to_y) = editor.hold(grip), editor.spot((other['x'], other['y']))
    editor.move(to_x, to_y)
    assert ends(mission, id)[0] == other['id']
    editor.move((x + to_x) / 2, (y + to_y) / 2)
    assert page.evaluate('missionGenerator.store.state === before')
    editor.move(to_x, to_y)
    page.keyboard.press('Escape')
    editor.release()
    assert page.evaluate('missionGenerator.store.state === before') and page.locator('.mg-base').count() == 0


@pytest.mark.parametrize('width, touch, language', [(1440, False, 'fr'), (390, True, 'fr'), (1440, False, 'en')])
def test_a_base_is_touched_on_the_map_and_one_that_is_full_proposes_another(online, width, touch, language):
    mission, editor, name, id, now, fields = scene(online, width, touch, language=language)
    page = mission.page
    press = lambda locator: locator.tap() if touch else locator.click()
    enemy = next(field for field in fields if field['side'] == 'red')
    press(mission.button('choose.base'))
    bar = page.locator('.mg-pick')
    assert bar.locator('p[role=status]').inner_text() == mission.text('base.pick.both.pad', name=name)
    assert page.locator('.mg-base .mg-yes').count() >= 2
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(bar.locator('[name="base.end=start"]'))                            # it leaves from there, and still comes back where it did
    assert bar.locator('p[role=status]').inner_text() == mission.text('base.pick.start.pad', name=name)
    view(mission, (enemy['x'], enemy['y']), (enemy['x'] + 4000, enemy['y'] + 4000))
    editor.tap((enemy['x'], enemy['y']))
    assert mission.text('base.enemy', base=enemy['name']) in bar.inner_text() and ends(mission, id)[0] == now[0]['airbaseId']
    press(page.locator('[name="pick.rather"]'))
    start, landing = ends(mission, id)
    assert start not in (now[0]['airbaseId'], enemy['id']) and landing == now[-1]['airbaseId']
    assert bar.count() == 0 and page.locator('.mg-base').count() == 0 and page.locator('.leaflet-container').is_visible()


def test_the_point_where_it_lands_goes_to_another_base_alone(online):
    mission, editor, name, id, now, fields = scene(online)
    page, other, last = mission.page, fit(fields), len(now) - 1
    page.evaluate('ref => missionGenerator.session.selection.set(ref)', {'kind': 'group', 'id': id, 'point': last})
    mission.button('choose.base.end').click()
    view(mission, (now[0]['x'], now[0]['y']), (other['x'], other['y']))
    editor.tap((other['x'], other['y']))
    assert ends(mission, id) == (now[0]['airbaseId'], other['id'])
    page.evaluate('ref => missionGenerator.session.selection.set(ref)', {'kind': 'group', 'id': id, 'point': last})
    view(mission, (now[0]['x'], now[0]['y']), (other['x'], other['y']))
    editor.drag(f'point {last}', (now[0]['x'], now[0]['y']))
    assert ends(mission, id) == (now[0]['airbaseId'], now[0]['airbaseId'])
