"""The whole way of the three starts, from the home page to the files, with a mouse and with a finger, at the three usual widths."""
import json
import zipfile

import pytest

from user import open_miz
from test_open_and_keep import give

SCREENS = [(390, 844, True), (1024, 768, True), (1440, 900, False)]
OUTPUTS = {'missionPlan': 'json', 'layers': 'json', 'miz': 'miz'}


def tap(mission, x, y):
    """A finger or a click, by the size of the screen."""
    if mission.touch:
        mission.page.touchscreen.tap(x, y)
    else:
        mission.page.mouse.click(x, y)


def middle(page):
    box = page.locator('#map').bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 3


def names_in(path):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        return archive.read('mission').decode('utf-8')


@pytest.fixture(params=SCREENS, ids=lambda screen: str(screen[0]))
def mission(online, request):
    width, height, touch = request.param
    mission = online(width, height, touch=touch).with_terrain()
    mission.touch = touch
    return mission


def finish(mission):
    """Every file that « Terminer… » gives: its name and its content."""
    if mission.page.locator('[data-tab=mission]:visible').count():
        mission.tab('mission')
    files = {}
    for output, kind in OUTPUTS.items():
        download = give(mission, output)
        assert download.suggested_filename.endswith(kind)
        files[output] = names_in(download.path()) if kind == 'miz' else json.loads(download.path().read_text(encoding='utf-8'))
    return files


def test_generated(mission):
    mission.draw('TIR-3')
    files = finish(mission)
    assert '["Mi-24P"]' in files['miz'] or '"Mi-24P"' in files['miz']
    assert files['missionPlan'] and files['layers']


def test_from_an_empty_map(mission):
    page = mission.page
    mission.start('blank')
    page.locator('.mg-tool-row').get_by_role('radio', name=mission.texts['tool.unit'], exact=True).click()
    page.evaluate("RPMM.map().setView(Object.values(RPMM.dcsToLl('Syria', 40400, 7600)), 13, { animate: false })")
    tap(mission, *middle(page))
    page.wait_for_function("missionGenerator.store.state.docs.mission && missionGenerator.store.canUndo")
    placed = mission.ask('list_objects', kind='group')['items']
    assert len(placed) == 1
    assert placed[0]['name'] in finish(mission)['miz']


def test_from_a_file(mission, small_miz):
    open_miz(mission, small_miz())
    mission.run('set_group', {'groupId': 4, 'name': 'Retouché'})
    assert 'Retouché' in finish(mission)['miz']
