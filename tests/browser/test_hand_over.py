"""« Open in the Briefing Generator »: this page and Mission Plan side by side, as they are online. Mission Plan is a page that keeps to
the contract, or not; and the real one, when the clone listens to other pages."""
import json
import re
import sys
from pathlib import Path

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from common import ROOT

sys.path.insert(0, str(Path(__file__).parent / 'panels'))
from user import ANY_ORIGIN, TERRAIN, Mission  # noqa: E402

SITE = 'https://pages.test'
OURS, THEIRS = f'{SITE}/dcs-mission-generator/', f'{SITE}/dcs-mission-plan/'
PUBLIC = 'https://mirabellebenou.github.io/dcs-mission-plan/'
HTML = 'text/html; charset=utf-8'
STATE = '.mg-window [role=status]'
# `answer`: what it says of the work, null for nothing; then whether it says that it is ready by itself
STAND_IN = """<!doctype html><title>Mission Plan</title><script>
  const answer = %s;
  window.heard = [];
  window.sayReady = () => opener.postMessage({ type: 'dcs-mission-plan-ready', tool: 'bg' }, '*');
  addEventListener('message', event => {
    heard.push([event.origin, event.data]);
    if (answer) opener.postMessage({ type: 'dcs-mission-plan-received', ...answer }, event.origin);
  });
  if (%s && location.hash === '#recevoir=bg') sayReady();
</script>"""


@pytest.fixture
def side_by_side(browser):
    """side_by_side(their_page, address=…, script=…): our page with a mission drawn, on its briefing; `their_page` is Mission Plan."""
    contexts, errors = [], []

    def run(theirs, address=OURS, script=None, width=1440, height=900, language='fr'):
        context = browser.new_context(viewport={'width': width, 'height': height}, locale=language, accept_downloads=True)
        contexts.append(context)
        context.set_default_timeout(60000)
        pages = {OURS: (ROOT / 'dist' / 'dcs_mission_generator.html').read_text(encoding='utf-8'), THEIRS: theirs, PUBLIC: theirs}

        def answer(route):
            url = route.request.url.split('#')[0]
            if url.startswith('file:'):
                route.continue_()
            elif url in pages:
                route.fulfill(body=pages[url], content_type=HTML)
            elif url.endswith('.mgt'):
                route.fulfill(body=TERRAIN.read_bytes(), headers=ANY_ORIGIN)
            else:
                route.fulfill(status=204, headers=ANY_ORIGIN)
        context.route('**/*', answer)
        if script:
            context.add_init_script(script)
        page = context.new_page()
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.clock.install()
        page.goto(address)
        page.wait_for_function('window.missionGenerator')
        mission = Mission(page, language).with_terrain().draw('TIR-1')
        mission.tab('briefing')
        return mission

    yield run
    for context in contexts:
        context.close()
    assert errors == []


def hand_over(mission):
    """The button of the briefing; gives the page that opens."""
    with mission.page.context.expect_page() as opened:
        mission.page.locator('.mg-panel [name=handOver]').click()
    return opened.value


def holds_the_clock(mission):
    """From here on the time of the page only goes by when the test says so, and not with the machine: what the page counts is what it is
    told, to the millisecond, however long it takes to draw its maps."""
    mission.page.clock.pause_at(mission.page.evaluate('Date.now()') + 1000)


def says(mission, state):
    mission.page.wait_for_function('([at, text]) => document.querySelector(at)?.textContent === text',
                                   arg=[STATE, mission.text(f'handOver.{state}')])


def title_of(mission):
    return mission.page.evaluate("document.querySelector('.mg-panel h2').textContent")


def save(mission):
    with mission.page.expect_download() as given:
        mission.page.locator('[name="handOver.save"]').click()
    return given.value


def briefing_in(work):
    assert work['format'] == 'dcs-mission-plan-work-v1'
    return json.loads(work['keys']['briefing_state_v2'])


@pytest.mark.parametrize('width, height, language', [(390, 844, 'fr'), (1440, 900, 'en')])
def test_mission_plan_opens_is_given_the_work_and_says_so(side_by_side, width, height, language):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'true'), width=width, height=height, language=language)
    page = mission.page
    left = lambda at: page.locator(at).first.bounding_box()['x']
    assert left('.mg-panel [name=handOver]') == left('.mg-briefing h3')
    if width < 700:
        assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    key = page.evaluate("""() => {
      const { state } = missionGenerator.store, key = document.documentElement.lang + '.blue.known.execution.added.1';
      missionGenerator.store.run('set_briefing_line', { key, text: 'Radio silence.', from: '' });
      return key;
    }""")
    assert key.startswith(language)
    theirs = hand_over(mission)
    says(mission, 'received')
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    assert theirs.url == f'{THEIRS}#recevoir=bg'
    [[origin, message]] = theirs.evaluate('heard')
    assert origin == SITE and set(message) == {'type', 'name', 'text'} and message['type'] == 'dcs-mission-plan-work'
    assert message['name'] == title_of(mission)
    briefing = briefing_in(json.loads(message['text']))
    assert briefing['meta']['mission'] == message['name'] and 'Radio silence.' in briefing['mission']['objectives']
    for where in ('cover', 'sitac'):
        assert briefing[where]['mapImage'].startswith('data:image/png;base64,iVBOR')
    assert page.locator('[name="handOver.save"]').count() == 0
    page.locator('.mg-window').get_by_role('button', name=mission.text('kit.close'), exact=True).last.click()
    assert page.locator('.mg-window').count() == 0


