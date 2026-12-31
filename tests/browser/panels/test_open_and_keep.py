"""Opening a mission, keeping the work, giving it back: nothing that the user did is lost, nothing that they did not do changes."""
import zipfile

import pytest

from user import ANY_ORIGIN, TERRAIN, open_miz

BROKEN_STORAGE = "Object.defineProperty(window, 'indexedDB', { value: undefined });"


def contents(path):
    with zipfile.ZipFile(path) as archive:
        return {info.filename: archive.read(info) for info in archive.infolist()}


def give(mission, output='miz'):
    """The file of an output of « Sauvegarder… »."""
    mission.page.locator('.mg-foot .mg-primary').click()
    with mission.page.expect_download() as download:
        name = mission.texts['output.miz.save' if output == 'miz' else f'output.{output}.title']
        mission.page.locator('.mg-window').get_by_role('button', name=name).click()
    mission.page.keyboard.press('Escape')
    return download.value


KEPT = """async () => {
  const database = await new Promise(done => { const r = indexedDB.open('mission-generator'); r.onsuccess = () => done(r.result); });
  const all = database.transaction('work').objectStore('work').getAll();
  return new Promise(done => { all.onsuccess = () => done(all.result.map(({ id, title }) => ({ id, title }))); });
}"""


def wait_kept(page, title):
    """The work keeps itself a moment after the last change."""
    for _ in range(100):
        if {'id': page.evaluate('missionGenerator.work.id'), 'title': title} in page.evaluate(KEPT):
            return
        page.wait_for_timeout(100)
    raise AssertionError(f'{title} is not kept')


def test_a_mission_opened_and_given_back_untouched_is_the_same(online, small_miz):
    mission, path = online(), small_miz()
    open_miz(mission, path)
    page = mission.page
    assert mission.text('list.untouched') in page.locator('.mg-heading p').inner_text()
    file = give(mission)
    assert contents(file.path()) == contents(path) and file.suggested_filename.endswith('.miz')


def test_ctrl_s_opens_what_gives_the_files_with_what_was_being_typed(online):
    mission = online()
    page, windows = mission.page, mission.page.locator('.mg-window')
    page.keyboard.press('Control+s')
    assert windows.count() == 0                                  # there is no mission to give
    mission.start('blank')
    mission.tab('settings')
    mission.field('settings.name').fill('Pont de nuit')
    page.keyboard.press('Control+s')
    windows.get_by_role('heading', name=mission.text('finish.title')).wait_for()
    page.keyboard.press('Control+s')
    assert windows.count() == 1
    page.keyboard.press('Escape')
    assert windows.count() == 0
    mission.tab('mission')
    assert 'Pont de nuit' in page.locator('.mg-heading').inner_text()


def test_what_is_given_reads_back_as_what_was_on_the_screen(online, small_miz, tmp_path):
    mission = online().with_terrain()
    open_miz(mission, small_miz())
    page = mission.page
    mission.tab('settings')
    mission.fill('settings.name', 'Deux « ponts »')
    mission.run('move_objects', {'refs': [{'kind': 'group', 'id': 4}], 'byBearingDeg': 90, 'byDistanceM': 200})
    look = "() => JSON.stringify([missionGenerator.store.state.meta.groups, document.querySelector('.mg-heading h2').textContent])"
    mission.tab('mission')
    before, path = page.evaluate(look), tmp_path / 'again.miz'
    give(mission).save_as(path)
    open_miz(mission, path)
    page.wait_for_function('missionGenerator.work.fileName === "again"')
    assert page.evaluate(look) == before


@pytest.mark.parametrize('start', ['file', 'blank'])
def test_reloading_the_page_brings_the_work_back(online, server, small_miz, start):
    mission = online(address=server + 'dcs_mission_generator.html').with_terrain()
    page = mission.page
    if start == 'file':
        open_miz(mission, small_miz())
    else:
        mission.start('blank')
    mission.run('set_briefing', {'title': 'Gardée'})
    wait_kept(page, 'Gardée')
    page.reload()
    page.wait_for_function('window.missionGenerator?.store')
    mission.tab('mission')
    assert page.locator('.mg-heading h2').inner_text() == 'Gardée' and not page.evaluate('missionGenerator.store.canUndo')


def test_a_file_of_ours_that_was_changed_before_the_page_was_loaded_again_is_still_a_changed_one(online, server, tmp_path):
    mission = online(address=server + 'dcs_mission_generator.html').with_terrain().draw('TIR-1')
    page, path = mission.page, tmp_path / 'ours.miz'
    give(mission).save_as(path)
    open_miz(mission, path)
    page.wait_for_function("missionGenerator.work.fileName === 'ours'")
    page.wait_for_timeout(1500)                                        # what nobody touched is kept as it came
    assert contents(give(mission).path()) == contents(path)
    mission.run('set_briefing', {'title': 'Autre nom'})
    mission.run('set_date_time', {'startS': 9 * 3600})
    wait_kept(page, 'Autre nom')
    page.reload()
    page.wait_for_function('window.missionGenerator?.store')
    mission.with_terrain()
    assert b'9 h, heure locale' in contents(give(mission).path())['l10n/DEFAULT/dictionary'].replace('\u00a0'.encode(), b' ')


