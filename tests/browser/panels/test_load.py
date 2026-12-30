"""« Emport… »: the window where a flight is armed, on the aircraft seen from the front, with a mouse, a finger and the keyboard."""
import pytest

from checks import THEMES, set_theme
from flights import payloads, put_flight, weapons
from test_open_and_keep import give
from user import open_miz

BOTH = pytest.mark.parametrize('width, height, touch', [(1440, 900, False), (390, 844, True)], ids=['mouse', 'finger'])


class Window:
    """The window of the loadout, as its user has it."""

    def __init__(self, mission, touch=False):
        self.mission, self.touch, self.element = mission, touch, mission.page.locator('.mg-window')
        self.press(mission.field('load.open'))
        if self.element.locator('.mg-craft-view').count():
            self.element.locator('.mg-craft-view > svg:not(.mg-craft-points)').wait_for()

    def press(self, target):
        target.tap() if self.touch else target.click()

    def named(self, name):
        return self.element.locator(f'[name="{name}"]')

    def arm(self, station, clsid):
        """Touches a station, then a weapon of its list."""
        if self.named(f'cell.{station}').get_attribute('aria-pressed') != 'true':
            self.press(self.named(f'cell.{station}'))
        self.press(self.named(f'weapon.{clsid}'))

    def symmetric(self, on):
        if self.named('points.all').is_visible():
            self.press(self.named('points.all'))
        self.named('load.symmetric').set_checked(on)

    def choose(self, name, value):
        self.named(name).evaluate("""(list, value) => {
          list.value = value;
          list.dispatchEvent(new Event('change', { bubbles: true }));
        }""", value)


def test_every_drawing_has_its_stations_on_it(new_flight):
    mission = new_flight()
    wrong = mission.page.evaluate("""async () => {
      const { types, drawings } = MG_VIEWS, sizes = {}, wrong = [];
      const holder = document.body.appendChild(document.createElement('div'));
      for (const [name, packed] of Object.entries(drawings)) {
        const bytes = Uint8Array.from(atob(packed), letter => letter.charCodeAt(0));
        const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
        holder.innerHTML = text;
        const { x, y, width, height } = holder.firstElementChild.getBBox();
        sizes[name] = { x, y, width, height, view: holder.firstElementChild.viewBox.baseVal };
        const drawn = [...holder.querySelectorAll('path')].reduce((sum, path) => sum + path.getAttribute('d').length, 0);
        if (drawn < 4000) wrong.push(`${name}: empty`);
      }
      const stationsOf = MG_DATA['data/tables/pylons.json'].types;
      for (const [type, { drawing, size: [w, h], stations }] of Object.entries(types)) {
        const { x, y, width, height, view } = sizes[drawing], near = w * .04;
        if (Math.abs(view.width - w) > .1 || Math.abs(view.height - h) > .1) wrong.push(`${type}: size`);
        for (const [station, [sx, sy]] of Object.entries(stations)) {
          if (!(station in stationsOf[type].stations)) wrong.push(`${type} ${station}: not in our table`);
          if (sx < x - near || sx > x + width + near || sy < y - near || sy > y + height + near) wrong.push(`${type} ${station}: beside`);
        }
      }
      holder.remove();
      return [Object.keys(drawings).length, Object.keys(types).length, wrong];
    }""")
    assert wrong == [33, 45, []]


@pytest.mark.parametrize('type, opposite', [('F-4E-45MC', {'1': '13', '3': '11'}), ('Mi-24P', {'1': '6', '2': '5'}),
                                            ('F-16C_50', {'1': '9', '4': '6'}), ('Mirage-F1C', {'1': '7'}), ('MiG-29 Fulcrum', {'3': '5'})])
def test_the_opposite_pylon_is_the_one_of_the_other_wing(new_flight, type, opposite):
    window = Window(new_flight(type=type, count=1, player=type != 'Mirage-F1C'))
    for station, other in opposite.items():
        window.press(window.named(f'cell.{station}'))
        assert window.element.locator('.mg-cell.mg-twin').get_attribute('name') == f'cell.{other}'
        # its button hangs from its own place: left of the middle on one side, right on the other
        ways = [window.element.locator(f'.mg-craft-points [data-station="{name}"]').bounding_box()['x'] for name in (station, other)]
        cells = [window.named(f'cell.{name}').bounding_box()['x'] for name in (station, other)]
        assert (ways[0] > ways[1]) == (cells[0] > cells[1])


