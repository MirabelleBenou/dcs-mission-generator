"""The ground profile of the Route Planner, with our routes: for a mouse and for a finger, with the relief of DCS and without it."""
import json
import re
import struct
import zlib

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from common import ROOT
from editor import FIELD, TEXTS, Editor

NORTH_EAST = (FIELD[0] + 1500, FIELD[1] + 4000)
END = (FIELD[0] - 1000, FIELD[1] + 7000)
GROUND_M = 640                                                    # what the relief of the tests says, everywhere
ANY_ORIGIN = {'Access-Control-Allow-Origin': '*'}


def flight(editor, alt=600, **more):
    return editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='air',
                      pos={'x': FIELD[0], 'y': FIELD[1]}, route=[{'pos': {'x': x, 'y': y}, 'altM': alt, 'altRef': 'MSL'}
                                                                 for x, y in (NORTH_EAST, END)], **more)['groupId']


def toggle(editor, *names):
    editor.page.locator('#btn-display').click()
    for name in names:
        editor.page.locator(f'#dsp-panel [data-k={name}]').click()
    editor.page.keyboard.press('Escape')


class Profile:
    def __init__(self, editor):
        self.page, self.box = editor.page, editor.page.locator('#rp-prof')

    def of(self, name):
        """Waits for the ground under the route of this group."""
        self.page.wait_for_function("""name => document.querySelector('#rp-prof .prof-t')?.textContent.includes(name)
          && document.querySelector('#rp-prof .prof-edge')?.getAttribute('d')""", arg=name)
        return self

    def drawn(self, part):
        return self.box.locator(f'.prof-{part}').first.get_attribute('d' if part == 'edge' else 'points')

    def legend(self):
        return self.box.locator('.prof-leg').inner_text()


def chosen(editor, group):
    editor.choose('group', group)
    toggle(editor, 'profile')
    return Profile(editor).of('')


def test_it_follows_the_point_that_is_dragged_and_comes_back_with_undo(editor):
    group = flight(editor)
    editor.look((NORTH_EAST[0] - 1000, NORTH_EAST[1]), 12)       # on a phone, the profile and the bar take the bottom of the map
    profile = chosen(editor, group)
    before, line = profile.drawn('edge'), profile.drawn('line')
    x, y = editor.hold('point 1')
    for i in range(1, 5):
        editor.move(x + 12 * i, y - 9 * i)
    editor.page.wait_for_function("old => document.querySelector('#rp-prof .prof-edge')?.getAttribute('d') !== old", arg=before)
    editor.release()                                             # it had changed already, under the hand
    editor.page.evaluate('missionGenerator.store.undo()')
    editor.page.wait_for_function("old => document.querySelector('#rp-prof .prof-edge')?.getAttribute('d') === old", arg=before)
    assert profile.drawn('line') == line


def test_an_altitude_shows_at_once_and_the_ground_stays(editor):
    group = flight(editor)
    profile = chosen(editor, group)
    ground, line = profile.drawn('edge'), profile.drawn('line')
    editor.ask('set_waypoint', groupId=group, index=1, altM=700, altRef='MSL')
    editor.page.evaluate('new Promise(done => requestAnimationFrame(done))')
    assert profile.drawn('line') != line and len(profile.drawn('line').split()) == 3
    editor.page.evaluate('missionGenerator.store.undo()')
    editor.page.evaluate('new Promise(done => requestAnimationFrame(done))')
    assert (profile.drawn('edge'), profile.drawn('line')) == (ground, line)


