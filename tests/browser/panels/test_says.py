"""What the page says of what it does: a refusal in its field, a step undone, the aircraft of a flight, the save, the language, the wind."""
import re

import pytest

INVALID = "field => [field.value, field.getAttribute('aria-invalid'), field === document.activeElement]"
TOAST = '#toast.show'


def drawn(online, width=1440, height=900, touch=False, language='fr'):
    mission = online(width, height, touch=touch, language=language).with_terrain()
    mission.start('generate')
    mission.order('TIR-1')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    return mission


def flight_in_hand(mission):
    mission.edit()
    mission.tab('mission')
    mission.page.locator('.mg-panel .mg-item', has_text='FLT-01').first.click()
    mission.tab('mission')
    mission.unfold()


def test_a_refused_number_stays_marked_with_the_caret_until_it_is_typed_again(online):
    mission = drawn(online)
    flight_in_hand(mission)
    field, page = mission.field('point.1.speed'), mission.page
    for leaves in ('Tab', 'Enter'):
        field.fill('99999')
        page.keyboard.press(leaves)
        page.wait_for_timeout(60)
        assert field.evaluate(INVALID) == ['99999', 'true', True], leaves
        why = page.locator(f"[id='{field.get_attribute('aria-describedby')}']")
        assert why.is_visible() and '400' in why.inner_text()
        page.keyboard.type('9')
        assert field.get_attribute('aria-invalid') == 'false' and not why.is_visible()
    # a hand that touches another field goes there; the first one waits, marked
    field.fill('99999')
    mission.field('point.2.speed').click()
    page.wait_for_timeout(60)
    assert field.evaluate(INVALID) == ['99999', 'true', False]
    field.fill('200')
    page.keyboard.press('Enter')
    assert mission.field('point.1.speed').evaluate(INVALID)[:2] != ['200', 'true']


def test_the_aircraft_of_a_flight_change_together_and_undoing_says_so(online):
    mission = drawn(online)
    flight_in_hand(mission)
    page, toast = mission.page, mission.page.locator(TOAST)
    types = lambda: page.evaluate("missionGenerator.session.selection.get().id") and [
        unit['type'] for unit in mission.group(mission.chosen()['id'])['units']]
    assert types() == ['Mi-24P'] * 4
    mission.choose('flight.type', 'Mi-8MT')
    page.wait_for_function("document.querySelector('#toast.show')")
    assert types() == ['Mi-8MT'] * 4 and 'livrée' in toast.inner_text()
    toast.get_by_role('button').click()
    undone = mission.text('undone', action=mission.text('op.type'))
    assert types() == ['Mi-24P'] * 4 and toast.inner_text() == undone and toast.get_by_role('button').count() == 0
    page.locator('.mg-commands [name=redo]').click()
    assert types() == ['Mi-8MT'] * 4 and toast.inner_text() == mission.text('redone', action=mission.text('op.type'))


def test_what_was_put_is_no_longer_said_once_it_is_undone(online):
    mission = drawn(online)
    mission.tab('mission')
    mission.button('order.again').click()
    toast = mission.page.locator(TOAST)
    toast.get_by_role('button').first.wait_for()
    said = toast.inner_text()
    mission.page.keyboard.press('Control+z')
    assert toast.inner_text() != said and toast.inner_text().startswith(mission.text('undone', action='')) and '{' not in toast.inner_text()


@pytest.mark.parametrize('size', [(1440, 900, False), (390, 844, True)])
def test_the_mission_is_the_full_button_of_the_save_and_the_page_says_where_it_goes(online, size):
    mission = drawn(online, *size)
    page, window = mission.page, mission.page.locator('.mg-window')
    mission.button('foot.finish').click()
    assert window.locator('.mg-primary').evaluate_all('all => all.map(one => one.name)') == ['finish.save']
    assert window.locator('.mg-primary').is_visible() and not window.locator('.mg-next').is_visible()
    with page.expect_download() as given:
        window.locator('.mg-primary').click()
    next_step = window.locator('.mg-next')
    next_step.wait_for()
    assert given.value.suggested_filename in next_step.inner_text() and r'Saved Games\DCS\Missions' in next_step.inner_text()