# the works of the device as a version before 0.3 left them: nothing says whether they were changed
AS_BEFORE = """async () => {
  const database = await new Promise(done => { const r = indexedDB.open('mission-generator'); r.onsuccess = () => done(r.result); });
  const store = database.transaction('work', 'readwrite').objectStore('work');
  const all = await new Promise(done => { const r = store.getAll(); r.onsuccess = () => done(r.result); });
  await Promise.all(all.map(({ layersFor, ...work }) => new Promise(done => {
    store.put({ ...work, touched: false }, work.id).onsuccess = done;
  })));
  return all.map(({ touched }) => touched);
}"""


def test_a_work_that_an_older_version_kept_is_given_with_its_briefing_up_to_date(online, server, tmp_path):
    mission = online(address=server + 'dcs_mission_generator.html').with_terrain().draw('TIR-1')
    page, path = mission.page, tmp_path / 'ours.miz'
    give(mission).save_as(path)
    open_miz(mission, path)
    page.wait_for_function("missionGenerator.work.fileName === 'ours'")
    mission.run('set_briefing', {'title': 'Autre nom'})
    mission.run('set_date_time', {'startS': 9 * 3600})
    wait_kept(page, 'Autre nom')
    assert True in page.evaluate(AS_BEFORE)
    page.reload()
    page.wait_for_function('window.missionGenerator?.store')
    mission.with_terrain()
    assert page.evaluate('missionGenerator.isTouched()')
    assert b'9 h, heure locale' in contents(give(mission).path())['l10n/DEFAULT/dictionary'].replace('\u00a0'.encode(), b' ')


def test_closing_keeps_the_work_and_the_home_page_offers_it(online, server):
    mission = online(address=server + 'dcs_mission_generator.html')
    page, close = mission.page, mission.button('mission.close')
    mission.start('blank')
    close.click()
    assert page.locator('.mg-home').is_visible() and page.locator('.mg-kept').count() == 0       # nobody touched it
    for title in ('Un', 'Deux <b>'):
        mission.start('blank')
        mission.run('set_briefing', {'title': title})
        close.click()
        page.locator('.mg-home').wait_for()
    names = page.locator('.mg-kept-line b')
    assert names.all_inner_texts() == ['Deux <b>', 'Un']
    names.last.click()
    page.wait_for_function('missionGenerator.store')
    assert page.locator('.mg-heading h2').inner_text() == 'Un'
    close.click()
    mission.button('home.kept.remove', name='Un').click()
    mission.button('home.kept.verb').click()
    page.wait_for_function("document.querySelectorAll('.mg-kept-line').length === 1")
    assert names.all_inner_texts() == ['Deux <b>']


def test_when_nothing_can_be_kept_the_page_says_so_and_asks_before_a_loss(online):
    mission = online(script=BROKEN_STORAGE).with_terrain()
    page, close = mission.page, mission.button('mission.close')
    mission.start('blank')
    close.click()
    assert page.locator('.mg-home').is_visible()                                                # nothing would be lost
    mission.start('blank')
    mission.run('set_briefing', {'title': 'Un'})
    page.locator('.mg-status', has_text=mission.text('keep.failed.title')).wait_for()
    close.click()
    page.locator('#ui-confirm').get_by_text(mission.text('mission.close.title')).wait_for()
    page.keyboard.press('Escape')
    assert page.locator('.mg-heading h2').inner_text() == 'Un'
    close.click()
    mission.button('mission.close.verb').click()
    page.locator('.mg-home').wait_for()


@pytest.mark.parametrize('name, content, code', [('photo', b'\x89PNG not a mission', 'NOT_A_ZIP'), ('coupee', None, 'DAMAGED')])
def test_a_file_that_is_no_mission_is_refused_in_one_sentence(online, small_miz, tmp_path, name, content, code):
    mission, path = online(), tmp_path / f'{name}.miz'
    path.write_bytes(content or small_miz().read_bytes()[:500])
    with mission.page.expect_file_chooser() as chooser:
        mission.page.locator('#btn-open').click()
    chooser.value.set_files(path)
    mission.page.locator('#toast', has_text=mission.text(f'refusal.{code}')).wait_for()
    assert mission.page.evaluate('missionGenerator.store') is None


