"""« Prepare in Mission Generator »: an event of a Ready Room fills an order, and takes the work back. The Ready Room is a stand-in that
keeps to the contract; without one, not a request is made."""
import json
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest

from checks import OVERFLOW, SMALL_TARGETS
from common import ROOT

sys.path.insert(0, str(Path(__file__).parent / 'panels'))
from user import ANY_ORIGIN, INDEX, TEXTS, Mission  # noqa: E402

SITE = 'https://wing.test'
PAGE = f'{SITE}/outils/mission-generator/'
EVENT, OCC = '7c1f0c52-6a0e-4b7e-9f0e-2f1f5f0a9d11', '2027-01-06'
ASKED = f'{PAGE}?event={EVENT}&occ={OCC}'
HERE = f'/api/events/{EVENT}/occurrences/{OCC}'
TITLE = 'Fulda <img src=x onerror="window.hacked=1"> & deuxième soir'


def pilot(state, *types, moi=False):
    return {'nom': 'Pilote', 'etat': state, 'moi': moi, 'escadrille': None, 'types': list(types)}


def context(**changes):
    return {'format': 'dcs-mission-context-v1', 'event_id': EVENT, 'occ_date': OCC, 'titre': TITLE, 'type': 'mission',
            'debut': '2027-01-06T20:00:00+00:00', 'duree_min': 150, 'theatre': 'GermanyCW', 'map_name': 'Germany (Cold War)',
            'inscrits': [*[pilot('present', 'Mi-24P') for _ in range(5)], pilot('present'), pilot('present', 'Unknown-99'),
                         pilot('maybe', 'Mi-8MT')],
            'mon_travail': None, 'peut_deposer': True, 'a_new_field': {'ignored': True}, **changes}


class ReadyRoom:
    def __init__(self):
        self.status, self.context, self.me = 200, context(), 200
        self.deposits, self.sent, self.asked = [], [], []

    def answer(self, route):
        request, url = route.request, urlsplit(route.request.url)
        path = url.path
        self.asked.append(f'{request.method} {path}')

        def give(value, status=200):
            route.fulfill(status=status, body=json.dumps(value), content_type='application/json')

        if path == '/api/me':
            return give({'username': 'x'}, self.me)
        if path == f'{HERE}/contexte':
            return give(self.context, self.status)
        if path == '/api/events':
            return give([])
        if path == f'{HERE}/depots' and request.method == 'GET':
            return give({'depots': self.deposits})
        query = {key: value[0] for key, value in parse_qs(url.query).items()}
        if path == f'{HERE}/depots' or path.startswith('/api/depots/'):
            self.sent.append((request.method, path, query, request.post_data_buffer))
            return give({'id': 'new'}, 201)
        give({}, 404)


@pytest.fixture
def wing(browser):
    """wing(address, width=…): a page of the Ready Room, or of anywhere else, and its stand-in."""
    contexts, errors = [], []
    room = ReadyRoom()
    built = (ROOT / 'dist' / 'dcs_mission_generator.html').read_text(encoding='utf-8')

    def run(address=ASKED, width=800, height=1090, language='fr'):
        view = browser.new_context(viewport={'width': width, 'height': height}, locale=language, timezone_id='Europe/Paris')
        contexts.append(view)
        view.set_default_timeout(60000)

        def answer(route):
            url = route.request.url
            path = urlsplit(url).path
            if url.startswith('file:'):
                return route.continue_()
            if url.startswith(SITE) and path.startswith('/api/'):
                return room.answer(route)
            if url.startswith(SITE) or url.startswith('https://elsewhere.test'):
                return route.fulfill(body=built, content_type='text/html; charset=utf-8')
            name = path.rsplit('/', 1)[-1]
            if name.endswith('.mgt'):
                return route.fulfill(body=(ROOT / 'data' / 'terrain' / name).read_bytes(), headers=ANY_ORIGIN)
            route.fulfill(status=204, headers=ANY_ORIGIN)
        view.route('**/*', answer)
        page = view.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(address)
        page.wait_for_function('window.missionGenerator')
        return Mission(page, language)

    yield run, room
    for view in contexts:
        view.close()
    assert errors == []
    assert INDEX