def test_whose_route_it_is(editor):
    toggle(editor, 'profile')
    empty = editor.page.locator('#rp-prof .prof-empty')
    assert empty.text_content() == TEXTS['profile.empty']
    tanks = editor.put_tanks((FIELD[0], FIELD[1] - 900))
    assert empty.is_visible()                                    # they do not move
    pilots = flight(editor, name='Uzi')
    profile = Profile(editor).of('Uzi')                           # a flight of players, though nobody chose it
    convoy = editor.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0], 'y': FIELD[1]}, units=[{'type': 'Ural-375'}],
                        route=[{'pos': {'x': FIELD[0] + 1500, 'y': FIELD[1]}}])['groupId']
    editor.choose('group', convoy)
    editor.page.wait_for_function("document.querySelector('#rp-prof.mg-prof-rolls .prof-edge') !== null")
    line = lambda: editor.page.locator('#rp-prof .prof-line').evaluate('line => getComputedStyle(line).display')
    assert line() == 'none' and editor.page.locator('#rp-prof .prof-safe').count() == 0
    editor.choose('group', tanks)
    profile.of('Uzi')
    editor.choose('group', pilots)
    assert line() != 'none'


def test_the_bar_stands_above_it_and_the_map_beside(editor):
    chosen(editor, flight(editor))
    boxes = lambda: [editor.page.locator(at).bounding_box() for at in ('#map', '.mg-tools', '#rp-prof')]
    for _ in ('open', 'folded'):
        ground, bar, profile = boxes()
        assert bar['y'] + bar['height'] <= profile['y'] and abs(ground['y'] + ground['height'] - profile['y']) <= 1
        assert bar['y'] - ground['y'] > 100                      # there is a map left to touch
        editor.page.locator('#rp-prof .prof-fb').click()
    if editor.finger:
        assert editor.page.evaluate(SMALL_TARGETS) == [] and editor.page.locator('#rp-prof .prof-fb').bounding_box()['height'] >= 43.5
    toggle(editor, 'profile')
    ground, bar, _ = [editor.page.locator(at).bounding_box() for at in ('#map', '.mg-tools', '.mapwrap')]
    assert editor.page.locator('#rp-prof').count() == 0 and bar['y'] + bar['height'] > ground['y'] + ground['height'] - 20


def test_a_flight_that_starts_on_the_ground_leaves_from_it(editor):
    group = editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='groundCold',
                       pos={'x': FIELD[0], 'y': FIELD[1]}, route=[{'pos': {'x': NORTH_EAST[0], 'y': NORTH_EAST[1]}, 'altM': 600,
                                                                  'altRef': 'MSL'}])['groupId']
    profile = chosen(editor, group)
    first = lambda text: float(re.match(r'M?[\d.]+[, ]([\d.]+)', text)[1])
    assert abs(first(profile.drawn('line')) - first(profile.drawn('edge'))) < 1.5


def test_a_height_above_the_ground_goes_over_the_relief(editor):
    group = editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='air',
                       pos={'x': FIELD[0], 'y': FIELD[1]}, route=[{'pos': {'x': x, 'y': y}} for x, y in (NORTH_EAST, END)])['groupId']
    for index in range(3):
        editor.ask('set_waypoint', groupId=group, index=index, altM=80, altRef='AGL')
    profile = chosen(editor, group)
    pairs = lambda text: [tuple(map(float, pair)) for pair in re.findall(r'(-?[\d.]+)[, ](-?[\d.]+)', text)]
    line, ground = pairs(profile.drawn('line')), pairs(profile.drawn('edge'))
    above = [min(ground, key=lambda spot: abs(spot[0] - x))[1] - y for x, y in line]
    assert len(line) > 50 and max(above) - min(above) < 4, 'the same height all the way'
    assert len({round(y) for _, y in ground}) > 3, 'over a ground that goes up and down'


def boxes(editor, *wanted):
    return [editor.page.locator(at).bounding_box() for at in wanted]