def test_without_an_answer_the_file_is_given_and_a_late_one_is_still_taken(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'false'))
    holds_the_clock(mission)
    theirs = hand_over(mission)
    says(mission, 'opening')
    mission.page.clock.run_for(19900)
    says(mission, 'opening')
    mission.page.clock.run_for(200)
    says(mission, 'silent')
    assert mission.text('handOver.byFile') in mission.page.locator('.mg-window').inner_text()
    given = save(mission)
    assert re.search(r'_Mission_Plan\.json$', given.suggested_filename)
    assert briefing_in(json.loads(Path(given.path()).read_text(encoding='utf-8')))['sitac']['mapImage']
    theirs.evaluate('sayReady()')
    says(mission, 'received')


def test_a_refusal_gives_the_file(side_by_side):
    mission = side_by_side(STAND_IN % ("{ ok: false, reason: 'origin' }", 'true'))
    hand_over(mission)
    says(mission, 'refused')
    assert mission.page.locator('[name="handOver.save"]').is_visible()


def test_a_window_that_the_browser_refuses_gives_the_file_and_the_address(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'true'), script='window.open = () => null')
    mission.page.locator('.mg-panel [name=handOver]').click()
    says(mission, 'blocked')
    assert mission.page.locator('[name="handOver.save"]').is_visible()
    assert mission.page.locator('.mg-window').get_by_role('link').get_attribute('href') == THEIRS
    for theme in THEMES:
        set_theme(mission.page, theme)
        assert mission.page.evaluate(CONTRAST) == [], theme


def test_a_page_of_the_disk_opens_the_public_one_and_gives_the_file(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'true'), address=(ROOT / 'dist' / 'dcs_mission_generator.html').as_uri())
    theirs = hand_over(mission)
    says(mission, 'byHand')
    assert theirs.url == PUBLIC and theirs.evaluate('heard') == []
    assert mission.page.locator('[name="handOver.save"]').is_visible()


def test_only_the_page_that_was_opened_is_heard(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'false'))
    theirs = hand_over(mission)
    mission.page.evaluate("""() => {
      for (const type of ['ready', 'received']) postMessage({ type: `dcs-mission-plan-${type}`, ok: true }, '*');
    }""")
    mission.page.clock.run_for(1000)
    says(mission, 'opening')
    assert theirs.evaluate('heard') == []


def test_the_window_may_be_closed_and_the_end_is_said_all_the_same(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'false'))
    theirs = hand_over(mission)
    mission.page.locator('.mg-window .ui-close').click()
    theirs.evaluate('sayReady()')
    mission.page.get_by_text(mission.text('handOver.received')).wait_for()
    assert theirs.evaluate('heard.length') == 1


def test_it_is_in_the_window_that_saves_too(side_by_side):
    mission = side_by_side(STAND_IN % ('{ ok: true }', 'true'))
    mission.button('foot.finish').click()
    with mission.page.context.expect_page():
        mission.page.locator('.mg-finish .mg-card', has_text=mission.text('output.briefing.title')).click()
    mission.page.locator(STATE).last.get_by_text(mission.text('handOver.received')).wait_for()


# ---------------------------------------------------------------- the real one

ASKS = "() => !document.getElementById('mp-ask-modal').hidden"


@pytest.fixture
def suite(mission_plan):
    text = (mission_plan / 'dist' / 'dcs_mission_plan.html').read_text(encoding='utf-8')
    if 'dcs-mission-plan-ready' not in text:
        pytest.skip('this Mission Plan listens to no other page yet')
    return text


@pytest.mark.parametrize('language', ['fr', 'en'])
def test_the_briefing_generator_shows_the_mission(side_by_side, suite, language):
    mission = side_by_side(suite, language=language)
    theirs = hand_over(mission)
    says(mission, 'received')
    theirs.wait_for_function("() => activeModule === 'bg'")
    frame = theirs.query_selector('#iframe-bg').content_frame()
    frame.wait_for_selector('#preview .page .p-targets')
    text = frame.locator('#preview').inner_text()
    assert title_of(mission).upper() in text.upper()
    assert frame.locator('#preview .p-imgframe img').count() == 1


def test_work_in_progress_there_is_asked_about(side_by_side, suite):
    mission = side_by_side(suite)
    first = hand_over(mission)
    says(mission, 'received')
    first.wait_for_function("() => activeModule === 'bg'")
    first.close()
    mission.page.locator('.mg-window .ui-close').click()
    mission.page.evaluate("missionGenerator.setWork({ intel: 'none' })")
    second = hand_over(mission)
    says(mission, 'received')
    second.wait_for_function(ASKS)
    second.click('#mp-ask-replace')
    second.wait_for_function("() => activeModule === 'bg'")