def test_a_mission_of_another_theatre_opens_without_its_ground_and_says_it(online, small_miz):
    mission = online().with_terrain()
    page = mission.page
    open_miz(mission, small_miz('Ailleurs', theatre='Kola'))
    line = page.locator('.mg-status', has_text=mission.text('terrain.bare.text'))
    line.wait_for()
    assert page.evaluate('[RPMM.state().theatre, missionGenerator.terrain.isBare]') == ['Kola', True]
    assert mission.run('set_group', {'groupId': 4, 'name': 'Chars'})
    mission.tab('settings')
    mission.fill('settings.name', 'À Kola')
    assert contents(give(mission).path())['theatre'] == b'Kola'
    mission.tab('mission')
    mission.button('mission.close').click()
    page.wait_for_function('!missionGenerator.store')
    assert page.evaluate('RPMM.state().theatre') == 'Kola' and line.is_visible(), 'the map stays where it was, as for the others'
    page.locator('[aria-controls=tbm-list-theatre]').click()
    page.locator('#tbm-list-theatre').get_by_role('option', name='Syrie').click()
    page.wait_for_function("missionGenerator.terrain?.theatre === 'Syria'")
    assert not line.is_visible()


def test_a_map_that_cannot_be_drawn_is_refused(online, small_miz):
    mission = online()
    with mission.page.expect_file_chooser() as chooser:
        mission.page.locator('#btn-open').click()
    chooser.value.set_files(small_miz('Irak', theatre='Iraq'))
    mission.page.locator('#toast', has_text='Iraq').or_(mission.page.locator('#toast', has_text='Irak')).first.wait_for()
    assert mission.page.evaluate('missionGenerator.store') is None


def test_leaving_right_after_a_change_asks_until_it_is_kept(online, server):
    mission = online(address=server + 'dcs_mission_generator.html')
    page, asked = mission.page, []
    page.on('dialog', lambda dialog: (asked.append(dialog.type), dialog.dismiss()))
    mission.start('blank')
    mission.tab('settings')
    mission.fill('settings.name', 'Pressée')
    page.evaluate("void setTimeout(() => location.reload(), 0)")
    wait_kept(page, 'Pressée')
    assert asked == ['beforeunload']
    page.reload()
    page.wait_for_function('window.missionGenerator?.store')


# ---- where the page puts what it says, and the focus

COVERED = """() => {
  const toast = document.querySelector('#toast').getBoundingClientRect();
  const over = other => other.width > 0 && toast.left < other.right && other.left < toast.right && toast.top < other.bottom
    && other.top < toast.bottom;
  const inSight = button => {
    const { x, y, width, height } = button.getBoundingClientRect(), under = document.elementsFromPoint(x + width / 2, y + height / 2);
    return button.contains(under.find(element => !element.closest('#toast')));
  };
  return [...document.querySelectorAll('.mg-foot button, .mg-bottom button, .mg-tools button')]
    .filter(button => over(button.getBoundingClientRect()) && inSight(button)).map(button => button.textContent);
}"""


@pytest.mark.parametrize('width', [360, 390, 768, 1024, 1440])
def test_a_message_covers_no_button_of_the_foot_nor_of_the_bar(online, width):
    mission = online(width, 844, touch=width < 1024).with_terrain().draw('TIR-1')
    page = mission.page
    toast = page.locator('#toast.show')

    def says(run):
        run()
        toast.wait_for()
        page.wait_for_timeout(400)                                # it slides in
        assert page.evaluate(COVERED) == [], toast.inner_text()
    says(lambda: mission.button('order.again').click())
    if width < 1024:
        page.locator('[data-tab=map]:visible').click()
        assert page.evaluate(COVERED) == []
        mission.tab('mission')
    mission.run('delete_objects', {'refs': [{'kind': 'group', 'id': item['id']} for item in
                                            mission.ask('list_objects', kind='group', limit=200)['items']]})
    page.evaluate("""missionGenerator.session.run('set_group', { groupId: 9999, name: 'x' }, 'op.rename')""")      # a refusal
    says(lambda: None)


@pytest.mark.parametrize('width', [390, 1440])
def test_after_an_empty_map_the_keyboard_is_on_the_first_tool(online, width):
    mission = online(width, 844)
    mission.page.get_by_role('button', name=mission.texts['start.blank.title']).focus()
    mission.page.keyboard.press('Enter')
    assert mission.page.evaluate("document.activeElement.textContent") == mission.texts['tool.choose']


def test_the_terrain_that_comes_leaves_the_keyboard_on_the_button_that_it_was_on(online):
    held = []
    mission = online(390, 844, terrain=lambda route: held.append(route))
    mission.page.get_by_role('button', name=mission.texts['start.blank.title']).focus()
    while not held:
        mission.page.wait_for_timeout(20)
    held[0].fulfill(body=TERRAIN.read_bytes(), headers=ANY_ORIGIN)
    mission.with_terrain().page.keyboard.press('Enter')
    assert mission.page.evaluate("document.activeElement.textContent") == mission.texts['tool.choose']


