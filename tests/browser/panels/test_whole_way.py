"""The whole way of the three starts, from the home page to the files, with a mouse and with a finger, at the three usual widths."""
import json
import re
import zipfile

import pytest

from user import open_miz
from test_open_and_keep import give

SCREENS = [(390, 844, True), (1024, 768, True), (1440, 900, False)]
OUTPUTS = {'missionPlan': '_Mission_Plan.json', 'layers': '_calques.json', 'miz': '.miz'}
DATED = r'_\d{4}-\d\d-\d\d_\d{4}'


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


def finish(mission, name):
    """What each file that « Sauvegarder… » gives holds. All have the name of the mission, then the day and the hour."""
    if mission.page.locator('[data-tab=mission]:visible').count():
        mission.tab('mission')
    files = {}
    for output, kind in OUTPUTS.items():
        download = give(mission, output)
        assert re.fullmatch(re.escape(name) + DATED + re.escape(kind), download.suggested_filename)
        files[output] = names_in(download.path()) if kind == '.miz' else json.loads(download.path().read_text(encoding='utf-8'))
    return files


def test_generated(mission):
    mission.draw('TIR-3')
    mission.run('set_briefing', {'title': 'Tonnerre lointain'})
    files = finish(mission, 'Tonnerre_lointain')
    assert '["Mi-24P"]' in files['miz'] or '"Mi-24P"' in files['miz']
    assert files['missionPlan'] and files['layers'] and files['missionPlan']['version'].startswith('MG-V')
    flights = [flight['name'] for flight in mission.ask('list_objects', kind='group')['items'] if flight['name'].startswith('FLT-')]
    package = give(mission, 'package')
    assert re.fullmatch('Tonnerre_lointain' + DATED + '_paquet.json', package.suggested_filename)
    packed = [flight['groupName'] for flight in json.loads(package.path().read_text(encoding='utf-8'))['flights']]
    assert packed and packed == flights[:len(packed)]
    mission.page.locator('.mg-foot .mg-primary').click()
    mission.page.locator('.mg-window [data-fold="finish.more"] .ui-fold-head').click()
    with mission.page.expect_download() as download:
        mission.page.locator('.mg-window').get_by_role('button', name=mission.texts['output.packages.title']).click()
    assert re.fullmatch('Tonnerre_lointain' + DATED + f'_{flights[0]}.json', download.value.suggested_filename)


def test_from_an_empty_map(mission):
    page = mission.page
    mission.start('blank')
    page.locator('.mg-tool-row').get_by_role('radio', name=mission.texts['tool.unit'], exact=True).click()
    page.evaluate("RPMM.map().setView(Object.values(RPMM.dcsToLl('Syria', 40400, 7600)), 13, { animate: false })")
    tap(mission, *middle(page))
    page.wait_for_function("missionGenerator.store.state.docs.mission && missionGenerator.store.canUndo")
    placed = mission.ask('list_objects', kind='group')['items']
    assert len(placed) == 1
    assert placed[0]['name'] in finish(mission, 'mission')['miz']


def test_from_a_file(mission, small_miz):
    path = small_miz()
    open_miz(mission, path)
    mission.run('set_group', {'groupId': 4, 'name': 'Retouché'})
    assert 'Retouché' in finish(mission, path.stem)['miz']


# ---- the briefing in the .miz

def dcs_texts(path):
    """The texts that DCS shows before a mission: the situation, and the task of each side."""
    with zipfile.ZipFile(path) as archive:
        mission, dictionary = (archive.read(name).decode('utf-8') for name in ('mission', 'l10n/DEFAULT/dictionary'))

    def text(field):
        key = re.search(rf'\["{field}"\] = "(\w*)"', mission)[1]
        return re.search(rf'\["{key}"\] = "((?:[^"\\]|\\.)*)"', dictionary, re.S)[1].replace('\\\n', '\n')
    return {field: text(field) for field in ('descriptionText', 'descriptionBlueTask', 'descriptionRedTask')}


