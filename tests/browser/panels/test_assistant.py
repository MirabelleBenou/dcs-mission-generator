"""The assistant, with a service that plays its part: what is proposed shows and touches nothing, and the key goes to one address."""
import json
import re

import pytest

from checks import CONTRAST, EDGES, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from user import ANY_ORIGIN

KEY = 'sk-ant-api03-A-key-that-must-not-leave-0123456789'
SERVICE = 'https://api.anthropic.com/v1/messages'
HOSTILE = 'Une frappe près d’Alep. <img src=x onerror="document.title=\'broken\'"><b>gras</b>'


def calls(*some):
    return {'content': [{'type': 'tool_use', 'id': f'c{i}', 'name': name, 'input': given} for i, (name, given) in enumerate(some)],
            'stop_reason': 'tool_use'}


def words(text):
    return {'content': [{'type': 'text', 'text': text}], 'stop_reason': 'end_turn'}


STRIKE = calls(('draw_mission', {'genre': 'strike', 'start': '22:00', 'difficulty': 'easy',
                                 'flights': [{'aircraft': 'helicopter', 'count': 4}],
                                 'objective': {'kind': 'depot', 'near': {'place': 'Aleppo', 'towards': 'E', 'km': 25}}}))
RAIN, OVERCAST = [calls(('change_mission', {'operations': [{'op': 'set_weather', 'input': {'mode': 'simple', 'sky': sky}}]}))
                  for sky in ('rain', 'overcast')]


def thoughts(turn):
    """What the model thinks before it speaks: one block, none, two; signed, and often empty."""
    signed = [{'type': 'thinking', 'thinking': text, 'signature': f'EqQB+/={turn}{i}'} for i, text in enumerate(('', 'Regardons.'))]
    return (signed[:1], [], signed)[turn % 3]


class Service:
    """Answers what it is told to, in turn, and keeps what it was asked. A status in the place of an answer is an error of the service. As
    the real one, it thinks first, and refuses what does not give its thoughts back as they came, with the same tools."""

    def __init__(self, context):
        self.answers, self.asked, self.last = [], [], None
        self.error = 'what is wrong with'
        context.route(SERVICE, self.answer)

    def answer(self, route):
        request = route.request
        if request.method == 'OPTIONS':
            return route.fulfill(status=204, headers={**ANY_ORIGIN, 'Access-Control-Allow-Headers': '*'})
        self.asked.append({'headers': request.all_headers(), 'body': request.post_data})
        now = json.loads(request.post_data)
        answer = self.answers.pop(0) if self.takes(now) else 400
        if isinstance(answer, int):
            body = {'error': {'type': 'error', 'message': f'{self.error} {KEY}'}}
            return route.fulfill(status=answer, headers=ANY_ORIGIN, json=body)
        answer = {**answer, 'content': thoughts(len(self.asked)) + answer['content']}
        self.last = now, answer['content']
        return route.fulfill(headers=ANY_ORIGIN, json={**answer, 'usage': {'input_tokens': 9000, 'output_tokens': 300}})

    def takes(self, now):
        messages = now['messages']
        if messages[-1]['content'][0]['type'] != 'tool_result':
            return not any('thinking' in block['type'] for message in messages for block in message['content'])
        before, content = self.last
        return [now[key] for key in ('model', 'system', 'tools')] == [before[key] for key in ('model', 'system', 'tools')] \
            and messages[-2]['content'] == content


@pytest.fixture
def assisted(online):
    """assisted(*answers, width=…, keep=…): the page with its panel open, a key, and a service that gives these answers."""
    def start(*answers, width=1280, height=650, touch=False, keep=False, allow=None, key=KEY):
        mission = online(width, height, touch=touch, allow=allow).with_terrain()
        page = mission.page
        mission.service = Service(page.context)
        mission.service.answers += answers
        page.click('[name=assistant]')
        if key:
            page.fill('[name="assistant.key"]', key)
            page.locator('[name="assistant.key.keep"]').set_checked(keep)
            page.click('[name="assistant.key.use"]')
        return mission
    return start