def test_a_briefing_in_the_other_language_is_said_and_written_again(online, tmp_path):
    mission = drawn(online)
    page = mission.page
    mission.tab('briefing')
    line = page.locator('.mg-briefing .mg-line').first
    line.click()
    page.locator('.mg-briefing textarea').fill('Rendez-vous sur 251.')
    mission.button('briefing.save').click()
    mission.button('foot.finish').click()
    with page.expect_download() as given:
        page.locator('[name="finish.save"]').click()
    path = tmp_path / 'french.miz'
    given.value.save_as(path)
    english = online(language='en').with_terrain()
    page = english.page
    page.evaluate('missionGenerator.closeMission && null')
    with page.expect_file_chooser() as chooser:
        english.start('open')
    chooser.value.set_files(path)
    page.wait_for_function('missionGenerator.store')
    english.tab('briefing')
    article, notice = page.locator('.mg-briefing'), page.locator('.mg-notice', has=page.locator('[name="briefing.rewrite"]'))
    assert 'Retour à' in article.inner_text() and english.text('briefing.fromFile', lang='French') in notice.inner_text()
    page.locator('[name="briefing.rewrite"]').click()
    page.wait_for_timeout(60)
    said = article.inner_text()
    assert 'Back to' in said and 'Retour à' not in said and 'Rendez-vous sur 251.' in said and notice.count() == 0


@pytest.mark.parametrize('width', [1024, 1280, 1440, 1920])
def test_the_editing_bar_is_one_line_from_1024_px_and_loses_no_button(online, width):
    mission = drawn(online, width)
    flight_in_hand(mission)
    page, line = mission.page, mission.page.locator('.mg-tool-options')
    assert line.evaluate("line => line.offsetHeight < 72 && line.scrollWidth <= line.clientWidth")
    names = ['choose-base', 'choose-points', 'choose-duplicate', 'choose-delete']
    assert all(line.locator(f'[name={name}]').count() == 1 for name in names)
    hidden = [name for name in names if not line.locator(f'[name={name}]').is_visible()]
    if hidden:
        page.locator('[name="tools.more"]').click()
        assert all(line.locator(f'[name={name}]').is_visible() for name in names)
        page.keyboard.press('Escape')
        assert not line.locator(f'[name={hidden[0]}]').is_visible() and mission.chosen()
    assert bool(hidden) == (width < 1440)


def test_a_wind_says_both_its_senses_and_its_arrow_points_where_it_blows(online):
    mission = drawn(online)
    mission.tab('settings')
    mission.unfold()
    mission.page.locator('[name="weather.mode=preset"]').click()
    mission.fill('wind.0.speed', 12)
    field, line = mission.field('wind.0.from'), mission.page.locator('.mg-wind').first
    field.fill('70')
    assert '250°' in line.inner_text(), 'while it is typed'
    mission.page.keyboard.press('Enter')
    assert mission.field('wind.0.from').input_value() == '070'
    assert line.locator('.mg-wind-to svg').evaluate("svg => svg.style.transform") == 'rotate(250deg)'
    head = mission.page.locator('[data-fold="settings.weather"] .ui-fold-head').inner_text()
    assert re.search(r'vent de 070°, 12.kt', head), head


@pytest.mark.parametrize('size', [(1440, 900, False), (390, 844, True)])
def test_the_first_mission_is_told_in_five_steps(online, size):
    page = online(*size[:2], touch=size[2]).page
    page.locator('[name=about]').click()
    page.locator('[name="about.first"]').click()
    steps = page.locator('.mg-first > li')
    assert steps.count() == 5 and steps.locator('svg').count() == 5
    assert steps.evaluate_all('all => all.every(one => one.scrollWidth <= one.clientWidth && one.innerText.trim().length > 40)')


def test_the_home_page_offers_to_generate_only_once(online):
    mission = online()
    assert mission.page.get_by_role('button', name=re.compile('^Générer')).count() == 1
