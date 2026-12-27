"""What is drawn by hand on the map belongs to the open mission."""
from editor import FIELD, TEXTS

DRAWN = "missionGenerator.store.state.meta.drawings.flatMap(layer => layer.items)"
ON_THE_MAP = "RPMM.layers().flatMap(layer => layer.items).length"


def draw_circle(editor, place=FIELD):
    editor.page.locator('#tapmode [data-tap=draw]').click()
    editor.page.locator('[data-tool=circle]').click()
    editor.tap(place)


def test_a_drawing_is_undone_and_done_again_like_the_rest(editor):
    page = editor.page
    draw_circle(editor)
    assert [item['type'] for item in page.evaluate(DRAWN)] == ['circle'] and page.evaluate(ON_THE_MAP) == 1
    page.get_by_role('button', name=TEXTS['undo.named'].replace('{action}', TEXTS['op.draw'])).click()
    assert page.evaluate(DRAWN) == [] and page.evaluate(ON_THE_MAP) == 0
    editor.redo()
    assert len(page.evaluate(DRAWN)) == 1 and page.evaluate(ON_THE_MAP) == 1


def test_a_drawing_goes_with_its_mission_and_comes_back_with_it(desk):
    page = desk.page
    draw_circle(desk)
    page.get_by_role('button', name=TEXTS['mission.close'], exact=True).click()
    page.wait_for_function('!missionGenerator.store')
    assert page.evaluate(ON_THE_MAP) == 0
    page.get_by_role('button', name=TEXTS['start.blank.title']).click()
    assert page.evaluate(ON_THE_MAP) == 0 and page.evaluate(DRAWN) == []
    page.get_by_role('button', name=TEXTS['mission.close'], exact=True).click()
    page.locator('.mg-kept-line .mg-card').first.click()
    page.wait_for_function('missionGenerator.store')
    assert page.evaluate(ON_THE_MAP) == 1 and page.evaluate('missionGenerator.store.canUndo') is False


def test_drawing_without_a_mission_starts_one_as_editing_does(open_page):
    page = open_page()
    page.locator('#tapmode [data-tap=draw]').click()
    assert page.evaluate('Boolean(missionGenerator.store)') and page.locator('.dr-bar').first.is_visible()