def line(mission):
    at = mission.page.locator('.mg-event')
    at.wait_for()
    return at.inner_text()


def flights(mission):
    mission.unfold()
    return [(mission.field(f'order.type.{i}').input_value(), mission.field(f'order.count.{i}').input_value())
            for i in range(mission.page.locator('.mg-panel select[name^="order.type."]').count())]


def toast(mission, key, **values):
    wanted = mission.text(key, **values)
    mission.page.wait_for_function('t => document.getElementById("toast")?.textContent.includes(t)', arg=wanted)


def work_in_progress(mission):
    mission.start('blank')
    mission.page.evaluate("void missionGenerator.store.run('set_briefing', { title: 'Mine' }, 'op.move')")


@pytest.mark.parametrize('width, height', [(800, 1090), (1280, 650), (390, 844)])
def test_the_event_fills_an_order_and_draws_nothing(wing, width, height):
    run, room = wing
    mission = run(width=width, height=height)
    page = mission.page
    said = line(mission)
    assert TITLE in said and 'mercredi 6 janvier, 21\u00a0h' in said
    assert mission.text('ready.maybe.one', n=1) in said and 'Unknown-99' in said
    assert page.evaluate("[window.hacked, document.querySelectorAll('img[src=x]').length]") == [None, 0]
    assert page.url == PAGE
    state = page.evaluate("""() => { const { state } = missionGenerator.store;
      return [state.theatre, state.meta.event, state.meta.generator ?? null, state.docs.mission.root.pairs?.length ?? 0]; }""")
    assert state[0] == 'GermanyCW' and state[2] is None
    assert state[1] == {'event_id': EVENT, 'occ_date': OCC, 'titre': TITLE, 'debut': '2027-01-06T20:00:00+00:00'}
    assert page.evaluate("missionGenerator.store.state.meta.event.titre") == TITLE
    assert page.locator('.mg-panel [name="order.session=150"]').get_attribute('aria-checked') in ('true', None)
    assert flights(mission) == [('Mi-24P', '4'), ('Mi-24P', '1'), ('', '2')]
    assert overflows(mission) == []
    if width < 700:
        assert page.evaluate(SMALL_TARGETS) == []
    page.screenshot(path=f'/tmp/w/filled-{width}.png')
    # a reload prepares nothing again, and the line stays with the work
    page.wait_for_timeout(800)
    page.reload()
    page.wait_for_function('window.missionGenerator')
    assert TITLE in line(mission)
    assert room.asked.count(f'GET {HERE}/contexte') == 1
    mission.button('ready.detach').click()
    assert page.evaluate('missionGenerator.store.state.meta.event') is None


def test_the_kept_work_of_the_event_comes_back_in_another_tab(wing):
    run, _ = wing
    mission = run()
    line(mission)
    mission.page.wait_for_timeout(800)
    other = mission.page.context.new_page()
    other.goto(ASKED)
    again = Mission(other, 'fr')
    assert mission.text('ready.resumed') in line(again)


@pytest.mark.parametrize('choice', ['keep', 'new'])
def test_a_work_in_progress_is_asked_about(wing, choice):
    run, room = wing
    mission = run(PAGE, width=390, height=844)
    work_in_progress(mission)
    mission.page.wait_for_timeout(800)
    mission.page.goto(ASKED)
    mission.page.wait_for_function('window.missionGenerator')
    window = mission.page.locator('.mg-window')
    window.wait_for()
    assert TITLE in window.text_content() and mission.page.evaluate('missionGenerator.store.state.meta.event ?? null') is None
    assert overflows(mission) == [] and mission.page.evaluate(SMALL_TARGETS) == []
    mission.page.screenshot(path=f'/tmp/w/ask-{choice}.png')
    window.locator(f'[name="ready.{choice}"]').click()
    mission.page.wait_for_function('missionGenerator.store?.state.meta.event')
    theatre, title = mission.page.evaluate("""() => [missionGenerator.store.state.theatre,
      document.querySelector('.mg-panel h2') && missionGenerator.store.state.meta.event.titre]""")
    assert theatre == ('Syria' if choice == 'keep' else 'GermanyCW')
    if choice == 'keep':
        assert mission.text('ready.map.other', name='Allemagne', ours='Syrie').split('\u202f')[0][:20] in line(mission)


