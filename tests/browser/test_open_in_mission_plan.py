"""The files of src/export, opened by those they are for: the built pages of DCS Mission Plan and DCS Mission Map, without network.

MG_MP is the clone of dcs-mission-plan, as for the build; MG_MM one of dcs-mission-map, by default next to this repository. Without the
second, its tests are skipped."""
import json
import os
import subprocess
from pathlib import Path

import pytest

from common import ROOT

LEVELS = ['known', 'exact', 'none']
FLIGHTS = ['HIND 1', 'HIND 2']
SLOW = 60000
SITE = 'http://mission.test'
# what the pages ask of the network is refused, and they say so
EXPECTED = ('Failed to load resource', 'net::ERR_')

SHELL_READY = """() => document.readyState === 'complete' && typeof openModule === 'function'
  && typeof window.MP_WORK_OPEN_TEXT === 'function'
  && !!document.getElementById('btn-work-open')"""
TOOL_READY = """(id) => { const f = document.getElementById('iframe-' + id), l = document.getElementById('module-loading');
  return !!f && f.style.display !== 'none' && l.classList.contains('hidden') && f.contentDocument.readyState === 'complete'
    && !!f.contentDocument.querySelector('.mp-back-injected'); }"""


@pytest.fixture(scope='module')
def files(tmp_path_factory):
    folder = tmp_path_factory.mktemp('export')
    done = subprocess.run(['node', 'tests/node/export/write_files.js', str(folder)], cwd=ROOT, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    return folder


@pytest.fixture(scope='session')
def mission_map():
    page = Path(os.environ.get('MG_MM') or ROOT.parent / 'dcs-mission-map') / 'dist' / 'dcs_mission_map.html'
    if not page.is_file():
        pytest.skip('no clone of dcs-mission-map: set MG_MM to one')
    return page


@pytest.fixture
def quiet_page(browser):
    """quiet_page(answer): a page whose requests outside the disk get `answer(route)`, or none. An error in its console fails the test."""
    contexts, errors = [], []

    def run(answer=lambda route: route.abort()):
        context = browser.new_context(viewport={'width': 1440, 'height': 900}, locale='fr-FR')
        contexts.append(context)
        context.set_default_timeout(SLOW)
        local = ('file:', 'data:', 'blob:')
        context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(local) else answer(route))
        page = context.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and not any(e in m.text for e in EXPECTED) else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        return page

    yield run
    for context in contexts:
        context.close()
    assert not errors


@pytest.fixture
def suite(quiet_page, mission_plan):
    """Mission Plan, started, with nothing in it."""
    page = quiet_page()
    page.goto((mission_plan / 'dist' / 'dcs_mission_plan.html').as_uri(), wait_until='commit')
    page.wait_for_function(SHELL_READY)
    return page


def open_work(page, path):
    """Gives a work file to the « Ouvrir… » button; the message that follows must say that all of it was read."""
    with page.expect_file_chooser() as chooser:
        page.click('#btn-work-open')
    chooser.value.set_files(str(path))
    page.wait_for_function("() => document.getElementById('toast').classList.contains('show')")
    said = page.text_content('#toast')
    assert path.name in said and '⚠' not in said and 'illisible' not in said, said


def tool(page, name):
    """Shows a tool of the suite; gives its frame."""
    page.evaluate('(id) => { goHub(); openModule(id); }', name)
    page.wait_for_function(TOOL_READY, arg=name)
    return page.query_selector('#iframe-' + name).content_frame()


def route_planner(page):
    frame = tool(page, 'rp')
    frame.wait_for_function("() => typeof mapCreated !== 'undefined' && mapCreated && !!window.__RP")
    return frame


def keys_of(path):
    return {key: json.loads(text) for key, text in json.loads(path.read_text(encoding='utf-8'))['keys'].items()}


# ---------------------------------------------------------------- Mission Plan