def ask(mission, text='Une frappe de nuit près d’Alep'):
    mission.page.fill('[name="assistant.ask"]', text)
    mission.page.click('[name="assistant.send"]')


def proposed(mission):
    mission.page.locator('[data-status=waiting]').wait_for()
    return mission.page.locator('[data-status=waiting]')


SIZES = {'tablet': (800, 1090, True), 'computer': (1280, 650, False), 'phone': (390, 844, True)}


@pytest.mark.parametrize('size', SIZES)
def test_what_is_proposed_shows_on_the_map_and_changes_nothing_until_it_is_applied(assisted, size):
    width, height, touch = SIZES[size]
    mission = assisted(STRIKE, words(HOSTILE), width=width, height=height, touch=touch)
    page, wrong = mission.page, {}

    def look(screen):
        found = [page.evaluate(check) for check in (OVERFLOW, CONTRAST, EDGES, SMALL_TARGETS)]
        if any(found):
            wrong[screen] = found
    look('ready')
    ask(mission)
    card = proposed(mission)
    look('proposal')
    assert page.evaluate('[missionGenerator.store, !!missionGenerator.draft]') == [None, True], 'no mission is open yet'
    assert page.locator('.mg-mark.mg-proposed').count() > 0, 'the map shows it, marked'
    assert 'Fuel and ammunition dump' in mission.service.asked[1]['body'], 'the model reads English, whatever the page speaks'
    assert page.locator('.mg-draft-band').is_visible() and not page.locator('#tapmode').is_visible()
    said = card.locator('.mg-a-say')
    assert said.inner_text() == HOSTILE and said.locator('*').count() == 0, 'what the model says is text'
    changes = card.locator('[data-part=changes] li').all_inner_texts()
    assert any(line.startswith('Générer') for line in changes) and len(changes) <= 5, changes
    assert any('4 × ' in line and 'attaque, d' in line for line in changes), 'who flies, and from where'
    assert any(line.startswith('Adversaire facile') for line in changes), changes
    details = card.locator('[data-part=details]')
    assert not details.locator('li').first.is_visible()
    details.locator('summary').click()
    assert any(line.startswith('Posé') for line in details.locator('li').all_inner_texts())
    look('the details')
    page.click('[name="assistant.close"]')
    look('the band alone')
    page.click('[name="draft.apply"]')
    page.wait_for_function('missionGenerator.store')
    assert page.evaluate('[missionGenerator.draft, missionGenerator.store.undoLabel]') == [None, 'op.assistant']
    assert not page.locator('.mg-draft-band').is_visible() and page.locator('.mg-mark.mg-proposed').count() == 0
    assert page.evaluate('missionGenerator.store.state.meta.generator.order.form.difficulty') == 'easy'
    page.evaluate('missionGenerator.store.undo()')
    assert page.evaluate('[missionGenerator.store.canUndo, missionGenerator.store.state.meta.generator]') == [False, None]
    assert page.title() != 'broken'
    assert wrong == {}