@BOTH
@pytest.mark.parametrize('type, station, twin, weapon', [('F-4E-45MC', '3', '11', '3x M117'), ('Mi-24P', '2', '5', 'B-13L'),
                                                         ('F-16C_50', '3', '7', 'GBU-12')])
def test_armed_on_the_drawing_and_read_again_in_the_file(new_flight, tmp_path, type, station, twin, weapon, width, height, touch):
    mission = new_flight(width, height, touch=touch, type=type)
    window, before = Window(mission, touch), weapons(mission)
    window.press(window.element.locator(f'.mg-craft-points [data-station="{station}"] .mg-touch'))
    assert window.named(f'cell.{station}').get_attribute('aria-pressed') == 'true'
    window.named('weapon.search').fill(weapon)
    row = window.element.locator('.mg-weapon:not([name="weapon.none"])').first
    assert weapon in row.inner_text()
    clsid = row.get_attribute('name').removeprefix('weapon.')
    window.press(row)
    if window.named('load.anyway').count():
        window.press(window.named('load.anyway'))
    after = weapons(mission)
    assert [load[station] for load in after] == [clsid] * 2 and all(twin in load and load[twin] != before[0].get(twin) for load in after)
    assert row.get_attribute('aria-pressed') == 'true' and window.element.locator('.mg-refusal:not(:empty)').count() == 0
    # one step of undo, from the window
    window.press(window.named('load.undo'))
    assert weapons(mission) == before
    window.press(window.named('load.redo'))
    assert weapons(mission) == after
    window.press(window.named('load.done'))
    assert window.element.count() == 0
    path = tmp_path / 'armed.miz'
    give(mission, 'miz').save_as(path)
    again = mission.another_tab(mission.page.url)
    open_miz(again, path)
    again.id = again.ask('list_objects', kind='group')['items'][0]['id']
    assert weapons(again) == after


@pytest.mark.parametrize('type, station', [('Mi-24P', '7'), ('Mi-24P', '3'), ('F-16C_50', '4'), ('FA-18C_hornet', '5')])
def test_a_pylon_offers_what_the_core_takes_and_says_what_the_rest_would_do(new_flight, type, station):
    mission = new_flight(type=type, count=1)
    window = Window(mission)
    window.symmetric(False)
    window.press(window.named(f'point.{station}'))
    rows = window.element.locator('.mg-weapon:not([name="weapon.none"])').evaluate_all("""rows => rows.map(row =>
      [row.name.replace('weapon.', ''), row.disabled, / (au|du) pylône /.test(row.innerText)])""")
    known = {item['station']: item['weapons'] for item in mission.ask('list_equipment', type=type, what='weapons')['items']}[station]
    [now] = weapons(mission)
    taken = mission.page.evaluate("""([groupId, now, station, known]) => known.filter(clsid => {
      const before = missionGenerator.store.state, input = { groupId, pylons: { ...now, [station]: clsid }, evenIfTooHeavy: true };
      const { ok } = missionGenerator.store.run('set_payload', input);
      if (missionGenerator.store.state !== before) missionGenerator.store.undo();
      return ok;
    })""", [mission.id, now, station, known])
    assert {clsid for clsid, *_ in rows} == set(known) and not any(disabled for _, disabled, _ in rows)
    assert {clsid for clsid, _, moves in rows if not moves} == set(taken)


def test_what_does_not_go_together_is_said_on_the_pylon(new_flight):
    mission = new_flight(count=1)
    window = Window(mission)
    window.choose('load.from', 'none')
    guns = {}
    for station in ('7', '8'):
        window.press(window.named(f'point.{station}'))
        gun = window.element.locator('.mg-weapon', has_text='Kord')
        guns[station] = gun.get_attribute('name').removeprefix('weapon.')
        gun.click()
        window.press(window.named('points.all'))
    assert weapons(mission) == [{'8': guns['8']}]
    assert mission.text('load.window.emptied', station='8') in window.named('point.7').inner_text()
    # another choice, and it is no longer news
    window.press(window.named('point.7'))
    window.press(window.named(f"weapon.{guns['7']}"))
    window.press(window.named('points.all'))
    assert mission.text('load.window.emptied', station='7') in window.named('point.8').inner_text()
    assert '⚠' not in window.named('point.7').inner_text()


