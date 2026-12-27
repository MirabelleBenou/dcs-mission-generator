"""The units of the Display menu are those of the whole page: the map, the panel, the ruler and what is drawn."""
from editor import FIELD

DRAWN_NM = 5


def units(desk, *chosen):
    page = desk.page
    page.locator('#btn-display').click()
    for unit in chosen:
        page.locator(f'.dsp-panel [data-un={unit}]').click()
    page.keyboard.press('Escape')


def test_every_distance_of_the_map_and_of_the_panel_follows_the_display_menu(desk):
    battery = desk.ask('add_group', side='red', country='USSR', pos={'x': FIELD[0], 'y': FIELD[1]},
                       units=[{'type': 'Osa 9A33 ln'}])['groupId']
    desk.ask('set_route', groupId=battery, followRoads=False, points=[{'pos': {'x': FIELD[0] + 1500, 'y': FIELD[1]}}])
    desk.choose('group', battery)
    panel, card, threat = (desk.page.locator(at) for at in ('.mg-panel', '.mg-card-map', '.mg-tag:has-text("SA-8 ·")'))
    assert '1,5 km' in panel.inner_text() and 'km' in threat.inner_text()
    units(desk, 'nm', 'ft')
    assert '0,8 NM' in panel.inner_text() and 'NM' in threat.inner_text()
    desk.page.locator('#tapmode [data-tap=read]').click()
    assert '0,8 NM' in card.inner_text()
    units(desk, 'km')
    assert '1,5 km' in card.inner_text() and 'km' in threat.inner_text()


def test_a_drawn_circle_is_read_and_typed_in_the_same_units_and_its_size_does_not_change(desk):
    page = desk.page
    radius = "RPMM.layers().at(-1).items.at(-1).radiusNm"
    page.locator('#tapmode [data-tap=draw]').click()
    page.locator('[data-tool=circle]').click()
    desk.tap(FIELD)
    label = page.locator('.dr-rlab')
    assert label.inner_text() == '9,3 km' and page.evaluate(radius) == DRAWN_NM
    units(desk, 'nm')
    assert label.inner_text() == '5 NM' and page.evaluate(radius) == DRAWN_NM
    units(desk, 'km')
    page.locator('[data-dr=props]:visible').first.click()
    field = page.locator('#dr-f-radius')
    assert page.locator('label[for=dr-f-radius]').inner_text().casefold() == 'rayon (km)' and field.input_value() == '9,3'
    field.fill('20')
    field.press('Tab')
    assert label.inner_text() == '20 km' and abs(page.evaluate(radius) - 20 / 1.852) < 0.001