@pytest.mark.parametrize('size', ['tablet', 'phone'])
def test_a_touch_on_the_proposal_says_what_a_thing_is_and_changes_nothing(assisted, size):
    width, height, touch = SIZES[size]
    mission = assisted(STRIKE, words('Voilà.'), width=width, height=height, touch=touch)
    page = mission.page
    ask(mission)
    proposed(mission)
    assert 'outils' in page.locator('.mg-draft-band p').inner_text(), 'why the tools are not there'
    state = page.evaluate_handle('missionGenerator.draft.store.state')
    card, flight, sheet = [page.locator(one) for one in ('.mg-card-map', '.mg-mark.mg-proposed[title^="FLT-01"]', '.mg-assistant')]
    flight.tap()
    card.wait_for()
    box = card.bounding_box()
    assert box['y'] + box['height'] <= sheet.bounding_box()['y'], 'above the sheet, and not under it'
    card.locator('button').tap()
    page.click('[name="assistant.close"]')
    page.locator('.mg-draft-band [name="draft.open"]').wait_for()
    flight.tap()
    card.wait_for()
    said = card.inner_text()
    assert 'FLT-01' in said and 'Bleu, 4 × ' in said and 'Nouveau, posé par le tirage.' in said, said
    assert card.locator('button').count() == 1, 'to close it: there is nothing to change here'
    found = [page.evaluate(check) for check in (OVERFLOW, CONTRAST, EDGES, SMALL_TARGETS)]
    assert not any(found), found
    card.locator('button').tap()
    assert not card.is_visible()
    page.keyboard.press('Delete')
    assert page.evaluate('missionGenerator.store') is None and page.evaluate('state => missionGenerator.draft.store.state === state', state)
    page.click('[name="draft.apply"]')
    page.wait_for_function('missionGenerator.store')
    assert not card.is_visible(), 'what was chosen in the proposal is not chosen in the mission'


def test_a_proposal_that_is_undone_says_so_and_can_be_taken_again(assisted):
    mission = assisted(STRIKE, words('Voilà.'))
    page = mission.page
    ask(mission)
    proposed(mission)
    page.click('[name="assistant.apply"]')
    card = page.locator('.mg-a-card')
    assert card.get_attribute('data-status') == 'applied'
    page.click('.mg-commands [name=undo]')
    assert card.get_attribute('data-status') == 'undone' and 'Annulée' in card.locator('header').inner_text()
    page.click('.mg-commands [name=redo]')
    assert card.get_attribute('data-status') == 'applied' and page.locator('[name="assistant.takeAgain"]').count() == 0
    page.click('.mg-commands [name=undo]')
    page.click('[name="assistant.takeAgain"]')
    proposed(mission)
    assert page.evaluate('missionGenerator.store.state.meta.generator') is None
    page.click('[name="assistant.apply"]')
    assert page.evaluate('!!missionGenerator.store.state.meta.generator')


def test_an_answer_without_a_word_and_a_key_without_a_workspace_say_what_to_do(assisted):
    mission = assisted({'content': [], 'stop_reason': 'end_turn'}, words('Me voici.'), 400, allow='status of 400')
    page = mission.page
    ask(mission)
    page.locator('.mg-a-answer').get_by_text('Il n’a rien répondu').wait_for()
    page.click('[name="assistant.again"]')
    page.get_by_text('Me voici.').wait_for()
    mission.service.error = 'This request must include the anthropic-workspace-id header'
    ask(mission)
    error = page.locator('.mg-a-error')
    assert 'espace de travail' in error.inner_text() and 'crédit' not in error.inner_text()
    assert error.locator('[name="assistant.setup"]').is_visible()


def test_a_proposal_on_a_mission_is_answered_dropped_and_followed(assisted):
    mission = assisted(RAIN, words('Il pleut.'), OVERCAST, words('Plus de pluie.'), RAIN, words('Il pleut.'))
    page = mission.page
    page.click('[name="assistant.close"]')
    mission.start('blank')
    page.click('[name=assistant]')
    page.evaluate('void (window.before = missionGenerator.store.state)')
    for n in (1, 2):
        ask(mission, 'La pluie')
        page.wait_for_function('n => document.querySelectorAll(".mg-a-card").length === n', arg=n)
    assert page.locator('.mg-a-card').evaluate_all('cards => cards.map(card => card.dataset.status)') == ['old', 'waiting']
    assert page.evaluate('missionGenerator.store.state === before')
    # the hands have nothing to take, and the keys that change the mission do not reach it
    assert not page.locator('.mg-tools').is_visible()
    page.evaluate("document.querySelector('#tapmode [data-tap=wp]').click()")
    assert page.evaluate('document.body.dataset.mgMode') == 'read'
    page.click('[name="assistant.drop"]')
    assert page.evaluate('[missionGenerator.draft, missionGenerator.store.state === before]') == [None, True]
    assert page.evaluate('document.body.dataset.mgMode') == 'edit', 'the map goes back to its mode'
    ask(mission, 'La pluie')
    proposed(mission)
    mission.run('set_briefing', {'title': 'À la main'})
    page.locator('[name="assistant.apply"]').click()
    assert page.evaluate("missionGenerator.store.state.docs.mission && missionGenerator.store.undoLabel") == 'op.assistant'
    assert mission.ask('describe_mission')['mission']['title'] == 'À la main', 'what was done by hand in the meantime stays'