def test_start_from_and_give_to_the_flight(new_flight):
    mission = new_flight(count=2)
    ready = {item['id']: item['pylons'] for item in mission.ask('list_equipment', type='Mi-24P', what='payloads')['items']}
    window, [first, second] = Window(mission), [unit['id'] for unit in mission.group(mission.id)['units']]
    window.choose('load.from', 'strike-1976')
    assert weapons(mission) == [ready['strike-1976']] * 2
    window.named(f'load.window.for={second}').click()
    window.choose('load.from', 'none')
    assert weapons(mission) == [ready['strike-1976'], {}]
    # the same place shows what the other one has, and gives it
    window.choose('load.from', f'unit.{first}')
    assert weapons(mission) == [ready['strike-1976']] * 2
    window.choose('load.from', 'none')
    window.named('load.window.copy').click()
    assert weapons(mission) == [{}, {}]
    assert mission.chosen() == {'kind': 'group', 'id': mission.id, 'point': None, 'alone': False} or mission.chosen()['kind'] == 'group'


def test_the_fuel_and_the_counts_are_there_and_too_heavy_is_said_under_the_aircraft(new_flight):
    mission = new_flight(count=1)
    window = Window(mission)
    slider = window.named('load.fuel')
    slider.evaluate("slider => { slider.value = 100; slider.dispatchEvent(new Event('change', { bubbles: true })); }")
    assert 'Trop lourd' in window.element.locator('.mg-refusal:visible').inner_text()
    window.named('load.anyway').click()
    assert window.element.locator('.mg-too-heavy').count() == 1
    window.named('load.flare').fill('32')
    window.named('load.flare').press('Tab')
    assert payloads(mission)[0]['flare'] == 32


def test_the_keyboard_goes_from_the_pylons_to_the_weapons(new_flight):
    mission = new_flight(count=1)
    window, page = Window(mission), mission.page
    focused = lambda: page.evaluate('document.activeElement.name')
    window.named('cell.6').focus()
    page.keyboard.press('ArrowRight')
    assert focused() == 'cell.5'
    page.keyboard.press('Enter')
    held = weapons(mission)[0]['5']
    assert focused() == f'weapon.{held}'
    page.keyboard.press('ArrowUp')
    chosen = focused()
    page.keyboard.press('Enter')
    assert focused() == chosen != f'weapon.{held}'
    assert f"weapon.{weapons(mission)[0]['5']}" == chosen or window.named('load.anyway').is_visible()
    page.keyboard.press('Escape')                       # the list of the station first
    assert window.element.count() == 1 and focused() == 'cell.5'
    page.keyboard.press('Escape')
    assert window.element.count() == 0 and focused() == 'load.open'


def test_an_aircraft_without_a_drawing_has_its_pylons_in_a_row(new_flight):
    mission = new_flight(type='P-51D', count=1)
    window = Window(mission)
    assert window.element.locator('.mg-craft-view').count() == 0 and mission.text('load.window.undrawn') in window.element.inner_text()
    station, clsid = next(iter(weapons(mission)[0].items()))
    window.symmetric(False)
    window.arm(station, 'none')
    assert station not in weapons(mission)[0] and clsid


def test_the_drawing_follows_the_theme_and_its_author_is_named(new_flight):
    mission = new_flight(390, 844, touch=True, type='F-4E-45MC')
    window = Window(mission, touch=True)
    for theme in THEMES:
        set_theme(mission.page, theme)
        line, text = window.element.evaluate("""window => {
          const line = window.querySelector('.mg-craft-view > svg:not(.mg-craft-points) [stroke="#000000"]');
          return [getComputedStyle(line).stroke, getComputedStyle(window.querySelector('.mg-window-body')).color];
        }""")
        assert line == text, theme
    window.press(window.named('load.credit'))
    assert 'Goldwolf' in window.element.locator('.mg-credit').inner_text()
    # everything is in the reach of a finger, and on the screen
    small = window.element.locator('button:visible, select:visible').evaluate_all("""all => all
      .map(one => [one.name, one.getBoundingClientRect()]).filter(([, { width, height }]) => width < 43.5 || height < 43.5)
      .map(([name]) => name)""")
    assert small == [] and mission.page.evaluate('document.documentElement.scrollWidth') <= 390


def test_the_window_closes_when_its_flight_goes(new_flight):
    mission = new_flight(count=1)
    window, other = Window(mission), put_flight(mission, type='F-16C_50', count=1)
    assert window.element.count() == 1 and other
    mission.ask('delete_objects', refs=[{'kind': 'group', 'id': mission.id}])
    assert window.element.count() == 0
