"""A template in 3D, in the window where it is chosen: the stage of the view, and only as long as the window is open."""


def test_a_template_is_seen_in_3d_and_gives_the_context_back(page_with):
    page = page_with()
    mission = page.page
    mission.locator('.mg-tool-row').get_by_role('radio', name=page.text('tool.template'), exact=True).click()
    window = mission.locator('.mg-window')
    assert mission.evaluate('window.drawn') == 0                 # nothing is asked of the device before the user asks for it
    window.locator('[name="templates.view=3d"]').click()
    page.still()
    canvas = window.locator('.mg-plan-3d canvas')
    assert mission.evaluate('window.drawn') > 0 and canvas.is_visible()
    drawn = canvas.screenshot()
    window.get_by_role('radio', name='SA-8').click()
    page.still()
    assert canvas.screenshot() != drawn                          # another template, another picture, in the same canvas
    still = mission.evaluate('window.drawn')
    mission.wait_for_timeout(300)
    assert mission.evaluate('window.drawn') == still
    lost = canvas.evaluate_handle('canvas => canvas.getContext("webgl2")')
    window.locator('[name="templates.view=above"]').click()
    assert window.locator('.mg-plan').is_visible() and canvas.count() == 0
    mission.keyboard.press('Escape')
    assert lost.evaluate('context => context.isContextLost()')


def test_a_device_without_webgl_says_so_and_keeps_the_plan(page_with):
    script = """const askAgain = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
        return kind === 'webgl2' ? null : askAgain.call(this, kind, ...options);
      };"""
    page = page_with(script=script)
    page.page.locator('.mg-tool-row').get_by_role('radio', name=page.text('tool.template'), exact=True).click()
    window = page.page.locator('.mg-window')
    window.locator('[name="templates.view=3d"]').click()
    window.get_by_text(page.text('view3d.noWebgl')).wait_for()
    window.locator('[name="templates.view=above"]').click()
    assert window.locator('.mg-plan').is_visible()
