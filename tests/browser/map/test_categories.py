"""The buttons of categories above the long lists, and the flotilla that the preview in 3D shows whole."""
from editor import TEXTS

SHOWN = """() => [...document.querySelectorAll('.tbm-panel .tbm-opt:not(.tbm-off)')].map(line => line.textContent)"""


def open_units(desk):
    desk.page.evaluate("missionGenerator.session.tool.set('unit')")
    desk.page.locator('.mg-field:has([name="tool-type"]) .tbm-trigger').click()
    return desk.page.locator('.tbm-panel')


def category(panel, name):
    return panel.locator(f'[name="tool-type.category.{name}"]')


def test_the_units_open_on_the_category_of_the_type_in_hand_and_keep_the_last_one(desk):
    panel = open_units(desk)
    assert category(panel, 'tank').get_attribute('aria-pressed') == 'true'
    assert 'T-72B' in desk.page.evaluate(SHOWN)
    category(panel, 'ship').click()
    shown = desk.page.evaluate(SHOWN)
    assert 'T-72B' not in shown and any('CV-59' in line for line in shown)
    category(panel, 'all').click()
    assert len(desk.page.evaluate(SHOWN)) > 300
    category(panel, 'ship').click()
    desk.page.keyboard.press('Escape')
    assert category(open_units(desk), 'ship').get_attribute('aria-pressed') == 'true'


def test_the_keyboard_goes_from_the_search_to_the_buttons_and_searches_in_the_category(desk):
    panel = open_units(desk)
    desk.page.keyboard.press('Tab')
    assert desk.page.evaluate('document.activeElement.name') == 'tool-type.category.tank'
    desk.page.keyboard.press('ArrowRight')
    assert category(panel, 'carrier').get_attribute('aria-pressed') == 'true'
    category(panel, 'artillery').click()
    panel.locator('.tbm-q').fill('CHAP_M142_ATACMS_M39A1')        # the identifier still finds what now has a name
    [line] = desk.page.evaluate(SHOWN)
    assert 'M142' in line and 'CHAP' not in line
