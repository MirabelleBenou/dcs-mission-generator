"""What the tests of the panels do to the page, as its user would."""
import json
import re

from checks import unfold_the_bar
from common import ROOT

TEXTS = {code: json.loads((ROOT / 'src' / 'i18n' / f'{code}.json').read_text(encoding='utf-8')) for code in ('fr', 'en')}
INDEX = json.loads((ROOT / 'data' / 'terrain' / 'index.json').read_text(encoding='utf-8'))
TERRAIN = ROOT / 'data' / 'terrain' / INDEX['Syria']['file']
#: The flight of players of most of these tests. The page leaves it to the draw: it is said in `Mission.start`, and nowhere else.
HIND = {'type': 'Mi-24P', 'count': 4, 'side': 'blue', 'period': 'coldWar'}
ANY_ORIGIN = {'Access-Control-Allow-Origin': '*'}
EMPTY_TILE = re.compile(r'^https?://(?!127\.0\.0\.1)')


class Mission:
    """The page of the user: its texts, its tabs, and the state behind it."""

    def __init__(self, page, language):
        self.page, self.texts = page, TEXTS[language]

    def text(self, key, **values):
        return re.sub(r'\{(\w+)\}', lambda m: str(values[m[1]]), self.texts[key])

    def button(self, key, **values):
        unfold_the_bar(self.page, self.text(key, **values))
        return self.page.get_by_role('button', name=self.text(key, **values), exact=True)

    def in_panel(self, key, **values):
        """A button of the panel: the bar of the map may have one of the same name."""
        return self.page.locator('.mg-panel').get_by_role('button', name=self.text(key, **values), exact=True)

    def tab(self, name):
        self.page.locator(f'[data-tab={name}]:visible').click()

    def start(self, name, flown=HIND):
        """A button of the home page. The flight of a new order is up to the draw: `flown` says it, or nothing with None."""
        self.page.get_by_role('button', name=self.texts[f'start.{name}.title']).click()
        if name == 'generate' and flown:
            self.fly(**flown)

    def fly(self, type, count, side, period):
        """Says it in an order where nobody chose yet. The date of an open mission says the period."""
        if not self.field('order.type.0').count() or self.field('order.type.0').input_value():
            return
        self.field(f'order.side={side}').click()
        if self.page.evaluate('!missionGenerator.store'):
            self.field(f'order.period={period}').click()
        self.choose('order.type.0', type)
        self.fill('order.count.0', count)

    def field(self, name):
        return self.page.locator(f'.mg-panel [name="{name}"]')

    def fill(self, name, value):
        """Types it, and leaves the field. In an hour or a day, the Tab key goes from one number to the next: Enter ends it."""
        field = self.field(name)
        field.fill(str(value))
        field.press('Enter' if field.get_attribute('type') in ('time', 'date') else 'Tab')
        self.page.evaluate('() => new Promise(done => setTimeout(done))')    # the panel waits for the focus to arrive

    def choose(self, name, value):
        """A value of a list that the Route Planner dresses: its own button hides the list."""
        self.field(name).evaluate("""(list, value) => {
          list.value = value;
          list.dispatchEvent(new Event('change', { bubbles: true }));
        }""", value)

    def unfold(self):
        """Every section, and those that they hold: some are only written once opened."""
        self.page.evaluate("""() => {
          const folded = () => [...document.querySelectorAll('.mg-panel .ui-fold-head[aria-expanded=false]')];
          for (let heads = folded(); heads.length; heads = folded()) heads.forEach(head => head.click());
        }""")

    def fold(self, name):
        """Opens or folds one section by its header."""
        self.page.locator(f'.mg-panel [data-fold="{name}"] > .ui-fa-box .ui-fold-head').click()

    def summary(self, name):
        return self.page.locator(f'.mg-panel [data-fold="{name}"] > .ui-fa-box .ui-sum').inner_text()

    def options(self, name):
        """The texts of a list, by group: `{'': [...], group: [...]}`, with the value of each."""
        return self.field(name).evaluate("""list => {
          const groups = {};
          for (const { parentElement, label, value } of list.options) (groups[parentElement.label ?? ''] ??= {})[label] = value;
          return groups;
        }""")

    def run(self, op, given):
        result = self.page.evaluate("""([op, input]) => {
          const { state, changed, ...rest } = missionGenerator.store.run(op, input, 'op.move');
          return rest;
        }""", [op, given])
        assert result['ok'], result
        return result

    def select(self, kind, id):
        self.page.evaluate('ref => missionGenerator.session.selection.set(ref)', {'kind': kind, 'id': id})

    def select_nothing(self):
        self.page.evaluate('missionGenerator.session.selection.set(null)')

    def edit(self):
        if not self.page.locator('#tapmode').is_visible():
            self.tab('map')                                       # on a phone, the modes are on the map
        self.page.locator('#tapmode [data-tap=wp]').click()

    def another_tab(self, address):
        """The page again, in the same browser."""
        page = self.page.context.new_page()
        page.goto(address)
        page.wait_for_function('window.missionGenerator')
        return Mission(page, 'fr')

    # ---- the state behind the page

    def ask(self, op, **given):
        """A question to the core, without the state that comes with its answer."""
        return self.run(op, given)

    def group(self, id):
        return self.ask('get_object', ref={'kind': 'group', 'id': id})['object']

    def chosen(self):
        return self.page.evaluate('missionGenerator.session.selection.get()')

    def step(self, gesture, label):
        """One gesture is one step of undo, named: undoing gives the very state from before, redoing the very state from after."""
        page, (undo, redo) = self.page, [self.page.locator(f'.mg-commands [name={name}]') for name in ('undo', 'redo')]
        page.evaluate('void (window.before = missionGenerator.store.state)')
        gesture()
        page.wait_for_function('missionGenerator.store.state !== before')
        self.said = page.evaluate("document.getElementById('toast')?.textContent ?? ''")      # undoing takes its place
        page.evaluate('void (window.after = missionGenerator.store.state)')
        assert undo.get_attribute('title') == f"{self.text('undo')}\u00a0: {self.texts[label]}"
        if not undo.is_visible():
            self.edit()                                           # on a phone, they are there while one edits
        undo.click()
        assert page.evaluate('missionGenerator.store.state === before'), label
        redo.click()
        assert page.evaluate('missionGenerator.store.state === after'), label

    def step_in(self, tab, gesture, label):
        """The same from a tab. On a phone, the buttons that undo are on the map."""
        if self.page.locator('.mg-commands').is_visible():
            return self.step(gesture, label)

        def then_to_the_map():
            gesture()
            self.tab('map')
        self.step(then_to_the_map, label)
        self.tab(tab)

    # ---- the generator

    def draw(self, seed='TIR-1', genre=None, **ticks):
        """Generates a mission from its order: the same seed gives the same mission."""
        self.start('generate')
        if genre:
            self.field(f'order.genre={genre}').click()
        self.order(seed, **ticks)
        self.button('order.generate').click()
        self.page.wait_for_function('missionGenerator.store')
        return self

    def draw_until(self, has, among=12):
        """The first of the draws TIR-1, TIR-2… that has the situation that a test starts from. `has(mission)` says that situation, and
        never what the test checks."""
        self.draw('TIR-1')
        for i in range(2, among + 2):
            if has(self):
                return self
            self.unfold()
            self.button('list.changeOrder').click()
            self.order(f'TIR-{i}')
            self.button('order.generate').click()
            self.page.wait_for_function('seed => missionGenerator.store.state.meta.generator.order.seed === seed', arg=f'TIR-{i}')
        raise AssertionError('no draw has what the test starts from')

    def order(self, seed, **ticks):
        self.unfold()
        self.fill('order.seed', seed)
        self.unfold()
        for name, on in ticks.items():
            self.field(f'order.{name}').set_checked(on)

    def with_terrain(self):
        self.page.wait_for_function('missionGenerator.terrain')
        return self


