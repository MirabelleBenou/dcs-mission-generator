"""The scripts of the user, in the settings: chosen on the device, in an order that a finger or two buttons change."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme

HARMLESS, CURIOUS = 'x = 1\n', '-- é\nif io then io.open("a") end\n'


@pytest.fixture
def scripts(online):
    """scripts(width, …): the section open, in a new mission."""
    def start(*size, **options):
        mission = online(*(size or (1440, 900)), **options).with_terrain()
        mission.start('blank')
        mission.tab('settings')
        mission.fold('settings.scripts')
        return mission
    return start


@pytest.fixture
def give(tmp_path):
    """give(mission, {name: text}): the user chooses these files."""
    def choose(mission, files):
        for name, text in files.items():
            (tmp_path / name).write_text(text, encoding='utf-8')
        before = listed(mission)
        with mission.page.expect_file_chooser() as chooser:
            mission.field('scripts.add').click()
        chooser.value.set_files([tmp_path / name for name in files])
        return before
    return choose


def listed(mission):
    return [(script['name'], script['loadAt']) for script in mission.ask('list_triggers')['scripts']]


def names(mission):
    return [name for name, _ in listed(mission)]


def wait_for(mission, names_wanted):
    mission.page.wait_for_function("""wanted => JSON.stringify(missionGenerator.store.run('list_triggers', {}).scripts
      .map(({ name }) => name)) === JSON.stringify(wanted)""", arg=names_wanted)


def step(mission, gesture, label):
    if mission.page.locator('.mg-commands').is_visible():
        return mission.step(gesture, label)

    def then_to_the_map():
        gesture()
        mission.tab('map')
    mission.step(then_to_the_map, label)
    mission.tab('settings')


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_several_files_at_once_and_what_a_check_saw(scripts, give, size):
    mission = scripts(*size, touch=size[0] == 390)
    step(mission, lambda: give(mission, {'Ma base (1).lua': HARMLESS, 'Été à deux.lua': CURIOUS}), 'op.addScript')
    wait_for(mission, ['Ma base (1).lua', 'Ete a deux.lua'])
    panel = mission.page.locator('[data-fold="settings.scripts"]').inner_text()
    assert mission.text('scripts.server') in panel
    assert mission.text('warning.NEEDS_CLOSED_LIBRARY', libraries='io', line=2) in panel
    assert mission.summary('settings.scripts') == '2 fichiers'
    files = mission.page.evaluate('missionGenerator.store.state.files.map(({ name }) => name)')
    assert 'l10n/DEFAULT/Ete a deux.lua' in files


def test_a_file_that_dcs_could_not_read_changes_nothing(scripts, give):
    mission = scripts()
    give(mission, {'bon.lua': HARMLESS, 'cassé.lua': 'if x then\n'})
    toast = mission.page.locator('#toast')
    mission.page.wait_for_function("document.querySelector('#toast').textContent.includes('casse.lua')")
    assert 'ligne 2' in toast.text_content() and listed(mission) == []


def test_a_new_version_takes_the_place_of_the_old_one(scripts, give):
    mission = scripts()
    give(mission, {'a.lua': HARMLESS, 'b.lua': HARMLESS})
    wait_for(mission, ['a.lua', 'b.lua'])
    mission.step(lambda: give(mission, {'a.lua': CURIOUS}), 'op.addScript')
    assert names(mission) == ['a.lua', 'b.lua']
    assert 'io' in mission.page.locator('.mg-script').first.inner_text()


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_the_order_and_the_hour(scripts, give, size):
    mission = scripts(*size, touch=size[0] == 390)
    give(mission, {name: HARMLESS for name in ('a.lua', 'b.lua', 'c.lua')})
    wait_for(mission, ['a.lua', 'b.lua', 'c.lua'])
    step(mission, lambda: mission.field('script.a.lua.down').click(), 'op.scriptOrder')
    assert names(mission) == ['b.lua', 'a.lua', 'c.lua']
    step(mission, lambda: drag(mission, 2, 0), 'op.scriptOrder')
    assert names(mission) == ['c.lua', 'b.lua', 'a.lua']
    step(mission, lambda: mission.field('script.c.lua=afterLibraries').click(), 'op.script')
    assert listed(mission) == [('b.lua', 'start'), ('a.lua', 'start'), ('c.lua', 'afterLibraries')]
    assert mission.field('script.c.lua.up').is_disabled()                                   # those that wait come after the others
    step(mission, lambda: mission.field('script.b.lua.remove').click(), 'op.removeScript')
    assert names(mission) == ['a.lua', 'c.lua']


def drag(mission, start, end):
    """Takes a line by its grip and puts it on another one."""
    page, grips = mission.page, mission.page.locator('.mg-script-grip')
    grips.nth(start).scroll_into_view_if_needed()
    middle = lambda i: (lambda box: (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2))(grips.nth(i).bounding_box())
    (x, y), (_, to) = middle(start), middle(end)
    if page.evaluate('navigator.maxTouchPoints') == 0:
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x, (y + to) / 2)
        page.mouse.move(x, to - 12)
        return page.mouse.up()
    finger = page.context.new_cdp_session(page)
    for kind, points in (('touchStart', [y]), ('touchMove', [(y + to) / 2]), ('touchMove', [to - 12]), ('touchEnd', [])):
        finger.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': at} for at in points]})


def test_a_few_lines_of_lua_are_a_file_that_loads_last(scripts, give):
    mission = scripts()
    mission.step(lambda: mission.fill('scripts.lines', 'x = 2'), 'op.addScript')
    give(mission, {'a.lua': HARMLESS})
    wait_for(mission, ['a.lua', 'mission_lines.lua'])
    assert mission.page.locator('.mg-script').count() == 1 and mission.field('scripts.lines').input_value() == 'x = 2'
    mission.fill('scripts.lines', 'x = = 2')
    assert mission.field('scripts.lines').get_attribute('aria-invalid') == 'true'
    mission.step(lambda: mission.fill('scripts.lines', ''), 'op.removeScript')
    assert names(mission) == ['a.lua']


@pytest.mark.parametrize('width', [360, 1440])
def test_nothing_overflows_and_every_text_is_readable(scripts, give, width):
    mission, wrong = scripts(width, 844, touch=width < 768), {}
    give(mission, {'un_nom_de_script_vraiment_tres_long_pour_un_telephone.lua': CURIOUS, 'b.lua': HARMLESS})
    mission.page.locator('.mg-script').nth(1).wait_for()
    if small := mission.page.evaluate(SMALL_TARGETS):
        wrong[str(small[:4])] = ['small']
    for theme in THEMES:
        set_theme(mission.page, theme)
        for found in mission.page.evaluate(OVERFLOW) + mission.page.evaluate(CONTRAST):
            wrong.setdefault(found, []).append(theme)
    assert not wrong, wrong