def test_the_map_is_not_said_to_come_from_an_event_that_has_none(wing):
    run, room = wing
    room.context = context(theatre=None, map_name=None)
    mission = run()
    said = line(mission)
    ours = mission.text('ready.filled', map='\0', minutes=150).split('\0')[0]
    assert mission.text('ready.filled.noMap', minutes=150) in said and ours not in said


def test_a_date_before_the_generator_starts_stays_and_is_told_once(wing):
    run, _ = wing
    mission = run(PAGE)
    mission.start('generate', None)
    mission.unfold()
    told = mission.page.locator('.mg-panel').get_by_text(mission.text('order.tooEarly.text', year=1961))
    # '0019' and '0194' are what the field holds while a year is being typed
    for date in ('0019-06-01', '0194-06-01', '1900-06-01', '1942-06-01', '1944-06-01'):
        mission.fill('order.date', date)
        mission.unfold()
        assert mission.field('order.date').input_value() == date
        assert told.count() == 1 and mission.field('order.tooEarly').count() == 1
    mission = run(PAGE, width=1440, height=1000)
    mission.start('blank')
    mission.run('set_date_time', {'date': '1942-06-01'})
    mission.page.locator('.mg-panel button, .mg-foot button').filter(has_text='Générer').locator('visible=true').first.click()
    mission.unfold()
    assert mission.field('order.date').input_value() == '1942-06-01'
    assert mission.page.locator('.mg-panel').get_by_text(mission.text('order.tooEarly.text', year=1961)).count() == 1
    mission.field('order.tooEarly').click()
    mission.page.wait_for_function("missionGenerator.store.run('get_mission_info', {}, 'x') && true")
    assert mission.field('order.date').input_value() == '1961-06-01'


@pytest.mark.parametrize('status, key', [(401, 'auth'), (403, 'denied'), (404, 'gone'), (422, 'refused'), (500, 'net'), (200, 'read')])
def test_each_refusal_has_its_sentence_and_the_work_stays(wing, status, key):
    run, room = wing
    room.status = status
    if status == 200:
        room.context = {'format': 'something-else'}
    mission = run()
    toast(mission, f'ready.error.{key}', **({'status': 500} if key == 'net' else {}))
    assert mission.page.evaluate('missionGenerator.store') is None


@pytest.mark.parametrize('address', [f'https://elsewhere.test/dcs-mission-generator/?event={EVENT}&occ={OCC}', 'file'])
def test_outside_a_ready_room_nothing_is_asked_and_nothing_said(wing, address):
    run, room = wing
    if address == 'file':
        address = f"{(ROOT / 'dist' / 'dcs_mission_generator.html').as_uri()}?event={EVENT}&occ={OCC}"
    mission = run(address)
    mission.page.wait_for_timeout(500)
    assert room.asked == [] and mission.page.locator('.mg-event:visible').count() == 0
    assert 'event=' not in mission.page.url
    mission.start('blank')
    finish(mission)
    assert mission.text('ready.hand.title') not in mission.page.locator('.mg-finish').inner_text() and room.asked == []


def finish(mission):
    if not mission.page.locator('.mg-foot').is_visible():
        mission.tab('mission')                                    # on a narrow screen, the map may be shown
    mission.button('foot.finish').click()