def test_the_card_of_the_read_mode_stands_above_it_and_scrolls_when_there_is_little_room(editor):
    group = flight(editor, meta={'why': [{'code': 'ROUTE', 'params': {'lengthM': 20000, 'minutes': i}} for i in range(12)]})
    editor.look(FIELD, 12)
    chosen(editor, group)
    editor.page.locator('#tapmode [data-tap=read]').click()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.tap_mark(f'group {group}')
    card, close = editor.page.locator('.mg-card-map'), editor.page.locator('.mg-card-map header button')
    card.wait_for()
    assert card.locator('.mg-why li').count() == 12
    for _ in ('open', 'folded'):
        ground, bar, own, profile = boxes(editor, '#map', '#tapmode', '.mg-card-map', '#rp-prof')
        assert own['y'] + own['height'] <= profile['y'], 'nothing of the profile is under it'
        assert own['y'] >= bar['y'] + bar['height'] or own['x'] + own['width'] <= bar['x'], 'nor of the modes'
        reasons = card.locator('.mg-why')
        assert reasons.evaluate('list => { list.scrollTop = 9999; return list.scrollTop > 0 || list.scrollHeight === list.clientHeight; }')
        assert close.is_visible() and all(button.bounding_box()['y'] + 43 < profile['y'] for button in card.locator('button').all())
        editor.page.locator('#rp-prof .prof-fb').click()
    toggle(editor, 'profile')
    ground, own = boxes(editor, '#map', '.mg-card-map')
    assert abs(ground['y'] + ground['height'] - own['y'] - own['height'] - 12) <= 1                   # back at the bottom of the map


def test_a_hand_on_it_reads_the_ground_and_shows_the_place_on_the_map(editor):
    profile = chosen(editor, flight(editor))
    box = profile.box.locator('.prof-g').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    editor.press(x, y)
    editor.move(x + 30, y)
    said, dot = profile.box.locator('.prof-bub').inner_text(), editor.page.locator('.rp-prof-dot')
    assert re.search(r'km .*sol .*\d m', said) and dot.count() == 1
    place = dot.bounding_box()
    editor.move(x + 60, y)
    assert dot.bounding_box() != place and profile.box.locator('.prof-bub').inner_text() != said
    editor.release()


def test_the_top_of_the_graph_is_set_and_is_automatic_again_for_another_flight(desk):
    first, second = flight(desk), flight(desk, name='Uzi')
    profile = chosen(desk, first)
    auto = profile.box.locator('.prof-sla')
    profile.box.locator('.prof-sli').evaluate("e => { e.value = e.max; e.dispatchEvent(new Event('input', { bubbles: true })); }")
    assert auto.get_attribute('aria-pressed') == 'false'
    desk.choose('group', second)
    profile.of('Uzi')
    desk.page.wait_for_function("document.querySelector('#rp-prof .prof-sla').getAttribute('aria-pressed') === 'true'")


def test_it_speaks_the_units_of_the_menu(desk):
    profile = chosen(desk, flight(desk))
    axis = lambda: ' '.join(profile.box.locator('.prof-ax').all_text_contents())
    assert ' m' in axis() and ' km' in axis()
    desk.page.locator('#btn-display').click()
    for unit in ('nm', 'ft'):
        desk.page.locator(f'#dsp-panel [data-un={unit}]').click()
    assert ' ft' in axis() and ' NM' in axis()


def test_the_route_planner_keeps_nothing_of_it(desk):
    chosen(desk, flight(desk))
    assert desk.page.evaluate('RPMM.state().points.length') == 0
    desk.page.evaluate('RPMM.map().panBy([200, 0], { animate: false })')
    toggle(desk, 'grid')                                          # it writes all that it keeps
    kept = desk.page.evaluate("['route_state_v1', 'route_set_v1'].map(name => localStorage.getItem(name))")
    assert all(kept) and not any(re.search(r'"points":\[\{', value) for value in kept)


def test_its_words_are_readable_in_the_eight_themes(desk):
    profile, wrong = chosen(desk, flight(desk)), {}
    profile.box.locator('.prof-g').hover()
    for theme in THEMES:
        set_theme(desk.page, theme)
        wrong[theme] = [found for found in desk.page.evaluate(CONTRAST) + desk.page.evaluate(OVERFLOW) if 'prof' in found]
    assert not any(wrong.values()), wrong


# ---- with a network that has the relief of DCS

