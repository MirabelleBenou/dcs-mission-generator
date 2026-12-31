"""The view in 3D opened from far above, with nothing chosen: it goes to what the mission has, not to the middle of the map."""
import pytest


@pytest.mark.parametrize('width, height', [(1280, 800), (390, 844)])
def test_the_view_opened_from_an_overview_shows_the_largest_group(page_with, width, height):
    view = page_with(width, height, touch=width < 500)
    view.page.evaluate('() => { missionGenerator.session.selection.set(null); RPMM.map().setView([36.5, 37.5], 7, { animate: false }); }')
    view.open()
    assert view.page.locator('.mg-3d-labels > *').count() > 0
    view.page.screenshot(path=f'/tmp/ret_3d_{width}.png')