@pytest.mark.parametrize('level', LEVELS)
def test_the_work_file_fills_the_briefing_and_the_routes(suite, files, level):
    path = files / ('work_%s.json' % level)
    keys = keys_of(path)
    open_work(suite, path)

    briefing = tool(suite, 'bg')
    briefing.wait_for_selector('#preview .page')
    text = briefing.evaluate("() => [...document.querySelectorAll('#preview .page')].map(p => p.textContent).join(' ')")
    said = keys['briefing_state_v2']
    mission = said['mission']
    for line in [*said['sitac']['points'], *mission['objectives'], said['sitac']['metar'], mission['targets'][0]['position']]:
        assert line in text
    assert all(name in text for name in FLIGHTS)

    planner = route_planner(suite)
    read = planner.evaluate("""() => ({ theatre: S.theatre, layers: CF_LAYERS.map(l => l.items.length), names: RSET.routes.map(r => r.name),
      points: S.points.map(p => Object.assign({ name: p.name, t: p.t }, llToDcs(S.theatre, p.lat, p.lon))) })""")
    assert read['theatre'] == 'Syria' and read['names'] == FLIGHTS
    assert read['layers'] == [len(keys['route_layers_v1']['layers'][0]['items'])]
    assert [p['name'] for p in read['points']] == ['Taftanaz', 'WP1', 'IP', 'OBJ', 'WP4', 'Taftanaz']
    assert read['points'][3]['t'] == '05:47:00'
    for i, (point, wanted) in enumerate(zip(read['points'], json.loads((files / 'route.json').read_text()))):
        off = ((point['x'] - wanted['x']) ** 2 + (point['y'] - wanted['y']) ** 2) ** 0.5
        assert off < 0.1 or (i == 3 and level != 'exact'), 'point %d is %.2f m off' % (i, off)


def test_the_flights_have_their_datacards_and_their_stands(suite, files):
    open_work(suite, files / 'work_known.json')
    cards = tool(suite, 'dg')
    cards.wait_for_function('() => doc.cards.length === 2')
    assert cards.evaluate('() => doc.cards.map(c => [c.flight.callsign, c.nav.length, c.crew.map(u => u.type)])') == [
        [name, 6, ['Mi-24P', 'Mi-24P']] for name in FLIGHTS]
    configurator = tool(suite, 'fc')
    configurator.wait_for_function('() => S.flights.length === 2')
    # the first channel of the players has the frequency of their flight, 251 MHz for a Mi-24P
    assert configurator.evaluate("""() => S.flights.map(f => [f.name, fpBaseOf(f).name, f.start,
      f.units.map(u => [fpStandOf(f, u).id, u.loadout.fuel, u.radios['1']['1']])])""") == [
        ['HIND 1', 'Taftanaz', 'parking', [['17', '1701', '251.000'], ['18', '1701', '251.000']]],
        ['HIND 2', 'Taftanaz', 'parking', [['19', '1701', '251.000'], ['20', '1701', '251.000']]]]


def test_a_mission_without_a_player_flight_opens_too(suite, files):
    open_work(suite, files / 'work_no_flight.json')
    briefing = tool(suite, 'bg')
    briefing.wait_for_function("() => document.getElementById('preview').textContent.includes('Cut the bridge')")
    planner = route_planner(suite)
    assert planner.evaluate('() => [RSET.routes.length, S.points.length, CF_LAYERS.length]') == [1, 0, 1]


@pytest.mark.parametrize('level', LEVELS)
def test_the_route_planner_opens_the_layers(suite, files, level):
    path = files / ('layers_%s.json' % level)
    items = json.loads(path.read_text(encoding='utf-8'))['layers'][0]['items']
    planner = route_planner(suite)
    planner.set_input_files('#file-open', str(path))
    planner.wait_for_function('() => CF_LAYERS.length === 1')
    read = planner.evaluate('() => CF_LAYERS[0].items')
    assert [(i['id'], i['name'], i['lat'], i['lon'], i.get('threat')) for i in read] == [
        (i['id'], i['name'], i['lat'], i['lon'], i.get('threat')) for i in items]


def test_hq_puts_the_flights_in_a_mission(suite, files):
    data = list((files / 'host.miz').read_bytes())
    assert suite.evaluate("async (bytes) => window.MP_MIZ_OPEN_FILE(new File([new Uint8Array(bytes)], 'host.miz'))", data)
    suite.wait_for_function("() => localStorage.getItem('mission_snapshot_v1') !== null")
    hq = tool(suite, 'hq')
    hq.set_input_files('#pk-file-input', [str(files / ('package_known_%s.json' % name)) for name in FLIGHTS])
    hq.wait_for_function('() => _PK_LIST.length === 2')
    assert hq.evaluate('() => _PK_LIST.map(p => p.flights.map(f => [f.groupName, f.canCreate, f.start, f.dep.airdrome]))') == [
        [[name, True, 'parking', 'Taftanaz']] for name in FLIGHTS]
    hq.evaluate('() => { _PK_LIST.forEach(p => p.flights.forEach(f => { f.create = true; })); pkRender(); }')
    hq.evaluate("() => document.getElementById('pk-apply-btn').click()")
    hq.wait_for_function('() => _PK_REPORT !== null && !_PK_BUSY')
    report = hq.evaluate("() => _PK_REPORT.lines.map(line => line.cls + ' ' + line.text())")
    assert len(report) == 2 and all(line.startswith('ok') and 'Taftanaz' in line for line in report), report