def drag_line(mission, start, end):
    """Takes a line of a list by its grip and puts it on another one, with the mouse or a finger."""
    page, grips = mission.page, mission.page.locator('.mg-grip')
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


def open_miz(mission, path):
    """Opens a file as a user does, with the button of the bar."""
    before = mission.page.evaluate_handle('missionGenerator.store ?? null')
    with mission.page.expect_file_chooser() as chooser:
        mission.page.locator('#btn-open').click()
    chooser.value.set_files(path)
    # the mission that was open has its archive too: the file is there once it is another one
    mission.page.wait_for_function('before => missionGenerator.store !== before && missionGenerator.store?.state.archive', arg=before)


# ---- several flights that work together

def players_everywhere(mission):
    """Three more flights of players, in aircraft whose radios have a band in common: they do what the AI does otherwise."""
    for i, (aircraft, role) in enumerate((('F-4E-45MC', 'strike'), ('Mirage-F1CE', 'cap'), ('F-4E-45MC', 'sead')), 1):
        mission.field('order.addFlight').click()
        mission.choose(f'order.type.{i}', aircraft)
        mission.choose(f'order.role.{i}', role)


def with_support(mission, *roles):
    """One attack more by the AI, that serves nobody, then what it does for the first flight: they take the places 1, 2 and 3."""
    mission.field('order.addOther').click()
    for role in roles:
        mission.field(f'order.support.0.{role}').click()


def draw_together(mission, roles=('cap', 'sead'), seed='TIR-1', before=None):
    """A mission of several flights: that of the players, with its support and an attack that opens the way for it. `before`: who flies with
    it instead."""
    mission.start('generate')
    mission.unfold()
    mission.fill('order.seed', seed)                                  # first: it casts the aircraft
    if before:
        before(mission)
    else:
        with_support(mission, *roles)
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    team = mission.page.evaluate('missionGenerator.store.state.meta.generator.summary.package')
    assert team and len(team['flights']) > 1
    return mission
