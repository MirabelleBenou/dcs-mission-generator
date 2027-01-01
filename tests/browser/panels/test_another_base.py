"""Another base for a flight, on the map: dragged onto an airfield, or « Base… » and a finger on it."""
import math
import re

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


def scene(online, width=1440, touch=False, height=844, **options):
    mission = online(width, height, touch=touch, **options).with_terrain()
    draw_together(mission)
    name, id = main_flight(mission)
    mission.edit()
    mission.select('group', id)
    now = mission.page.evaluate(ROUTE, id)
    fields = [field for field in mission.page.evaluate(FIELDS, [id, 'Mi-24P']) if field['id'] != now[0]['airbaseId']]
    return mission, Editor(mission.page, touch), name, id, now, fields


def read(mission, name):
    """An airfield as a sentence names it: what its code of DCS means, then the code; any other name as it is."""
    found = re.fullmatch(r'(HMed|H_med_orig_|HC|HI|HS|HL|HT|HStad)(\d+)', name)
    if not found:
        return name
    what = 'hospital' if found[1] in ('HMed', 'H_med_orig_') else 'heliport'
    return f"{mission.text(f'base.name.{what}')} {found[2]} ({name})"


def view(mission, *places):
    """All these places on the map, away from its edges, and from the tools that cover the bottom of a phone."""
    mission.page.evaluate("""places => {
      const at = places.map(([x, y]) => { const { lat, lon } = RPMM.dcsToLl('Syria', x, y); return [lat, lon]; }), map = RPMM.map();
      const { bottom } = map.getContainer().getBoundingClientRect(), tools = document.querySelector('.mg-tools')?.getBoundingClientRect();
      const under = tools?.height ? bottom - tools.top + 40 : 0;
      map.fitBounds(at, { animate: false, paddingTopLeft: [90, 150], paddingBottomRight: [90, Math.max(230, under)], maxZoom: 11 });
    }""", [list(place) for place in places])
    mission.page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')


def fit(fields, count=4):
    return next(field for field in fields if field['side'] != 'red' and field['free'] >= count)


def too_far(fields, now, count=4, engines_s=13 * 60):
    """The nearest base with these stands from where the flight, that waits for its hour on the ground, cannot be there in time."""
    start, first = now[0], now[1]
    flies_s = lambda place: math.dist((place['x'], place['y']), (first['x'], first['y'])) / first['speedKmh'] * 3.6
    return next(field for field in fields if field['side'] != 'red' and field['free'] >= count
                and flies_s(field) > first['etaS'] - start['etaS'] - engines_s + 60)


def ends(mission, id):
    route = mission.page.evaluate(ROUTE, id)
    return route[0]['airbaseId'], route[-1]['airbaseId']


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_a_flight_is_dragged_from_its_base_to_another_and_its_hours_follow(online, width, touch):
    mission, editor, name, id, now, fields = scene(online, width, touch)
    page, other = mission.page, too_far(fields, now)                  # its first point keeps its hour as long as it can leave sooner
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
    assert hint.inner_text() == mission.text('base.free.other', base=read(mission, other['name']), n=other['free'])
    assert page.locator('.mg-base .mg-yes').count() and ends(mission, id) == (other['id'], other['id'])
    editor.release()
    assert page.locator('.mg-base').count() == 0 and hint.is_hidden()
    assert editor.message().startswith(mission.text('base.done.both', name=name, base=read(mission, other['name'])))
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
    assert mission.text('base.enemy', base=read(mission, enemy['name'])) in bar.inner_text() and ends(mission, id)[0] == now[0]['airbaseId']
    press(page.locator('[name="pick.rather"]'))
    start, landing = ends(mission, id)
    assert start not in (now[0]['airbaseId'], enemy['id']) and landing == now[-1]['airbaseId']
    assert bar.count() == 0 and page.locator('.mg-base').count() == 0 and page.locator('.leaflet-container').is_visible()


# what sticks out of the map, or of the bar, and the modes of the map that the bar hides
ASTRAY = """() => {
  const bar = document.querySelector('.mg-pick'), box = bar.getBoundingClientRect(), found = [];
  const map = document.querySelector('.leaflet-container').getBoundingClientRect();
  for (const one of [bar, ...bar.querySelectorAll('p, button')]) {
    const { left, right, top, bottom, width } = one.getBoundingClientRect(), edge = one === bar ? map : box;
    if (!width) continue;
    if (left < edge.left - 1 || right > Math.min(edge.right, innerWidth) + 1 || top < edge.top - 1 || bottom > edge.bottom + 1
      || one.scrollWidth > one.clientWidth + 1) found.push(one.textContent);
    if (one.matches('[role=radio]') && one.getBoundingClientRect().height > 50) found.push('on several lines: ' + one.textContent);
  }
  for (const mode of document.querySelectorAll('#tapmode button')) {
    const { left, right, top, bottom, width } = mode.getBoundingClientRect();
    if (width && left < box.right && right > box.left && top < box.bottom && bottom > box.top) found.push('hidden: ' + mode.textContent);
  }
  return found;
}"""