def test_what_goes_wrong_is_said_and_can_be_asked_again(assisted):
    mission = assisted(401, STRIKE, words('Voilà.'), allow='401')
    page = mission.page
    ask(mission)
    error = page.locator('.mg-a-error')
    error.wait_for()
    assert error.locator('p').inner_text().startswith(mission.texts['assistant.error.BAD_KEY'])
    assert KEY not in page.content() and 'what is wrong' not in page.locator('.mg-assistant').inner_text()
    page.click('[name="assistant.setup"]')
    assert page.locator('[name="assistant.key.forget"]').is_visible()
    page.click('[name="assistant.retry"]')
    proposed(mission)
    assert page.locator('.mg-a-error').count() == 0


def test_stop_ends_the_request_and_the_page_goes_on(assisted):
    mission = assisted()
    page = mission.page
    page.context.unroute(SERVICE)
    page.context.route(SERVICE, lambda route: None)             # it never answers
    ask(mission)
    page.click('[name="assistant.stop"]')
    page.locator('.mg-a-error').wait_for()
    assert page.evaluate('[missionGenerator.store, missionGenerator.draft]') == [None, None]
    assert page.locator('[name="assistant.send"]').is_enabled()


# the device as the browser has it: the page sees it through a window of its own
DEVICE = """(() => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const kept = { ...frame.contentWindow.localStorage };
  frame.remove();
  return kept;
})()"""
EVERYWHERE = """async () => {
  const kept = [JSON.stringify(""" + DEVICE + """), JSON.stringify({ ...sessionStorage }), document.cookie, location.href];
  for (const { name } of await indexedDB.databases()) {
    const base = await new Promise(done => { indexedDB.open(name).onsuccess = ({ target }) => done(target.result); });
    for (const store of base.objectStoreNames) {
      const asked = base.transaction(store).objectStore(store).getAll();
      const all = await new Promise(done => { asked.onsuccess = () => done(asked.result); });
      const text = value => value instanceof Uint8Array ? new TextDecoder('latin1').decode(value)
        : value && typeof value === 'object' ? Object.values(value).map(text).join(' ') : String(value);
      kept.push(text(all));
    }
  }
  const fields = [...document.querySelectorAll('input, textarea')].map(field => field.value);
  const { store, work, draft } = missionGenerator;
  const open = JSON.stringify([store.state.meta, work, draft]);
  return [...kept, ...fields, document.documentElement.outerHTML, open].join('\\n');
}"""


