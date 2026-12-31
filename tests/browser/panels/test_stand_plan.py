"""The stand of an aircraft, chosen on the plan of its airfield. The host of the plans is a fake one: nothing leaves the machine."""
import json

from flights import ROUTE, put_flight
from user import ANY_ORIGIN

#: A drawing that places a point of the game at `OX + y * S`, `OY - x * S`, as the real ones do.
S, OX, OY = 0.04, 80.0, -40.0
PLANS = '**/tuiles/plans/**'
NO_NETWORK = r'Failed to load resource|ERR_FAILED|CORS'


def drawing(at):
    """One round mark on the stand `at`, and everything that must not come into the page."""
    x, y = OX + at['y'] * S, OY - at['x'] * S
    return f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink"
      onload="window.hurt = 1">
      <script>window.hurt = 1</script><style>* {{ fill: red }}</style>
      <foreignObject><b xmlns="http://www.w3.org/1999/xhtml">a</b></foreignObject>
      <image href="http://127.0.0.1:9/a.png" width="1" height="1"/><a x:href="javascript:window.hurt=1"><circle r="9"/></a>
      <text>Runway</text><use x:href="#a"/>
      <g id="ground" style="fill: red" onclick="window.hurt = 1">
        <circle cx="{x:.4f}" cy="{y:.4f}" r="0.5" fill="#777777" data-mark="1"/>
        <rect x="0" y="0" width="1" height="1" fill="url(http://127.0.0.1:9/b.svg#a)"/>
        <rect x="0" y="0" width="1" height="1" fill="u\\72l(http://127.0.0.1:9/c.svg#a)"/>
      </g></svg>'''


class Host:
    """What the host of the suite answers, and what it was asked."""

    def __init__(self, mission, stand=None, index=None, status=200):
        self.asked = []
        if index is None:
            index = {'format': 'dcs-plans-v1', 'theatre': 'Syria',
                     'plans': {str(mission.base): {'fichier': f'{mission.base}.svg', 'S': S, 'OX': OX, 'OY': OY}}}

        def answer(route):
            self.asked.append(route.request.url.rsplit('/', 2)[-2:])
            if route.request.url.endswith('index.json'):
                return route.fulfill(status=status, body=json.dumps(index), headers=ANY_ORIGIN)
            return route.fulfill(body=drawing(stand), content_type='image/svg+xml', headers=ANY_ORIGIN)

        mission.page.context.route(PLANS, answer)


def stands(mission):
    return mission.ask('list_stands', airbaseId=mission.base, type='Mi-24P')['stands']


def held(mission):
    return [unit['stand'] for unit in mission.group(mission.id)['units']]


def spare(mission):
    """A stand that the flight does not have and nobody else either, far enough from all of its aircraft."""
    taken = held(mission)
    return next(stand for stand in stands(mission) if stand['takenBy'] is None and stand['name'] not in taken)


def open_plan(mission, name='start.plan'):
    mission.unfold()
    mission.field(name).click()
    mission.page.wait_for_selector('.mg-standmap .mg-stand')
    return mission.page.locator('.mg-standplan')


def centre(mission, stand):
    box = mission.page.locator(f'.mg-standmap [data-stand="{stand["id"]}"] .mg-hit').bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def touch(mission, stand):
    mission.page.mouse.click(*centre(mission, stand))


def said(mission):
    return mission.page.locator('.mg-standsaid').inner_text()


def credit(mission, key):
    mission.page.wait_for_selector('.mg-standcredit:not([hidden])')
    assert mission.page.locator('.mg-standcredit').inner_text() == mission.texts[key]


def test_nothing_is_asked_before_the_plan_is_opened_and_what_comes_is_only_shapes(new_flight):
    mission = new_flight(count=4)
    mark = spare(mission)
    host = Host(mission, mark)
    mission.unfold()
    assert host.asked == []
    open_plan(mission)
    credit(mission, 'standPlan.credit')
    assert [last for _, last in host.asked] == ['index.json', f'{mission.base}.svg']
    chart = mission.page.locator('.mg-standmap .mg-chart')
    assert chart.evaluate('''g => [...g.querySelectorAll('*')].flatMap(node => [node.localName,
        ...[...node.attributes].map(a => a.name)]).filter((name, i, all) => all.indexOf(name) === i).sort()''') == [
        'circle', 'cx', 'cy', 'fill', 'g', 'height', 'r', 'rect', 'width', 'x', 'y']
    assert 'url' not in chart.inner_html() and '\\' not in chart.inner_html()
    assert mission.page.evaluate('window.hurt') is None
    # the frame: the round mark of the drawing is where the stand is, to a pixel
    at = chart.locator('[data-mark], circle').first.bounding_box()
    x, y = centre(mission, mark)
    assert abs(at['x'] + at['width'] / 2 - x) <= 1 and abs(at['y'] + at['height'] / 2 - y) <= 1
    mission.page.keyboard.press('Escape')
    open_plan(mission)
    assert len(host.asked) == 2                                             # read once in a session


def test_without_a_plan_the_stands_are_there_and_the_window_says_it(new_flight):
    mission = new_flight()
    Host(mission, index={'format': 'something else', 'plans': {}})
    open_plan(mission)
    credit(mission, 'standPlan.none')
    assert mission.page.locator('.mg-standmap .mg-stand').count() > 2
    assert mission.page.locator('.mg-standmap .mg-chart *').count() == 0


def test_without_the_network_the_stands_are_there_too(online):
    mission = online(allow=NO_NETWORK).with_terrain()
    mission.start('blank')
    mission.base = mission.ask('list_airbases', near=ROUTE[0]['pos'], text='Rayak', limit=1)['airbases'][0]['id']
    mission.id = put_flight(mission)
    mission.select('group', mission.id)
    mission.tab('mission')
    mission.page.context.route(PLANS, lambda route: route.abort())
    open_plan(mission)
    credit(mission, 'standPlan.none')
    touch(mission, spare(mission))
    assert len(set(held(mission))) == 2


def test_a_touch_takes_the_stand_for_one_aircraft_in_one_step_of_undo(new_flight):
    mission = new_flight(count=4)
    Host(mission, spare(mission))
    open_plan(mission, 'start.plan.2')
    before, wanted = held(mission), spare(mission)
    touch(mission, wanted)
    assert held(mission) == before[:2] + [wanted['name']] + before[3:]
    assert said(mission) == mission.text('standPlan.took', stand=wanted['name'], n=3)
    mission.page.evaluate('missionGenerator.store.undo()')
    assert held(mission) == before
    # a stand of another aircraft of the flight chooses that aircraft, and changes nothing
    other = next(stand for stand in stands(mission) if stand['name'] == before[0])
    touch(mission, other)
    assert held(mission) == before
    assert mission.page.locator('[name="standPlan.unit.0"]').get_attribute('aria-pressed') == 'true'
    # the window closed, the hand is back on the button that opened it
    mission.page.locator('[name="standPlan.done"]').click()
    assert mission.page.evaluate('document.activeElement.getAttribute("name")') == 'start.plan.2'


def test_the_others_go_beside_and_a_taken_stand_says_who_has_it(new_flight):
    mission = new_flight(count=2)
    far = spare(mission)
    other = put_flight(mission, count=1, type='Mi-8MT', player=False)
    Host(mission, far)
    mission.ask('set_start', groupId=other, start='parkingCold', startS=1800)
    open_plan(mission)
    name = mission.group(other)['name']
    theirs = next(stand for stand in stands(mission) if stand['takenBy'] == other)
    before = held(mission)
    touch(mission, theirs)
    assert name in said(mission) and '08:30' in said(mission) and held(mission) == before
    touch(mission, spare(mission))
    mine = held(mission)[0]
    mission.page.locator('[name="standPlan.beside"]').click()
    after = held(mission)
    assert after[0] == mine and len(set(after)) == 2 and theirs['name'] not in after
    assert said(mission) == mission.texts['standPlan.placed']


def test_with_the_keyboard_the_stands_come_in_the_order_of_their_names(new_flight):
    mission = new_flight(count=2)
    Host(mission, spare(mission))
    window = open_plan(mission)
    names = mission.page.evaluate('''base => missionGenerator.terrain.airfields.find(one => one.id === base).stands
        .map(one => one.name).sort(new Intl.Collator('en', { numeric: true }).compare)''', mission.base)
    reached = window.locator('.mg-standmap .mg-stand[tabindex="0"]')
    assert reached.count() == 1
    reached.focus()
    mission.page.keyboard.press('Home')
    for name in names[:3]:
        assert mission.page.evaluate('document.activeElement.querySelector(".mg-name").textContent') == name
        assert name in said(mission)
        mission.page.keyboard.press('ArrowRight')
    before, wanted = held(mission), spare(mission)
    mission.page.locator(f'.mg-standmap [data-stand="{wanted["id"]}"]').focus()
    mission.page.keyboard.press('Enter')
    assert held(mission) == [wanted['name'], before[1]]
    assert mission.page.evaluate('document.activeElement.dataset.stand') == str(wanted['id'])
    mission.page.keyboard.press('Escape')
    assert mission.page.locator('.mg-standplan').count() == 0


def test_buttons_of_a_finger_are_44_pixels_on_a_phone(new_flight):
    mission = new_flight(390, 844, touch=True, count=4)
    Host(mission, spare(mission))
    open_plan(mission)
    small = mission.page.evaluate('''() => [...document.querySelectorAll('.mg-standplan button')].filter(one => !one.hidden)
        .map(one => [one.getAttribute('name'), one.getBoundingClientRect()])
        .filter(([, box]) => box.width && (box.height < 44 || box.width < 44)).map(([name]) => name)''')
    assert small == []


def test_one_finger_drags_two_pinch_and_neither_takes_a_stand(new_flight):
    mission = new_flight(800, 1090, touch=True, count=2)
    Host(mission, spare(mission))
    open_plan(mission)
    finger = mission.page.context.new_cdp_session(mission.page)
    box = mission.page.locator('.mg-standmap').bounding_box()
    middle = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)

    def gesture(*frames):
        for kind, points in [('touchStart', frames[0]), *(('touchMove', points) for points in frames[1:]), ('touchEnd', [])]:
            finger.send('Input.dispatchTouchEvent', {'type': kind,
                                                     'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(points)]})
        mission.page.wait_for_timeout(50)

    scale = lambda: mission.page.locator('.mg-standmap .mg-scale text').text_content()
    stand, before = spare(mission), held(mission)
    at = centre(mission, stand)
    gesture([at], [(at[0] + 40, at[1] + 20)], [(at[0] + 60, at[1] + 30)])
    assert abs(centre(mission, stand)[0] - at[0] - 60) < 2 and held(mission) == before
    x, y = middle
    was = scale()
    gesture([(x - 40, y), (x + 40, y)], [(x - 100, y), (x + 100, y)], [(x - 190, y), (x + 190, y)])
    assert scale() != was and held(mission) == before


def test_in_a_window_wider_than_tall_the_plan_takes_the_height_and_the_rest_stands_beside(new_flight):
    mission = new_flight(1280, 650, count=4)
    Host(mission, spare(mission))
    window = open_plan(mission)
    plan = mission.page.locator('.mg-standmap').bounding_box()
    assert plan['height'] >= 500
    for part in ('.mg-standbar', '.mg-standsaid', '.mg-standkey', '.mg-window-actions'):
        assert window.locator(part).bounding_box()['x'] >= plan['x'] + plan['width'], part


def test_the_plan_opens_on_free_stands(new_flight):
    mission = new_flight()
    Host(mission, index={'format': 'something else', 'plans': {}})
    plan = open_plan(mission)
    box = plan.locator('.mg-standmap').bounding_box()
    inside = 0
    for mark in plan.locator('.mg-standmap [data-kind="free"] .mg-mark').all():
        at = mark.bounding_box()
        inside += box['x'] <= at['x'] <= box['x'] + box['width'] and box['y'] <= at['y'] <= box['y'] + box['height']
    assert inside >= 3