@pytest.mark.parametrize('width, height, touch', [(1024, 768, True), (1440, 900, False), (390, 844, True)])
def test_the_bar_of_a_refused_base_stays_whole_and_another_tab_closes_it(online, width, height, touch):
    mission, editor, name, id, now, fields = scene(online, width, touch, height)
    page = mission.page
    press = lambda locator: locator.tap() if touch else locator.click()
    small = next((field for field in fields if field['side'] != 'red' and 0 < field['free'] < 4), None)
    assert small, 'no airfield is too small for this flight'
    press(mission.button('choose.base'))
    bar = page.locator('.mg-pick')
    assert page.evaluate(ASTRAY) == []
    view(mission, (small['x'], small['y']), (small['x'] + 4000, small['y'] + 4000))
    editor.tap((small['x'], small['y']))
    key = 'base.short.one' if small['free'] == 1 else 'base.short.other'
    assert mission.text(key, base=read(mission, small['name']), n=small['free'], count=4) in bar.inner_text()
    rather = page.locator('[name="pick.rather"]')
    assert rather.is_visible() and read(mission, small['name']) not in rather.inner_text() and small['name'] not in rather.inner_text()
    assert page.evaluate(ASTRAY) == [] and page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.tab('briefing')
    assert bar.count() == 0 and page.locator('.mg-base').count() == 0
    assert not page.evaluate('document.body.classList.contains("mg-picking")')
    mission.tab('mission' if width >= 1024 else 'map')
    mission.select('group', id)
    press(mission.button('choose.base'))
    press(bar.get_by_role('button', name=mission.text('pick.cancel')))
    assert bar.count() == 0 and ends(mission, id) == (now[0]['airbaseId'], now[-1]['airbaseId'])


def test_a_base_far_away_is_given_and_what_is_said_of_the_delay_goes_once_the_others_follow(online):
    mission, editor, name, id, now, fields = scene(online)
    page = mission.page
    far = next(field for field in reversed(fields) if field['side'] != 'red' and field['free'] >= 4)
    view(mission, (now[0]['x'], now[0]['y']), (far['x'], far['y']))
    mission.button('choose.base').click()
    view(mission, (now[0]['x'], now[0]['y']), (far['x'], far['y']))
    editor.tap((far['x'], far['y']))
    assert ends(mission, id) == (far['id'], far['id'])
    late = page.locator('#toast.show', has_text=mission.text('base.done.both', name=name, base=read(mission, far['name'])))
    late.wait_for()
    assert 'min plus tard' in late.text_content() and page.locator('.mg-time-line.mg-apart b').inner_text() == name
    before = page.evaluate(TEAM)[name]
    mission.field(f'timeline.follow.{id}').click()
    page.wait_for_function('() => !document.querySelector(".mg-apart")')
    assert page.locator('#toast.show', has_text=mission.text('base.done.both', name=name, base=read(mission, far['name']))).count() == 0
    assert page.evaluate(TEAM)[name] == before                          # the one that the others are set by stays where it is
    page.keyboard.press('Control+z')
    assert page.locator('.mg-apart b').inner_text() == name


def test_the_next_draw_says_that_the_flight_still_leaves_from_the_base_that_was_chosen(online):
    mission, editor, name, id, now, fields = scene(online)
    page, other = mission.page, fit(fields)
    mission.button('choose.base').click()
    view(mission, (now[0]['x'], now[0]['y']), (other['x'], other['y']))
    editor.tap((other['x'], other['y']))
    for _ in range(2):
        seed = page.evaluate('missionGenerator.store.state.meta.generator.order.seed')
        mission.select_nothing()
        mission.tab('mission')
        mission.button('order.again').click()
        page.wait_for_function('was => missionGenerator.store.state.meta.generator.order.seed !== was', arg=seed)
        assert ends(mission, id)[0] == other['id']
        spoken = read(mission, other['name'])                         # French elides before a vowel or a mute h
        of = ('d’' if spoken.startswith(('A', 'E', 'É', 'I', 'O', 'U', 'Hé', 'Hô')) else 'de ') + spoken
        page.locator('#toast.show', has_text=mission.text('order.keptBase', **{'name': name, 'from': of})).wait_for()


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
