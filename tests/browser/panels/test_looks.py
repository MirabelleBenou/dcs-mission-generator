"""Every screen of a generated mission, measured: nothing overflows, every text is readable, a finger finds its place."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme

WIDTHS = [360, 390, 768, 1024, 1440]


def screens(mission):
    """Shows one after the other what a user can bring to the screen, everything unfolded, and gives the name of each."""
    page = mission.page
    items = mission.ask('list_objects', kind='group', limit=200)['items']
    red = [item for item in items if item['side'] == 'red' and item['category'] == 'vehicle']
    flight = next(item for item in items if item['category'] == 'helicopter')
    longest = max(red, key=lambda item: len(mission.group(item['id'])['route']))
    mission.select_nothing()
    mission.tab('mission')
    mission.unfold()
    folded = page.locator('.mg-set button[aria-expanded=false]')
    while folded.count():
        folded.first.click()
    yield 'list'
    mission.edit()
    for name, id in (('route', longest['id']), ('flight', flight['id'])):
        mission.select('group', id)
        mission.tab('mission')
        mission.unfold()
        yield name
    told = mission.ask('add_task', groupId=flight['id'], index=0, task='attackGroup', params={'targetId': longest['id']})
    mission.field(f'task.0.{told["taskIndex"]}').click()
    mission.unfold()
    yield 'task'
    mission.field('task.onMap').click()
    page.locator('.mg-pick').wait_for()
    yield 'pick'
    page.keyboard.press('Escape')
    mission.field(f'task.0.{told["taskIndex"]}').click()
    mission.select('unit', mission.group(longest['id'])['units'][0]['id'])
    mission.unfold()
    yield 'unit'
    mission.select_nothing()
    for tab in ('triggers', 'settings', 'briefing'):
        mission.tab(tab)
        mission.unfold()
        yield tab
    mission.tab('mission')
    mission.unfold()
    mission.in_panel('list.changeOrder').click()
    mission.unfold()
    yield 'order'
    for genre in ('support', 'airDefence'):
        mission.field(f'order.genre={genre}').click()
        yield f'order of {genre}'
    mission.button('order.back').click()
    page.locator('.mg-foot .mg-primary').click()
    yield 'finish'
    page.keyboard.press('Escape')


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width', WIDTHS)
def test_nothing_overflows_and_every_text_is_readable(online, width, language):
    mission = online(width, 844 if width < 768 else 900, language=language).with_terrain().draw('TIR-3', fighters=True, friendly=True)
    wrong = {}                                                    # what is wrong, and where it was seen
    for screen in screens(mission):
        for theme in THEMES:
            set_theme(mission.page, theme)
            for found in mission.page.evaluate(OVERFLOW) + mission.page.evaluate(CONTRAST):
                wrong.setdefault(found, []).append(f'{theme}, {screen}')
    assert not wrong, '\n'.join(f'{found}: {len(places)} times, first in {places[0]}' for found, places in wrong.items())


@pytest.mark.parametrize('width', [390, 1024])
def test_a_finger_has_44_pixels_everywhere(online, width):
    mission = online(width, 844, touch=True).with_terrain().draw('TIR-3', fighters=True, friendly=True)
    assert {screen: small[:4] for screen in screens(mission) if (small := mission.page.evaluate(SMALL_TARGETS))} == {}
