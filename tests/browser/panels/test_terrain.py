"""The terrain: downloaded once, checked, kept; and what the page says when it cannot be."""
import pytest

from user import ANY_ORIGIN, INDEX, TERRAIN

FAILED = r'Failed to load resource'
STATUS = '.mg-status'


def test_it_is_downloaded_once_and_kept_on_the_device(online, server):
    asked = []

    def answer(route):
        asked.append(route.request.url)
        route.fulfill(body=TERRAIN.read_bytes(), headers=ANY_ORIGIN)
    mission = online(terrain=answer, address=server + 'dcs_mission_generator.html').with_terrain()
    page = mission.page
    assert asked == ['https://raw.githubusercontent.com/MirabelleBenou/dcs-mission-generator/main/data/terrain/' + INDEX['Syria']['file']]
    assert page.locator(STATUS).first.inner_text() == '' and page.evaluate('missionGenerator.terrain.theatre') == 'Syria'
    page.wait_for_timeout(300)
    page.reload()
    page.wait_for_function('window.missionGenerator?.terrain')
    assert len(asked) == 1


def test_its_progress_is_shown(online):
    waiting = []
    mission = online(terrain=lambda route: waiting.append(route))
    line = mission.page.locator(STATUS).first
    line.locator('progress').wait_for()
    assert 'Mo' in line.inner_text() and 'Syrie' in line.inner_text()
    waiting[0].fulfill(body=TERRAIN.read_bytes(), headers=ANY_ORIGIN)
    mission.with_terrain()
    assert line.inner_text() == ''


@pytest.mark.parametrize('why, answer', [
    ('network', lambda route: route.abort()),
    ('network', lambda route: route.fulfill(status=404, headers=ANY_ORIGIN)),
    ('network', lambda route: route.fulfill(body=TERRAIN.read_bytes()[:1000], headers=ANY_ORIGIN)),
    ('otherBytes', lambda route: route.fulfill(body=TERRAIN.read_bytes()[:-1] + b'?', headers=ANY_ORIGIN)),
    ('otherBytes', lambda route: route.fulfill(body=TERRAIN.read_bytes() + b'more', headers=ANY_ORIGIN)),
])
def test_a_download_that_fails_says_why_and_the_page_goes_on(online, why, answer):
    mission = online(terrain=answer, allow=FAILED)
    line = mission.page.locator(STATUS).first
    mission.button('terrain.choose').wait_for()
    assert mission.text(f'terrain.why.{why}') in line.inner_text() and INDEX['Syria']['file'] in line.inner_text()
    assert (mission.button('terrain.retry').count() == 1) == (why == 'network')
    mission.start('blank')
    assert mission.run('add_group', {'side': 'red', 'country': 'USSR', 'pos': {'x': 0, 'y': 0}, 'units': [{'type': 'T-55'}]})
    mission.tab('mission')
    assert mission.text('check.GROUND_NOT_LOOKED_AT.wrong') in mission.page.locator('.mg-checks').inner_text()


def test_the_file_can_be_chosen_by_hand_and_is_checked_as_well(online, tmp_path):
    mission = online(terrain=lambda route: route.abort(), allow=FAILED)
    page, line = mission.page, mission.page.locator(STATUS).first
    fixture = TERRAIN.parent.parent.parent / 'tests' / 'fixtures' / 'terrain' / 'jablah.mgt'
    cut = tmp_path / 'cut.mgt'
    cut.write_bytes(TERRAIN.read_bytes()[:100000])
    text = tmp_path / 'notes.txt'
    text.write_text('not a terrain')
    for path, why in ((text, 'notATerrain'), (cut, 'truncated'), (fixture, 'otherFile'), (TERRAIN, None)):
        with page.expect_file_chooser() as chooser:
            mission.button('terrain.choose').click()
        chooser.value.set_files(path)
        if why:
            line.get_by_text(mission.text(f'terrain.why.{why}')).wait_for()
    mission.with_terrain()
    assert line.inner_text() == ''


def test_a_device_with_no_room_left_says_so_and_the_terrain_serves_all_the_same(online):
    full = """IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };"""
    mission = online(script=full).with_terrain()
    mission.page.locator('#toast', has_text=mission.text('terrain.notKept.noRoom')).wait_for()