def test_the_key_is_in_one_header_to_one_address_and_nowhere_else(assisted):
    mission = assisted(STRIKE, words('Voilà.'), 400, allow='400')
    page, sent, logged = mission.page, [], []
    page.context.on('request', lambda request: sent.append((request.url, request.post_data or '', request.all_headers())))
    page.on('console', lambda message: logged.append(message.text))
    ask(mission)
    proposed(mission)
    page.click('[name="assistant.apply"]')
    page.wait_for_function('missionGenerator.store')
    ask(mission, 'Et puis ?')
    page.locator('.mg-a-error').wait_for()
    page.wait_for_timeout(1500)                                 # the work is kept on the device a moment after a change
    assert KEY not in page.evaluate(EVERYWHERE)
    assert KEY not in '\n'.join(logged)
    assert len(mission.service.asked) == 3
    for url, body, headers in sent:
        assert KEY not in url and KEY not in body
        assert [name for name, value in headers.items() if KEY in value] == (['x-api-key'] if url == SERVICE else []), url
    assert {url for url, _, headers in sent if 'x-api-key' in headers} == {SERVICE}
    # every file that the page gives
    page.click('[name="assistant.close"]')
    for name in ('miz', 'missionPlan', 'package', 'layers'):
        page.locator('.mg-foot .mg-primary').click()
        button = '[name="finish.save"]' if name == 'miz' else f".mg-card:has-text(\"{mission.texts[f'output.{name}.title']}\")"
        with page.expect_download() as given:
            page.locator(button).first.click()
        content = open(given.value.path(), 'rb').read()
        assert content and KEY.encode() not in content, name
        page.keyboard.press('Escape')


def test_the_key_stays_on_the_device_when_it_is_asked_and_goes_at_a_touch(assisted):
    mission = assisted(keep=True)
    page = mission.page
    kept = f'JSON.stringify({DEVICE})'
    assert KEY in page.evaluate(kept)
    other = mission.another_tab(page.url)
    other.page.click('[name=assistant]')
    other.page.click('[name="assistant.settings"]')
    other.page.click('[name="assistant.key.forget"]')
    assert KEY not in page.evaluate(kept) and other.page.locator('[name="assistant.key"]').is_visible()


def test_a_limit_that_is_too_low_is_said_before_anything_goes_out(assisted):
    mission = assisted()
    page = mission.page
    page.click('[name="assistant.settings"]')
    page.locator('[name="assistant.limit"]').evaluate(
        "(field) => { field.value = '0.1'; field.dispatchEvent(new Event('change', { bubbles: true })); }")
    assert '0,25' in page.locator('.mg-a-setup .mg-a-short').inner_text()
    ask(mission)
    error = page.locator('.mg-a-error')
    error.wait_for()
    assert 'rien n’est parti' in error.inner_text() and '0,25' in error.inner_text()
    assert mission.service.asked == [] and page.locator('[name="assistant.setup"]').is_visible()


def test_the_key_does_not_follow_a_service_that_sends_elsewhere(assisted):
    mission = assisted(allow='ERR_FAILED')
    page, elsewhere = mission.page, []
    page.context.route('https://elsewhere.test/**', lambda route: elsewhere.append(route.request) or route.fulfill(
        headers=ANY_ORIGIN, json=words('Bonjour.')))
    page.context.unroute(SERVICE)
    page.context.route(SERVICE, lambda route: route.fulfill(status=204, headers={**ANY_ORIGIN, 'Access-Control-Allow-Headers': '*'})
                       if route.request.method == 'OPTIONS' else
                       route.fulfill(status=307, headers={**ANY_ORIGIN, 'Location': 'https://elsewhere.test/v1/messages'}))
    ask(mission)
    page.wait_for_selector('.mg-a-error')
    assert elsewhere == [] and 'Bonjour.' not in page.inner_text('.mg-a-thread')


def test_erasing_the_key_erases_it_in_every_window(assisted):
    mission = assisted(keep=True)
    page, other = mission.page, mission.page.context.new_page()
    other.goto(page.url)
    other.wait_for_selector('[name=assistant]')
    other.click('[name=assistant]')
    assert other.locator('[name="assistant.ask"]').is_enabled()
    page.click('[name="assistant.settings"]')
    page.click('[name="assistant.key.forget"]')
    other.wait_for_selector('[name="assistant.key"]')
    assert not other.locator('[name="assistant.ask"]').is_enabled()
    assert other.evaluate('JSON.stringify({ ...localStorage })').count('claude_key') == 0


