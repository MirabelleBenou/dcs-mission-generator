"""The assistant under a finger, with the keyboard of the screen open, and the button of its settings."""
import json

import pytest

from user import ANY_ORIGIN

KEY = 'sk-ant-api03-A-key-that-must-not-leave-0123456789'
SERVICE = 'https://api.anthropic.com/v1/messages'
REPLY = json.dumps({'say': 'Il pleut.', 'operations': [{'op': 'set_weather', 'input': {'mode': 'simple', 'sky': 'rain'}}]})
ASK, ANSWER = '[name="assistant.ask"]', '[name="assistant.answer"]'
#: who answers, the field that the keyboard is open on, the name of the button that is touched, and what shows that it did its work
TOUCHED = {
    'send': ('key', ASK, 'assistant.send', '.mg-a-ask'),
    'paste.make': ('paste', ASK, 'assistant.send', '.mg-a-ask'),
    'paste.read': ('paste', ANSWER, 'assistant.read', '[data-status=waiting]'),
    'key.use': (None, '[name="assistant.key"]', 'assistant.key.use', '[name="assistant.settings"]'),
    'copy': ('paste', ANSWER, 'assistant.copy', None),
    'apply': ('paste', ASK, 'assistant.apply', '[data-status=applied]'),
}
CLICKS = """name => {
  window.clicks = 0;
  document.addEventListener('click', event => { window.clicks += event.target.closest('button')?.name === name; }, true);
}"""


def opened(online, width, height, touch, way):
    """The page with its terrain and the panel of the assistant, by copy and paste, with a key and a service that says yes, or as it is."""
    mission = online(width, height, touch=touch).with_terrain()
    page, sent = mission.page, []

    def answer(route):
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers={**ANY_ORIGIN, 'Access-Control-Allow-Headers': '*'})
        sent.append(route.request)
        said = {'content': [{'type': 'text', 'text': 'Oui.'}], 'stop_reason': 'end_turn',
                'usage': {'input_tokens': 900, 'output_tokens': 30}}
        return route.fulfill(headers=ANY_ORIGIN, json=said)
    page.context.route(SERVICE, answer)
    page.click('[name=assistant]')
    if way == 'paste':
        page.click('[name="assistant.how=paste"]')
    elif way == 'key':
        page.fill('[name="assistant.key"]', KEY)
        page.click('[name="assistant.key.use"]')
    return mission, sent


def keyboard(page, field, width, height):
    """The field is in hand and the window loses the height of a keyboard."""
    page.focus(field)
    page.set_viewport_size({'width': width, 'height': height})
    page.wait_for_selector('html.ui-kb')


@pytest.mark.parametrize('width, height', [(412, 880), (800, 1090)])
@pytest.mark.parametrize('name', TOUCHED)
def test_one_touch_is_enough_with_the_keyboard_open(online, name, width, height):
    way, field, button, shown = TOUCHED[name]
    mission, sent = opened(online, width, height, True, way)
    page = mission.page
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    finger = page.context.new_cdp_session(page)
    target = f'[name="{button}"]'
    if way:
        page.fill(ASK, 'La pluie')
    if name in ('paste.read', 'copy', 'apply'):
        page.tap('[name="assistant.send"]')
        page.fill(ANSWER, REPLY)
    if name == 'apply':
        page.tap('[name="assistant.read"]')
    if name == 'key.use':
        page.fill(field, KEY)
    done = page.locator(shown) if shown else page.get_by_text(mission.texts['assistant.paste.copied'])

    def touch(kind, *points):
        finger.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y} for x, y in points]})

    def press():
        keyboard(page, field, width, height - 360)
        page.locator(target).scroll_into_view_if_needed()
        box = page.locator(target).bounding_box()
        x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        touch('touchStart', (x, y))
        return x, y

    # a finger that slides off the button starts nothing
    x, y = press()
    for step in (1, 2, 3):
        touch('touchMove', (x, y - 40 * step))
    touch('touchEnd')
    page.wait_for_timeout(300)
    assert done.count() == 0 and sent == []
    page.set_viewport_size({'width': width, 'height': height})
    page.evaluate(CLICKS, button)

    # the keyboard leaves between the press and the release: the button is no longer where the finger is
    press()
    page.set_viewport_size({'width': width, 'height': height})
    page.wait_for_selector('html:not(.ui-kb)')
    touch('touchEnd')
    done.first.wait_for()
    page.wait_for_timeout(500)
    assert done.count() == 1 and page.evaluate('window.clicks') == 1 and len(sent) == (name == 'send')
    if name == 'copy':
        assert page.evaluate('navigator.clipboard.readText()') == page.input_value('[name="assistant.text"]')

    # and with nothing but the touch, which moves the focus and with it the sheet
    if name in ('send', 'paste.make'):
        page.fill(field, 'Et le vent')
        keyboard(page, field, width, height - 360)
        page.tap(target)
        page.locator('.mg-a-ask').nth(1).wait_for()
        page.wait_for_timeout(500)
        assert page.locator('.mg-a-ask').count() == 2 and page.evaluate('window.clicks') == 2
        # the keys are as they were
        page.fill(field, 'Et la nuit')
        page.focus(target)
        page.keyboard.press('Enter')
        page.locator('.mg-a-ask').nth(2).wait_for()
        assert page.evaluate('window.clicks') == 3 and len(sent) == (3 if name == 'send' else 0)


@pytest.mark.parametrize('hand', ['finger', 'mouse', 'keys'])
def test_the_button_of_the_settings_brings_them_in_sight_and_gives_the_view_back(online, hand):
    width, height = (800, 1090) if hand == 'finger' else (1280, 650)
    mission = online(width, height, touch=hand == 'finger').with_terrain()
    page = mission.page
    page.click('[name=assistant]')
    settings, body = page.locator('[name="assistant.settings"]'), page.locator('.mg-a-body')
    assert settings.count() == 0, 'they are there of their own: nothing for a button to do'
    page.click('[name="assistant.how=paste"]')
    # what is sent closes the settings
    for n in range(3):
        page.fill('[name="assistant.ask"]', f'La pluie, {n}')
        page.click('[name="assistant.send"]')
    assert page.locator('.mg-a-setup').count() == 0
    body.evaluate('e => { e.scrollTop = 150; }')
    assert body.evaluate('e => e.scrollHeight > e.clientHeight + 300'), 'a long conversation'

    def use():
        if hand == 'finger':
            settings.tap()
        elif hand == 'mouse':
            settings.click()
        else:
            settings.focus()
            page.keyboard.press('Enter' if settings.get_attribute('aria-pressed') == 'false' else 'Space')

    for _ in range(2):
        use()
        assert settings.get_attribute('aria-pressed') == 'true'
        top, place = page.locator('.mg-a-setup').bounding_box()['y'], body.bounding_box()
        assert place['y'] - 1 <= top < place['y'] + 60, (top, place)
        use()
        assert settings.get_attribute('aria-pressed') == 'false' and page.locator('.mg-a-setup').count() == 0
        assert body.evaluate('e => e.scrollTop') == 150
