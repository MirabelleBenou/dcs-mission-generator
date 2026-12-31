"""The preview in 3D of a flotilla in the window of the templates: the whole of it, with the names of its ships."""
from editor import TEXTS


def test_the_preview_of_a_flotilla_shows_every_ship_with_its_name(page_with):
    page = page_with().page
    page.evaluate("missionGenerator.session.tool.set('template')")
    window = page.locator('.mg-window')
    if not window.is_visible():
        page.locator('.mg-tools [name="tool-template"]').click()
    window.locator('[name="templates.family=nato"]').click()
    window.locator('[name="templates.role.flotilla"]').click()
    window.get_by_role('radio', name=TEXTS['templates.view.3d']).click()
    window.locator('.mg-plan-3d .mg-3d-label:visible').nth(4).wait_for()
    assert window.locator('.mg-plan-3d .mg-3d-label:visible').count() == 5
    assert TEXTS['templates.in3d.wide'].split('{km}')[0] in window.inner_text()