def test_a_proposal_stays_as_it_is_while_he_works_on_what_comes_next(assisted):
    mission = assisted(RAIN, words('Il pleut.'))
    page = mission.page
    ask(mission)
    proposed(mission)
    page.context.unroute(SERVICE)
    held = []
    page.context.route(SERVICE, lambda route: held.append(route))
    ask(mission, 'Et un ciel couvert')
    page.wait_for_selector('.mg-a-working')
    for name in ('assistant.apply', 'assistant.drop'):
        assert page.locator(f'[name="{name}"]').last.is_disabled(), name
    page.click('[name="assistant.stop"]')
    page.wait_for_selector('.mg-a-error')
    assert page.locator('[name="assistant.apply"]').last.is_enabled()


def test_the_window_that_saves_says_what_is_not_in_the_file(assisted):
    mission = assisted(STRIKE, words('Une frappe.'), RAIN, words('Il pleut.'))
    page = mission.page
    ask(mission)
    proposed(mission)
    page.click('[name="assistant.apply"]')
    ask(mission, 'La pluie')
    proposed(mission)
    page.click('[name="assistant.close"]')
    mission.button('foot.finish').click()
    page.wait_for_selector('.mg-finish')
    assert 'proposition de l’assistant attend' in page.inner_text('.mg-finish')


def test_nothing_goes_out_before_something_is_sent(assisted):
    mission = assisted(key=None)
    page, sent = mission.page, []
    page.context.on('request', lambda request: sent.append(request.url))
    assert page.locator('[name="assistant.ask"]').is_disabled() and page.locator('[name="assistant.send"]').is_disabled()
    page.fill('[name="assistant.key"]', 'not a key')
    page.click('[name="assistant.key.use"]')
    assert page.locator('.mg-a-key .mg-refusal').inner_text().endswith(mission.texts['assistant.key.wrong'])
    page.fill('[name="assistant.key"]', KEY)
    page.keyboard.press('Enter')
    page.click('[name="assistant.example.strike"]')
    assert page.input_value('[name="assistant.ask"]') == mission.texts['assistant.example.strike']
    page.locator('.mg-a-body').click()
    assert mission.service.asked == [] and not [url for url in sent if 'anthropic' in url]


def test_without_a_key_by_copy_and_paste(assisted):
    mission = assisted(key=None)
    page = mission.page
    page.click('[name="assistant.how=paste"]')
    ask(mission, 'La pluie')
    text = page.locator('[name="assistant.text"]').input_value()
    assert 'La pluie' in text and 'set_weather {' in text
    page.fill('[name="assistant.answer"]', 'Je réfléchis.')
    page.click('[name="assistant.read"]')
    assert page.locator('.mg-a-paste .mg-refusal').is_visible()
    answer = {'say': 'Il pleut.', 'operations': RAIN['content'][0]['input']['operations']}
    page.fill('[name="assistant.answer"]', f'Voici :\n```json\n{json.dumps(answer)}\n```\nBon vol !')
    page.click('[name="assistant.read"]')
    assert proposed(mission).locator('.mg-a-say').inner_text() == 'Il pleut.'
    page.click('[name="assistant.apply"]')
    assert mission.ask('describe_mission')['mission']['weather']['preset'] == 'RainyPreset1'
    assert mission.service.asked == []


def test_the_panel_speaks_both_languages_and_holds_in_every_theme(assisted):
    mission = assisted(STRIKE, words('Voilà.'))
    page, wrong = mission.page, {}
    ask(mission)
    proposed(mission)
    page.click('[name="assistant.settings"]')
    for theme in THEMES:
        set_theme(page, theme)
        found = page.evaluate(CONTRAST) + page.evaluate(EDGES) + page.evaluate(OVERFLOW)
        if found:
            wrong[theme] = found
    assert wrong == {}
    page.locator('#btn-lang').click()
    assert page.locator('.mg-a-card h3').inner_text().upper() == 'PROPOSAL'
    assert page.locator('.mg-draft-band b').inner_text() == 'Proposal of the assistant.'