def overflows(mission):
    """What is cut, but for the titles that the page shortens with an ellipsis."""
    return [one for one in mission.page.evaluate(OVERFLOW) if not one.startswith('span.tbm-lbl')]


def give(mission, name):
    mission.page.locator(f'.mg-finish [name="ready.{name}"]').click()


def said(mission, key, **values):
    wanted = mission.text(key, **values)
    mission.page.wait_for_function('t => document.querySelector(".mg-finish .mg-said")?.textContent === t', arg=wanted)


@pytest.mark.parametrize('width, height', [(800, 1090), (1280, 650), (390, 844)])
def test_the_work_and_the_flights_are_given_to_the_mission(wing, width, height):
    run, room = wing
    room.context = context(theatre='Syria', inscrits=[pilot('present', 'Mi-24P') for _ in range(2)])
    mission = run(width=width, height=height)
    line(mission)
    mission.page.wait_for_function("document.querySelector('.mg-foot [name=generate]:not(:disabled)')")
    mission.page.locator('.mg-foot [name=generate]').click()
    mission.page.wait_for_function('missionGenerator.store.state.meta.generator')
    finish(mission)
    mission.page.locator('.mg-finish [name="ready.work"]').wait_for()
    assert mission.page.locator('.mg-finish [name="ready.miz"]').count() == 0
    mission.page.locator('.mg-hand-in').scroll_into_view_if_needed()
    assert overflows(mission) == []
    mission.page.screenshot(path=f'/tmp/w/give-{width}.png')

    give(mission, 'work')
    said(mission, 'ready.hand.done', title=TITLE)
    method, _, query, body = room.sent[-1]
    assert method == 'POST' and query['kind'] == 'travail' and query['nom'] == TITLE
    assert json.loads(body)['format'] == 'dcs-mission-plan-work-v1'

    # a second one replaces the first: it is asked
    room.deposits = [{'id': 'D1', 'kind': 'travail', 'nom': 'Before', 'mien': True}]
    give(mission, 'work')
    question = mission.page.locator('#ui-confirm-text')
    question.wait_for()
    assert 'Before' in question.inner_text()
    mission.page.screenshot(path=f'/tmp/w/replace-{width}.png')
    mission.page.locator('#ui-confirm-cancel').click()
    said(mission, 'ready.hand.nothing')
    assert len(room.sent) == 1

    room.deposits = []
    give(mission, 'flights')
    mission.page.wait_for_function('document.querySelector(".mg-said").textContent.includes("remis")')
    names = [query['nom'] for method, _, query, _ in room.sent[1:] if query['kind'] == 'paquet']
    assert names and len(set(names)) == len(names)

    # a package that is there is written over
    room.deposits = [{'id': 'P1', 'kind': 'paquet', 'nom': names[0], 'mien': True}]
    before = len(room.sent)
    give(mission, 'flights')
    mission.page.locator('#ui-confirm-ok').click()
    mission.page.wait_for_function('document.querySelector(".mg-said").textContent.includes("remis")')
    assert room.sent[before][:2] == ('PUT', '/api/depots/P1')


def test_who_is_not_present_is_told_before_trying_and_the_miz_goes_to_those_in_charge(wing):
    run, room = wing
    room.context = context(peut_deposer=False, peut_deposer_mission=True, mon_travail={'id': 'W', 'nom': 'Old', 'le': '2027-01-02'})
    mission = run()
    assert mission.text('ready.mine') in line(mission)
    mission.button('order.back').click()
    finish(mission)
    mission.page.locator('.mg-finish [name="ready.miz"]').wait_for()
    assert mission.text('ready.hand.late') in mission.page.locator('.mg-hand-in').inner_text()
    assert mission.page.locator('.mg-finish [name="ready.work"]').count() == 0
    give(mission, 'miz')
    said(mission, 'ready.hand.done', title=TITLE)
    method, _, query, body = room.sent[-1]
    assert method == 'POST' and query['kind'] == 'mission' and body[:2] == b'PK'
    assert TEXTS
