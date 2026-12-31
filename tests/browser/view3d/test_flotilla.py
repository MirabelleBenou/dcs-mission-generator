"""The preview in 3D in the window of the templates: a flotilla with the names of its ships, a battery with a name for each sort."""
import re

from editor import TEXTS


def test_the_preview_of_a_flotilla_shows_every_ship_with_its_name(page_with):
    page = page_with().page
    page.evaluate("missionGenerator.session.tool.set('template')")
    window = page.locator('.mg-window')
    if not window.is_visible():
        page.locator('.mg-tools [name="tool-template"]').click()
    window.locator('[name="templates.family=nato"]').click()
    window.locator('[name="templates.role.flotilla"]').click()
    # seen from above, ships of one type are named once, and the name says how many they are
    seen = window.locator('.mg-plan text').all_text_contents()
    assert any(re.match(r'[2-9] × ', one) for one in seen), seen
    window.get_by_role('radio', name=TEXTS['templates.view.3d']).click()
    window.locator('.mg-plan-3d .mg-3d-label:visible').nth(4).wait_for()
    assert window.locator('.mg-plan-3d .mg-3d-label:visible').count() == 5
    assert TEXTS['templates.in3d.wide'].split('{km}')[0] in window.inner_text()


def test_a_battery_names_each_sort_once_and_says_nothing_of_a_view_from_above(page_with):
    page = page_with().page
    page.evaluate("missionGenerator.session.tool.set('template')")
    window = page.locator('.mg-window')
    if not window.is_visible():
        page.locator('.mg-tools [name="tool-template"]').click()
    window.locator('[name="templates.family=east"]').click()
    window.locator('[name="templates.role.samMedium"]').click()
    window.locator('[data-template="east-sa6"]').click()
    above = TEXTS['templates.above']
    assert above in window.inner_text()
    sorts = window.locator('.mg-plan text:not(.mg-plan-ruler)').all_text_contents()
    launchers = [one for one in sorts if re.match(r'[2-9] × ', one)]
    assert launchers, sorts
    window.get_by_role('radio', name=TEXTS['templates.view.3d']).click()
    window.locator('.mg-plan-3d .mg-3d-label:visible').nth(1).wait_for()
    names = window.locator('.mg-plan-3d .mg-3d-label').all_text_contents()
    assert len(names) == len(set(names)) > 1 and set(launchers) <= set(names), names
    assert window.locator('.mg-plan-3d .mg-3d-label:visible').count() == len(names)
    assert above not in window.inner_text()