def test_the_miz_of_a_mission_of_ours_carries_its_briefing(online):
    mission = online().with_terrain().draw('TIR-3')
    page = mission.page
    mission.tab('briefing')
    page.locator('.mg-briefing section').nth(1).locator('.mg-line').first.click()
    page.locator('.mg-briefing textarea').fill('Deux canons au nord.')
    mission.in_panel('briefing.save').click()
    # a threat is in columns on the screen: its sentence, the one that the file has, is the title of its line
    said = page.locator('.mg-line').evaluate_all("all => all.map(e => (e.closest('.mg-threats') ? e.title : e.innerText))")
    lines = [line.replace('\u00a0', ' ').replace('\u202f', ' ') for line in said]
    before = page.evaluate('() => { window.before = missionGenerator.store.state; return missionGenerator.store.undoLabel; }')
    texts = dcs_texts(give(mission).path())
    assert lines[0] in texts['descriptionText'] and 'Deux canons au nord.' in texts['descriptionBlueTask']
    assert all(line in texts['descriptionText'] + texts['descriptionBlueTask'] for line in lines)
    assert texts['descriptionRedTask'] == ''
    assert page.evaluate('missionGenerator.store.state === before') and page.evaluate('missionGenerator.store.undoLabel') == before


def retouched(path, old, new):
    """The mission as the DCS editor would give it back, with a text that somebody changed."""
    result = path.with_name('retouched.miz')
    with zipfile.ZipFile(path) as archive, zipfile.ZipFile(result, 'w', zipfile.ZIP_DEFLATED) as copy:
        for info in archive.infolist():
            content = archive.read(info)
            if info.filename == 'l10n/DEFAULT/dictionary':
                assert content.count(old.encode()) == 1
                content = content.replace(old.encode(), new.encode())
            copy.writestr(info.filename, content)
    return result


def test_a_mission_of_ours_comes_back_as_it_was_and_says_what_was_changed_elsewhere(online, tmp_path):
    mission = online().with_terrain().draw('TIR-3')
    page, path = mission.page, tmp_path / 'ours.miz'
    page.evaluate("missionGenerator.setWork({ intel: 'none' })")
    give(mission).save_as(path)
    open_miz(mission, path)
    page.wait_for_function("missionGenerator.work.fileName === 'ours'")
    assert page.evaluate('missionGenerator.work.intel') == 'none'
    assert dcs_texts(give(mission).path()) == dcs_texts(path)

    changed = retouched(path, 'La défense de l’objectif n’est pas renseignée.', 'Le chef le dira.')
    open_miz(mission, changed)
    page.wait_for_function("missionGenerator.work.fileName === 'retouched'")
    mission.run('set_date_time', {'startS': 32400})
    page.locator('.mg-foot .mg-primary').click()
    window = page.locator('.mg-window')
    assert window.locator('[name=ownBriefing]').is_checked() is False
    assert mission.text('finish.briefing.changed', what=mission.text('finish.briefing.blueTask')) in window.inner_text()
    page.keyboard.press('Escape')
    assert dcs_texts(give(mission).path()) == dcs_texts(changed)


def test_the_briefing_of_a_file_stays_unless_the_user_says_otherwise(online, small_miz):
    mission, path = online(), small_miz()
    open_miz(mission, path)
    page = mission.page
    mission.run('set_group', {'groupId': 4, 'name': 'Retouché'})
    page.locator('.mg-foot .mg-primary').click()
    box = page.locator('.mg-window [name=ownBriefing]')
    assert box.is_checked() is False and mission.text('finish.briefing.replace') in page.locator('.mg-window').inner_text()
    page.keyboard.press('Escape')
    assert dcs_texts(give(mission).path()) == dcs_texts(path)
    page.locator('.mg-foot .mg-primary').click()
    box.set_checked(True)
    page.keyboard.press('Escape')
    replaced = dcs_texts(give(mission).path())
    assert replaced['descriptionText'] != dcs_texts(path)['descriptionText'] and 'CONTEXTE' in replaced['descriptionText']