def test_one_package_brings_every_flight_with_the_hour_over_its_target(suite, files, mission_plan):
    path = files / 'package_all.json'
    sent = {flight['groupName']: flight['route'] for flight in json.loads(path.read_text(encoding='utf-8'))['flights']}
    assert list(sent) == FLIGHTS and all(route['times'] for route in sent.values())
    configurator = tool(suite, 'fc')
    configurator.evaluate("() => { document.getElementById('fc-imp').open = true; }")
    configurator.click('#fc-imp-groups')
    configurator.click('[data-imp-src="file"]')
    configurator.set_input_files('#imp-file-in', str(path))
    configurator.wait_for_function("() => document.querySelectorAll('#imp-list .imp-flight').length === 2")
    configurator.click('#imp-go')
    configurator.wait_for_function("() => (JSON.parse(localStorage.getItem('flight_set_v1') || '{}').flights || []).length === 2")
    kept = configurator.evaluate("() => JSON.parse(localStorage.getItem('flight_set_v1')).flights")
    assert [flight['name'] for flight in kept] == FLIGHTS
    # a Mission Plan from before its page of the formats takes the flights, and passes over the hours
    for flight in kept if (mission_plan / 'formats').is_dir() else []:
        theirs = [(at, time['t'], time['fixed'], time.get('label')) for at, time in flight['route']['times'].items() if time.get('fixed')]
        assert theirs == [(at, time['t'], 'locked', time.get('label')) for at, time in sent[flight['name']]['times'].items()]
        assert [label for *_, label in theirs] == ['TGT']


# ---------------------------------------------------------------- Mission Map

def panel(page):
    return page.inner_text('#mm-panel')


def test_mission_map_opens_a_package(quiet_page, mission_map, files):
    page = quiet_page()
    page.goto(mission_map.as_uri())
    page.evaluate('RPMM.ready')
    page.wait_for_selector('#mm-file', state='attached')
    for name in FLIGHTS:
        page.set_input_files('#mm-file', str(files / ('package_known_%s.json' % name)))
        page.wait_for_function("(name) => document.getElementById('mm-panel').innerText.includes(name)", arg=name)
    assert 'Mi-24P' in panel(page)
    assert page.evaluate("() => document.querySelectorAll('path.mm-trace').length") == 2


@pytest.mark.parametrize('level', LEVELS)
def test_mission_map_shows_the_layers_that_are_shared(quiet_page, mission_map, files, level):
    """Mission Map has no button for a layers file: it reads the ones of a planned mission. Only the few answers it needs are played."""
    text = (files / ('layers_%s.json' % level)).read_text(encoding='utf-8')
    deposit = {'id': 'D1', 'kind': 'calque', 'nom': 'Mission Generator', 'format': 'dcs-layers-v1',
               'par': {'profile_id': '8', 'nom': 'ONE'}, 'le': '2026-01-02T03:04:05+00:00',
               'taille': len(text), 'sha256': '0' * 64, 'mien': False, 'peut_retirer': False}
    mission = {'event_id': 'e1', 'occ_date': '2030-01-02', 'titre': 'Test', 'title': 'Test', 'debut': '2030-01-02T20:00:00+00:00',
               'start_at_utc': '2030-01-02T20:00:00+00:00', 'map_name': 'Syria', 'my_state': 'present', 'paquets': 0, 'calques': 1}
    answers = {
        '/outils/mission-map/': ('text/html', mission_map.read_text(encoding='utf-8')),
        '/api/me': ('application/json', json.dumps({'id': 7, 'username': 'two', 'global_name': 'TWO', 'name_prefixes': []})),
        '/api/missions/miennes': ('application/json', json.dumps({'missions': [mission]})),
        '/api/events/e1/occurrences/2030-01-02': ('application/json', json.dumps(mission)),
        '/api/events/e1/occurrences/2030-01-02/depots': ('application/json', json.dumps({'depots': [deposit], 'lecteur': True})),
        '/api/depots/D1': ('application/json', text),
    }

    def answer(route):
        address = route.request.url.split('?')[0]
        found = answers.get(address[len(SITE):]) if address.startswith(SITE) else None
        if found:
            route.fulfill(status=200, content_type=found[0] + '; charset=utf-8', body=found[1])
        else:
            route.abort()

    page = quiet_page(answer)
    page.goto(SITE + '/outils/mission-map/?event=e1&occ=2030-01-02')
    page.evaluate('RPMM.ready')
    page.wait_for_function('() => RPMM.layers().length === 1')
    items = json.loads(text)['layers'][0]['items']
    drawn = page.evaluate('() => RPMM.layers()[0].items.map(i => [i.name, i.lat, i.lon])')
    assert drawn == [[i['name'], i['lat'], i['lon']] for i in items]