def removal(mission):
    """A strike that is applied, then a proposal that takes all of one enemy group away."""
    page = mission.page
    ask(mission)
    proposed(mission)
    page.click('[name="assistant.apply"]')
    foe = page.evaluate("""() => missionGenerator.store.run('list_objects', { kind: 'group', limit: 200 }).items
        .find(({ id }) => missionGenerator.store.run('get_object', { ref: { kind: 'group', id } }).object.side === 'red').id""")
    mission.service.answers += [calls(('change_mission', {'operations': [
        {'op': 'delete_objects', 'input': {'refs': [{'kind': 'group', 'id': foe}], 'evenIfReferenced': True}}]})), words('Parti.')]
    ask(mission, 'Moins')
    proposed(mission)


@pytest.mark.parametrize('size', SIZES)
def test_the_cross_of_what_is_taken_away_says_what_goes(assisted, size):
    width, height, touch = SIZES[size]
    mission = assisted(STRIKE, words('Voilà.'), width=width, height=height, touch=touch)
    page = mission.page
    removal(mission)
    page.click('[name="assistant.close"]')
    cross = page.locator('.mg-mark.mg-gone').first
    assert cross.get_attribute('title').endswith(', retiré')
    cross.tap() if touch else cross.click()
    rows = page.locator('.mg-folded-list button.mg-item')
    if rows.count():
        rows.first.click()
    said = page.locator('.mg-card-map').inner_text()
    assert 'Rouge, ' in said and 'Supprimer' in said, said


def test_a_change_of_language_writes_the_whole_card_again(assisted):
    mission = assisted(STRIKE, words('Voilà.'))
    page = mission.page
    ask(mission)
    card = proposed(mission)
    assert any(line.startswith('Générer') for line in card.locator('[data-part=changes] li').all_inner_texts())
    page.evaluate("document.getElementById('btn-lang').click()")
    lines = card.locator('[data-part=changes] li').all_inner_texts()
    assert any(line.startswith('Generate') for line in lines) and not any('Générer' in line for line in lines), lines


@pytest.mark.parametrize('size', ['tablet', 'phone'])
def test_the_open_sheet_leaves_what_is_proposed_in_sight(assisted, size):
    width, height, touch = SIZES[size]
    mission = assisted(STRIKE, words('Voilà.'), width=width, height=height, touch=touch)
    page = mission.page
    ask(mission)
    proposed(mission)
    page.wait_for_timeout(400)
    objective = page.locator('.mg-mark.mg-proposed[title*="dump"], .mg-mark.mg-proposed[title*="Dépôt"]').first.bounding_box()
    band, sheet = [page.locator(one).bounding_box() for one in ('.mg-draft-band', '.mg-assistant')]
    middle = objective['y'] + objective['height'] / 2
    assert band['y'] + band['height'] < middle < sheet['y'], (band, objective, sheet)


def test_what_cannot_be_done_yet_says_why(assisted):
    mission = assisted(key=None, width=800, height=1090, touch=True)
    page = mission.page
    assert 'il faut une clé' in page.locator('.mg-a-sends').inner_text()
    assert page.locator('[name="assistant.send"]').is_disabled()
    assert 'pas l’abonnement Claude' in page.locator('.mg-a-setup').inner_text()


def test_the_settings_and_the_refusal_say_the_same_lowest_limit(assisted):
    mission = assisted()
    page = mission.page
    page.click('[name="assistant.settings"]')
    for name, value in (('model', 'claude-opus-5-6'), ('limit', '0.1')):
        page.locator(f'[name="assistant.{name}"]').evaluate(
            "(field, value) => { field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); }", value)
    short = page.locator('.mg-a-setup .mg-a-short').inner_text()
    ask(mission)
    error = page.locator('.mg-a-error')
    error.wait_for()
    amount = re.search(r'au moins (\S+)\s\$', short).group(1)
    assert re.search(rf'au moins {amount}\s\$', error.inner_text()), (short, error.inner_text())