# ---- one work in two tabs

def two_tabs(online, server):
    """The same work in two tabs of one browser, each with a change of its own: the first one is written."""
    first = online(address=server + 'dcs_mission_generator.html').with_terrain()
    first.start('blank')
    first.run('set_briefing', {'title': 'Le premier'})
    wait_kept(first.page, 'Le premier')
    second = first.another_tab(server + 'dcs_mission_generator.html')
    second.page.locator('.mg-kept button').first.click()
    second.page.wait_for_function('missionGenerator.store')
    first.run('set_briefing', {'title': 'Changé par le premier'})
    wait_kept(first.page, 'Changé par le premier')
    second.run('set_briefing', {'title': 'Changé par le second'})
    second.page.locator('.mg-status', has_text=second.text('keep.other.title')).wait_for()
    assert 'Changé par le premier' in [work['title'] for work in second.page.evaluate(KEPT)]
    return first, second


@pytest.mark.parametrize('choice, titles', [('both', ['Changé par le premier', 'Changé par le second']),
                                            ('mine', ['Changé par le second']), ('theirs', ['Changé par le premier'])])
def test_a_second_tab_never_writes_over_the_first_without_asking(online, server, choice, titles):
    _first, second = two_tabs(online, server)
    second.button(f'keep.other.{choice}').click()
    second.page.wait_for_timeout(1000)
    assert sorted(work['title'] for work in second.page.evaluate(KEPT)) == titles
    assert second.page.locator('.mg-status', has_text=second.text('keep.other.title')).count() == 0
    second.tab('mission')
    assert second.page.locator('.mg-heading h2').inner_text() == titles[-1]
    second.page.reload()
    second.page.wait_for_function('window.missionGenerator?.store')
    second.tab('mission')
    assert second.page.locator('.mg-heading h2').inner_text() == titles[-1]


NO_LOCKS = "Object.defineProperty(navigator, 'locks', { value: undefined });"


def new_work(mission, title):
    """From the page of any work: that one is closed, and a new one is kept."""
    if mission.page.evaluate('Boolean(missionGenerator.store)'):
        mission.tab('mission')
        mission.button('mission.close').click()
        mission.page.locator('.mg-home').wait_for()
    mission.start('blank')
    mission.run('set_briefing', {'title': title})
    wait_kept(mission.page, title)


@pytest.mark.parametrize('script', [None, NO_LOCKS])
def test_a_tab_never_erases_what_another_one_has_just_kept(online, server, script):
    address = server + 'dcs_mission_generator.html'
    first = online(address=address, script=script)
    new_work(first, 'Long travail')
    other = first.another_tab(address)
    for i in range(4):
        new_work(other, f'Ancien {i}')
    late = first.another_tab(address)                             # it reads the five works now
    first.run('set_briefing', {'title': 'Trois heures plus tard'})
    wait_kept(first.page, 'Trois heures plus tard')
    new_work(late, 'Nouveau')
    late.page.wait_for_timeout(500)
    titles = [work['title'] for work in late.page.evaluate(KEPT)]
    assert 'Trois heures plus tard' in titles and 'Ancien 0' not in titles


def test_the_work_that_a_tab_has_open_stays_however_old_it_is(online, server):
    address = server + 'dcs_mission_generator.html'
    first = online(address=address)
    new_work(first, 'Long travail')
    other = first.another_tab(address)
    for i in range(6):
        new_work(other, f'Autre {i}')
    other.page.wait_for_timeout(500)
    titles = [work['title'] for work in other.page.evaluate(KEPT)]
    assert 'Long travail' in titles and 'Autre 0' not in titles


def test_a_work_that_another_tab_erased_is_said_before_it_is_closed(online, server):
    address = server + 'dcs_mission_generator.html'
    first = online(address=address)
    new_work(first, 'Effacé ailleurs')
    other = first.another_tab(address)
    other.button('home.kept.remove', name='Effacé ailleurs').click()
    other.button('home.kept.verb').click()
    other.page.wait_for_function("!document.querySelector('.mg-kept-line')")
    first.tab('mission')
    first.button('mission.close').click()
    first.page.locator('#ui-confirm').get_by_text(first.text('mission.close.title')).wait_for()
    first.page.keyboard.press('Escape')
    first.page.locator('.mg-status', has_text=first.text('keep.failed.erased')).wait_for()
    first.run('set_briefing', {'title': 'Gardé de nouveau'})
    wait_kept(first.page, 'Gardé de nouveau')
