"""The view in 3D: it opens where one looks, follows the page, gives back what is chosen in it, and leaves nothing behind."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from sight import FIELD, GROUND_M


def test_it_opens_on_the_chosen_group_with_the_ground_of_dcs_and_the_map_on_it(page_with):
    view = page_with()
    view.select('group', view.tanks)
    view.open()
    assert f'{int(GROUND_M)} m' in view.card().replace('\xa0', ' ')
    assert '3 × T-72B' in view.card()
    assert view.text('view3d.lack.map') not in view.notes() and view.text('view3d.lack.relief.coarse') not in view.notes()


def test_without_a_network_it_opens_and_says_what_is_missing(page_with):
    view = page_with(network=False)
    view.open()
    for lack in ('map', 'relief.coarse'):
        assert view.text(f'view3d.lack.{lack}') in view.notes()


def test_a_terrain_that_comes_while_it_loads_is_taken(page_with):
    view = page_with(network=False)
    said = view.page.evaluate("""async () => {
      const { terrain } = missionGenerator, notes = () => document.querySelector('.mg-3d-notes').textContent;
      missionGenerator.setTerrain(null);
      document.querySelector('.mg-commands [name=view3d]').click();
      missionGenerator.setTerrain(terrain);
      while (!document.querySelector('.mg-3d-commands [name="view3d.all"]:enabled')) await new Promise(done => setTimeout(done, 50));
      return notes();
    }""")
    assert view.text('view3d.lack.relief.coarse') in said


def test_what_is_chosen_in_the_view_is_chosen_everywhere_and_the_other_way(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open()
    truck = view.units(view.truck)[0]['id']
    view.view.locator('.mg-3d-card header button').click()
    assert view.chosen() is None
    for ref in ({'kind': 'group', 'id': view.truck}, {'kind': 'unit', 'id': truck}):
        view.still().click()                                      # the view still looks at the truck
        assert view.chosen() == {**ref, 'point': None, 'alone': False}
    tank = view.units(view.tanks)[1]['id']
    view.select('unit', tank)
    assert view.text('view3d.unitOf', place=2, count=3) in view.card()
    view.press('all')
    view.view.locator('.mg-3d-label', has_text='Truck').click()
    assert view.chosen()['id'] == view.truck


def test_the_whole_comes_first_then_the_group_then_the_unit_and_escape_goes_back(page_with):
    view, (x, y) = page_with(), FIELD
    piece = lambda category, kind, dx: {'category': category, 'units': [{'type': kind, 'pos': {'x': x + 400 + dx, 'y': y}}]}
    launcher, truck, _ = view.run('place_template', templateId='east-sa8', level='normal', side='red', country='USSR', threatPoints=3,
                                  groups=[piece('vehicle', 'Osa 9A33 ln', 60), piece('vehicle', 'Ural-375', 0),
                                          piece('static', 'FARP Tent', -60)])['groupIds']
    view.select('group', launcher)
    view.open()                                                   # the truck is in the middle of the site
    whole, alone = {'kind': 'group', 'id': launcher, 'alone': False}, {'kind': 'group', 'id': truck, 'alone': True}
    unit = {'kind': 'unit', 'id': view.units(truck)[0]['id'], 'alone': False}
    for step in (whole, alone, unit):
        view.click()
        assert view.chosen() == {**step, 'point': None}
    for step in (alone, whole):
        view.page.keyboard.press('Escape')
        assert view.chosen() == {**step, 'point': None}
    assert view.text('view3d.again.site') in view.card()
    view.page.keyboard.press('Escape')
    assert view.chosen() is None and view.view.is_visible()


def test_on_a_phone_what_is_in_hand_is_above_the_card_and_the_scale(page_with):
    view = page_with(390, 844, touch=True)
    view.select('group', view.truck)
    view.open()
    truck = {**view.chosen(), 'point': None}
    whole, scale = view.view.bounding_box(), view.view.locator('.mg-3d-ruler').bounding_box()['y']
    middle = whole['y'] + whole['height'] / 2
    seen = (whole['y'] + scale) / 2 - middle
    view.view.locator('.mg-3d-card header button').click()
    view.still().click(dy=seen)
    assert view.chosen() == truck, 'it was not in the middle of what they leave'
    # what the hand put lower, where they come back, comes up once it is chosen
    view.view.locator('.mg-3d-card header button').click()
    x = whole['width'] / 2
    view.page.mouse.move(x, middle + seen)
    view.page.mouse.down(button='right')
    view.page.mouse.move(x, scale - 40, steps=4)
    view.page.mouse.up(button='right')
    name = view.still().view.locator('.mg-3d-label', has_text='Truck').bounding_box()
    under_name = name['y'] + name['height'] + 30
    assert under_name > scale
    view.click(dy=under_name - middle)
    assert view.chosen() == truck
    view.click(dy=scale - 24 - middle)
    assert view.chosen()['kind'] == 'unit'


def test_the_name_of_a_group_gives_it_back_when_one_of_its_units_is_in_hand(page_with):
    view = page_with()
    view.select('unit', view.units(view.tanks)[1]['id'])
    view.open()
    name = view.view.locator('.mg-3d-label', has_text='Tanks')
    name.click()
    assert view.chosen() == {'kind': 'group', 'id': view.tanks, 'point': None, 'alone': False}
    assert not name.is_visible() and view.text('view3d.again.group') in view.still().card()


def test_a_change_made_elsewhere_shows_at_once(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open()
    view.run('rotate_objects', refs=[{'kind': 'group', 'id': view.truck}], headingDeg=90)
    assert view.text('view3d.heading', heading='090°') in view.card()
    drawn = view.still().page.evaluate('window.drawn')
    view.run('delete_objects', refs=[{'kind': 'group', 'id': view.truck}])
    assert view.text('view3d.touch') in view.card()
    assert view.still().page.evaluate('window.drawn') > drawn
    view.page.evaluate('missionGenerator.store.undo()')
    view.press('all')
    assert view.view.locator('.mg-3d-label', has_text='Truck').is_visible()


def test_it_goes_where_the_chosen_thing_is_when_that_is_off_the_table(page_with):
    view = page_with()
    far = view.run('add_group', side='blue', country='USA', name='Far', pos={'x': FIELD[0] + 4000, 'y': FIELD[1]},
                   units=[{'type': 'M-1 Abrams'}])['groupId']
    view.open()
    assert view.text('view3d.touch') in view.card()
    view.select('group', far)
    view.page.wait_for_function("document.querySelector('.mg-3d-card h3')")
    view.ready()
    assert 'Far' in view.card()


def test_from_a_unit_and_from_a_helicopter_it_says_what_one_sees(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open()
    view.press('unit')
    assert view.text('view3d.overUnit', up='3 m') in view.sight()
    view.press('helicopter')
    said = [view.text(key) for key in ('view3d.inSight', 'view3d.hidden.building', 'view3d.hidden.ground', 'view3d.hidden.trees')]
    assert any(text in view.sight() for text in said) and '2 km' in view.sight()
    view.view.locator('[name="view3d.distance+"]').click()
    view.view.locator('[name="view3d.distance+"]').click()
    assert '3 km' in view.still().sight()
    view.press('helicopter')                                      # the same button goes back to the table
    assert not view.view.locator('.mg-3d-sight').is_visible()


def test_a_flight_is_seen_at_its_altitude(page_with):
    view = page_with()
    x, y = FIELD
    flight = view.run('add_flight', side='blue', country='USA', type='F-16C_50', count=1, player=False, start='air', pos={'x': x, 'y': y},
                      route=[{'pos': {'x': x, 'y': y + 9000}, 'altM': 2000}])['groupId']
    view.run('set_waypoint', groupId=flight, index=0, altM=2000, altRef='MSL')
    view.select('group', flight)
    view.open()
    above = f'{2000 - int(GROUND_M):,}'.replace(',', ' ')
    assert f'{above} m' in view.card().replace('\xa0', ' ')


def test_the_keyboard_turns_comes_closer_and_steps_back(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open()
    scale = view.view.locator('.mg-3d-ruler b')
    before = scale.inner_text()
    for _ in range(12):
        view.page.keyboard.press('-')
    assert view.still() and scale.inner_text() != before
    needle = view.view.locator('[name="view3d.north"] svg')
    turned = needle.get_attribute('style')
    view.page.keyboard.press('ArrowLeft')
    assert view.still() and needle.get_attribute('style') != turned
    view.press('unit')
    view.page.keyboard.press('Escape')
    assert view.still() and view.chosen() is not None and not view.view.locator('.mg-3d-sight').is_visible()
    view.page.keyboard.press('Escape')
    assert view.chosen() is None
    view.page.keyboard.press('Escape')
    assert view.view.count() == 0
    assert view.page.evaluate('document.activeElement.name') == 'view3d'


def test_nothing_is_drawn_while_nothing_moves(page_with):
    view = page_with()
    view.open()
    drawn = view.page.evaluate('window.drawn')
    assert drawn > 0
    view.page.wait_for_timeout(1200)
    assert view.page.evaluate('window.drawn') == drawn


def test_twenty_five_times_in_a_row_and_nothing_stays_behind(page_with):
    view = page_with(width=1024, height=600)
    counts = view.page.context.new_cdp_session(view.page)
    counts.send('Performance.enable')

    def left():
        counts.send('HeapProfiler.collectGarbage')
        found = {item['name']: item['value'] for item in counts.send('Performance.getMetrics')['metrics']}
        return found['Nodes'], found['JSEventListeners'], found['JSHeapUsedSize'] / 1e6

    def once():
        view.open()
        view.view.locator('[name="view3d.close"]').click()
        assert view.view.count() == 0

    for _ in range(3):                                            # what is made once for all is made
        once()
    nodes, listeners, megabytes = left()
    for _ in range(22):
        once()
    now = left()
    assert view.page.evaluate('asked.length') == 25
    assert view.page.evaluate('contexts().every(context => context.isContextLost())')
    assert now[0] <= nodes + 50 and now[1] <= listeners + 5 and now[2] < megabytes + 8, (nodes, listeners, megabytes, now)
    assert view.page.evaluate("document.querySelectorAll('.mapwrap > [inert]').length") == 0


def test_the_view_comes_back_when_the_device_has_taken_its_context(page_with):
    view = page_with()
    view.open()
    view.page.evaluate("""async () => {
      const lose = contexts().at(-1).getExtension('WEBGL_lose_context');
      lose.loseContext();
      await new Promise(done => setTimeout(done, 300));
      window.drawn = 0;
      lose.restoreContext();
    }""")
    view.page.wait_for_function('window.drawn > 0')
    assert view.page.evaluate('contexts().at(-1).getError()') == 0


def test_a_device_without_webgl_reads_a_sentence_and_goes_back(page_with):
    view = page_with(script="""
      const usual = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
        return kind.startsWith('webgl') ? null : usual.call(this, kind, ...options);
      };""")
    view.page.locator('.mg-commands [name=view3d]').click()
    assert view.notes() == view.text('view3d.noWebgl')
    view.view.locator('[name="view3d.close"]').click()
    assert view.view.count() == 0


def test_it_goes_away_with_the_mission(page_with):
    view = page_with()
    view.open()
    view.page.evaluate('missionGenerator.closeMission()')
    assert view.view.count() == 0
    assert view.page.evaluate('contexts().every(context => context.isContextLost())')


@pytest.mark.parametrize('width, height, touch', [(360, 740, True), (740, 360, True), (768, 1024, True), (1440, 900, False)])
def test_its_words_are_readable_and_its_buttons_large_enough(page_with, width, height, touch):
    view = page_with(width, height, touch=touch)
    view.select('group', view.tanks)
    view.open()
    wrong = set()
    for step in ('all', 'helicopter'):
        view.press(step)
        for theme in THEMES:
            set_theme(view.page, theme)
            view.still()
            in_view = [found for found in view.page.evaluate(CONTRAST) + view.page.evaluate(OVERFLOW) if 'mg-3d' in found]
            wrong |= {f'{step}, {theme}: {found}' for found in in_view}
        small = view.page.evaluate(SMALL_TARGETS)
        wrong |= {f'{step}: small: {found}' for found in small if 'mg-3d-label' not in found}      # a name has room around it for a finger
    assert not wrong, '\n'.join(sorted(wrong))


def test_in_another_language_it_is_written_again(page_with):
    view = page_with()
    view.select('group', view.tanks)
    view.open()
    view.page.evaluate("setLang('en')")
    view.page.wait_for_function("document.querySelector('.mg-3d-card').textContent.includes('From the unit')")
    assert 'Tap again: a single unit.' in view.card()
    view.select('unit', view.units(view.tanks)[0]['id'])
    assert 'unit 1 of 3' in view.card()