def png(red, green, blue):
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = (b'\0' + bytes([red, green, blue, 255]) * 256) * 256
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 256, 256, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) \
        + chunk(b'IEND', b'')


STEPS = (GROUND_M + 10000) * 10
RELIEF = {'format': 'dcs-relief-tiles-v1', 'theatre': 'Syria', 'tileSize': 256, 'minZoom': 6, 'maxNativeZoom': 11,
          'bounds': [[31.0, 32.1], [38.25, 41.15]], 'layers': {
              'hillshade': {'path': 'hillshade/{z}/{x}/{y}.png'},
              'elevation': {'path': 'elevation/{z}/{x}/{y}.png', 'encoding': 'terrain-rgb', 'base_m': -10000, 'step_m': 0.1}}}
TILE = png(STEPS >> 16, STEPS >> 8 & 255, STEPS & 255)


@pytest.fixture
def with_relief(browser):
    """with_relief(width, height, finger): the page, on a network that has the relief and nothing else; `is_there`: or not even that."""
    has = {'relief': True}

    def answer(route):
        if not has['relief']:
            return route.fulfill(status=404, headers=ANY_ORIGIN)
        if route.request.url.split('?')[0].endswith('relief.json'):
            return route.fulfill(status=200, headers=ANY_ORIGIN, body=json.dumps(RELIEF), content_type='application/json')
        if '/elevation/' in route.request.url:
            return route.fulfill(status=200, headers=ANY_ORIGIN, body=TILE, content_type='image/png')
        return route.fulfill(status=204, headers=ANY_ORIGIN)
    contexts = []

    def run(width=1440, height=900, finger=False, is_there=True):
        has['relief'] = is_there
        context = browser.new_context(viewport={'width': width, 'height': height}, locale='fr', has_touch=finger, is_mobile=finger)
        contexts.append(context)
        context.set_default_timeout(15000)
        context.route(re.compile('^https?://'), answer)
        page = context.new_page()
        page.goto((ROOT / 'dist' / 'dcs_mission_generator.html').as_uri())
        page.wait_for_function('window.missionGenerator')
        return Editor(page, finger).start()
    yield run
    for context in contexts:
        context.close()


@pytest.fixture
def online(with_relief):
    return with_relief()


@pytest.mark.parametrize('is_there', [True, False])
@pytest.mark.parametrize('width, height, finger', [(1440, 900, False), (1024, 768, True), (390, 844, True), (360, 740, True)])
def test_its_legend_is_whole_at_every_width(with_relief, width, height, finger, is_there):
    editor = with_relief(width, height, finger, is_there)
    group = flight(editor, alt=GROUND_M + 300)
    editor.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0], 'y': FIELD[1] + 1500}, units=[{'type': 'Osa 9A33 ln'}])
    legend = chosen(editor, group).box.locator('.prof-leg')
    editor.page.locator('#rp-prof .prof-zone').first.wait_for(state='attached')             # it speaks of the threats as well
    said, whole, short = legend.inner_text(), legend.get_attribute('title'), TEXTS['profile.legend']
    assert legend.evaluate('line => line.scrollWidth <= line.clientWidth') and len(said.split(' · ')) == (4 if is_there else 5), said
    assert (TEXTS['profile.coarse'] in (whole or said)) != is_there
    if finger:                                                   # fewer words, and all of them for who asks
        assert said.endswith(short) and len(whole) > len(said)
    else:
        assert not said.endswith(short) and whole is None


def test_the_relief_of_dcs_comes_first_and_ours_says_that_it_is_rough(online, desk):
    for editor, is_rough in ((online, False), (desk, True)):
        profile = chosen(editor, flight(editor))
        assert (TEXTS['profile.coarse'] in profile.legend()) == is_rough
    box = online.page.locator('#rp-prof .prof-g').bounding_box()
    online.page.mouse.move(box['x'] + 300, box['y'] + 80)
    assert f'{GROUND_M} m' in online.page.locator('#rp-prof .prof-bub').inner_text()


