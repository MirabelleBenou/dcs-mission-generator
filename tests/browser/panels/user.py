"""What the tests of the panels do to the page, as its user would."""
import json
import re

from common import ROOT

TEXTS = {code: json.loads((ROOT / 'src' / 'i18n' / f'{code}.json').read_text(encoding='utf-8')) for code in ('fr', 'en')}
INDEX = json.loads((ROOT / 'data' / 'terrain' / 'index.json').read_text(encoding='utf-8'))
TERRAIN = ROOT / 'data' / 'terrain' / INDEX['Syria']['file']
ANY_ORIGIN = {'Access-Control-Allow-Origin': '*'}
EMPTY_TILE = re.compile(r'^https?://(?!127\.0\.0\.1)')


class Mission:
    """The page of the user: its texts, its tabs, and the state behind it."""

    def __init__(self, page, language):
        self.page, self.texts = page, TEXTS[language]

    def text(self, key, **values):
        return re.sub(r'\{(\w+)\}', lambda m: str(values[m[1]]), self.texts[key])

    def button(self, key, **values):
        return self.page.get_by_role('button', name=self.text(key, **values), exact=True)

    def in_panel(self, key, **values):
        """A button of the panel: the bar of the map may have one of the same name."""
        return self.page.locator('.mg-panel').get_by_role('button', name=self.text(key, **values), exact=True)

    def tab(self, name):
        self.page.locator(f'[data-tab={name}]:visible').click()

    def start(self, name):
        self.page.get_by_role('button', name=self.texts[f'start.{name}.title']).click()

    def field(self, name):
        return self.page.locator(f'.mg-panel [name="{name}"]')

    def fill(self, name, value):
        self.field(name).fill(str(value))
        self.field(name).press('Tab')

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
        page, (undo, redo) = self.page, [self.page.locator('.mg-commands .mg-button').nth(i) for i in (1, 2)]
        page.evaluate('void (window.before = missionGenerator.store.state)')
        gesture()
        page.wait_for_function('missionGenerator.store.state !== before')
        page.evaluate('void (window.after = missionGenerator.store.state)')
        assert undo.get_attribute('title') == f"{self.text('undo')}\u00a0: {self.texts[label]}"
        undo.click()
        assert page.evaluate('missionGenerator.store.state === before'), label
        redo.click()
        assert page.evaluate('missionGenerator.store.state === after'), label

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
    with mission.page.expect_file_chooser() as chooser:
        mission.page.locator('#btn-open').click()
    chooser.value.set_files(path)
    mission.page.wait_for_function('missionGenerator.store?.state.archive')


# ---- several flights that work together

# what the generator will note of them, worked out here from the routes that it writes: the helicopters are over the objective at H
NOTE_THE_PACKAGE = """() => {
  const { store } = missionGenerator, { generator, groups } = store.state.meta, { order, summary } = generator;
  const idOf = slot => Number(Object.keys(groups).find(id => groups[id].slot === slot));
  const routeOf = slot => store.run('get_object', { ref: { kind: 'group', id: idOf(slot) } }).object;
  const overOf = object => object.route.find(({ name }) => name === 'OBJ').etaS;
  const asked = order.players.flights.map((flight, i) => ({ ...flight, slot: `flight${i + 1}` }));
  // the helicopters are over the objective at H, 50 minutes after the start; the planes that strike, 5 minutes before
  const H = 3000, main = asked.find(({ type }) => type === 'Mi-24P') ?? asked[0], around = { sead: [-12, 10], cap: [-15, 20] };
  for (const { slot, role = 'strike' } of asked) {
    const { route } = routeOf(slot), wanted = slot === main.slot ? H : H - 300;
    if (!(role in around)) store.run('set_waypoint', { groupId: idOf(slot), index: 1, touch: false,
      etaS: route[1].etaS + wanted - overOf({ route }) }, 'op.generate');
  }
  const flights = asked.map(({ slot, type, count, role = 'strike', crew = 'players' }) => {
    const object = routeOf(slot), over = overOf(object), isOver = !(role in around);
    const [onStationS, untilS] = isOver ? [over, over + 120] : around[role].map(minutes => H + minutes * 60);
    const takeOffS = Math.max(0, onStationS - 25 * 60);
    return { slot, name: object.name, type, count, role, crew, base: '', why: [], startS: Math.max(0, takeOffS - 600), takeOffS, onStationS,
      untilS, ...(isOver && { atS: over }) };
  });
  const noted = store.run('set_generator', { ...generator, summary: { ...summary, package: { atS: H, flights } } }, 'op.generate');
  return noted.ok ? flights.length : JSON.stringify(noted.error);
}"""


def draw_together(mission, preset='full', seed='TIR-1'):
    """A mission of several flights: drawn from one of the sets that are ready, with the note of who does what."""
    mission.start('generate')
    mission.unfold()
    mission.field(f'order.compose.{preset}').click()
    mission.fill('order.seed', seed)
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    flights = mission.page.evaluate(NOTE_THE_PACKAGE)
    assert isinstance(flights, int) and flights > 1, flights
    return mission