def test_what_fires_on_the_flight_is_there_as_long_as_the_menu_shows_the_threats(online):
    pilots = flight(online, alt=GROUND_M + 300)
    zones = online.page.locator('#rp-prof .prof-zone')
    site = lambda side, country, y: online.ask('add_group', side=side, country=country, pos={'x': FIELD[0], 'y': FIELD[1] + y},
                                               units=[{'type': 'Osa 9A33 ln'}])['groupId']
    site('blue', 'CJTF Blue', 800)
    chosen(online, pilots)
    red = site('red', 'USSR', 1500)
    zones.first.wait_for(state='attached')
    assert zones.count() == 1 and online.page.locator('#rp-prof .prof-seen').count() == 1
    assert online.page.locator('#rp-prof .prof-zname').text_content() == 'SA-8'
    toggle(online, 'threats')
    online.page.wait_for_function("document.querySelector('#rp-prof .prof-zone') === null")
    toggle(online, 'threats')
    zones.first.wait_for(state='attached')
    online.ask('delete_objects', refs=[{'kind': 'group', 'id': red}])
    online.page.wait_for_function("document.querySelector('#rp-prof .prof-zone') === null")


def test_the_names_of_threats_that_stand_together_are_not_written_one_on_the_other(online):
    pilots = flight(online, alt=GROUND_M + 300)
    for i, type in enumerate(('Osa 9A33 ln', 'Strela-1 9P31', 'ZSU-23-4 Shilka')):
        online.ask('add_group', side='red', country='USSR', pos={'x': NORTH_EAST[0], 'y': NORTH_EAST[1] + 40 * i}, units=[{'type': type}])
    chosen(online, pilots)
    online.page.wait_for_function("document.querySelectorAll('#rp-prof .prof-zname').length === 3")
    texts = online.page.locator('#rp-prof :is(.prof-zname, .prof-sv)').evaluate_all('''all => all.map(text => {
      const { x, y, width, height } = text.getBBox();
      return [x, y, x + width, y + height];
    })''')
    apart = lambda a, b: a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] + .1 or b[3] <= a[1] + .1
    assert len(texts) > 3 and all(apart(a, b) for i, a in enumerate(texts) for b in texts[i + 1:]), texts


# ---- the menu itself

def test_each_line_of_the_menu_is_about_something_of_ours(desk):
    desk.put_tanks((FIELD[0], FIELD[1] - 900))
    flight(desk), flight(desk, name='Uzi')
    desk.page.locator('#btn-display').click()
    lines = desk.page.locator('#dsp-panel [data-k]').evaluate_all('all => all.map(line => line.dataset.k)')
    assert not {'refs', 'cf'} & set(lines)
    assert desk.page.locator('#dsp-panel [data-k=routes] .dsp-n').text_content() == '2'


def test_what_is_drawn_by_hand_is_hidden_by_its_two_lines(desk):
    lat, lon = desk.page.evaluate("([x, y]) => { const { lat, lon } = RPMM.dcsToLl('Syria', x, y); return [lat, lon]; }", list(FIELD))
    items = [{'id': 'a', 'type': 'symbol', 'name': 'Hill', 'lat': lat, 'lon': lon, 'sidc': 'SHGPUCI--------', 'style': 'fill',
              'formation': '', 'size': 'M'},
             {'id': 'b', 'type': 'point', 'name': 'Bridge', 'lat': lat + 0.01, 'lon': lon}]
    desk.page.evaluate("items => { RPMM.layers().push({ id: 'l', name: 'L', visible: true, source: { kind: 'drawn' }, items }); }", items)
    seen = lambda name: desk.page.locator(f'#map .leaflet-marker-icon[title={name}]').count()
    toggle(desk, 'draw')
    assert (seen('Hill'), seen('Bridge')) == (1, 0)
    toggle(desk, 'draw', 'sym')
    assert (seen('Hill'), seen('Bridge')) == (0, 1)
