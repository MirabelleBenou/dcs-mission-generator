"""The map of the page, as someone uses it: with a mouse or with a finger. Places are in DCS metres, x north and y east."""
import base64
import json

from checks import unfold_the_bar
from common import ROOT
import bundle

TEXTS = json.loads((ROOT / 'src' / 'i18n' / 'fr.json').read_text(encoding='utf-8'))
TERRAIN = ROOT / 'tests' / 'fixtures' / 'terrain' / 'jablah.mgt'
FIELD = (40400, 7600)            # free ground, with roads around
SEA = (40400, 0)

# a question to the core of the page, without the state that comes with the answer
ASK = "([op, input]) => { const { state, ...answer } = missionGenerator.store.run(op, input, op); return answer; }"
SPOT = """([x, y]) => {
  const { lat, lon } = RPMM.dcsToLl('Syria', x, y), map = RPMM.map(), spot = map.latLngToContainerPoint([lat, lon]);
  const { left, top } = map.getContainer().getBoundingClientRect();
  return [left + spot.x, top + spot.y];
}"""
VIEW = """([x, y, zoom]) => {
  const { lat, lon } = RPMM.dcsToLl('Syria', x, y);
  RPMM.map().setView([lat, lon], zoom, { animate: false });
}"""



def in_a_row(editor, count, apart=60):
    """Several groups close to each other."""
    return [editor.put_tanks((FIELD[0] + i * apart, FIELD[1]), 1) for i in range(count)]


class Editor:
    def __init__(self, page, finger=False):
        self.page, self.finger = page, finger
        self.touches = page.context.new_cdp_session(page) if finger else None

    # ---- the mission

    def start(self, terrain=True):
        """An empty map in edit mode, with the small terrain of the tests."""
        self.page.get_by_role('button', name=TEXTS['start.blank.title']).click()
        if terrain:
            self.page.add_script_tag(content=bundle.bundle(ROOT, 'tests/browser/map/parts.js'))
            self.page.evaluate("""async text => {
              const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
              missionGenerator.setTerrain(await openTerrain(bytes));
            }""", base64.b64encode(TERRAIN.read_bytes()).decode())
        self.look(FIELD, 13)
        return self

    def open(self, path):
        """A mission from a file."""
        with self.page.expect_file_chooser() as chooser:
            self.page.locator('#btn-open').click()
        chooser.value.set_files(path)
        self.page.wait_for_function('missionGenerator.store?.state.archive')
        return self

    def ask(self, op, **given):
        answer = self.page.evaluate(ASK, [op, given])
        assert answer['ok'], answer
        return answer

    def groups(self):
        """The groups of the mission, whole."""
        listed = self.ask('list_objects', kind='group', limit=1000)['items']
        return [self.group(item['id']) for item in listed]

    def group(self, group_id):
        return self.ask('get_object', ref={'kind': 'group', 'id': group_id}, parts=['units', 'route'])['object']

    def targets(self):
        return self.page.evaluate('missionGenerator.store.state.meta.targets')

    # ---- the view and the hands

    def look(self, place, zoom):
        self.page.evaluate(VIEW, [*place, zoom])
        self.page.evaluate('new Promise(done => requestAnimationFrame(done))')

    def put_tanks(self, place=FIELD, count=4):
        """A column of tanks, chosen, with the tool that moves things in hand. Gives its id."""
        self.ask('add_group', side='red', country='USSR', pos={'x': place[0], 'y': place[1]}, units=[{'type': 'T-72B', 'count': count}])
        group = max(item['id'] for item in self.groups())
        self.choose('group', group)
        return group

    def choose(self, kind, thing_id):
        self.page.evaluate('ref => missionGenerator.session.selection.set(ref)', {'kind': kind, 'id': thing_id})

    def spot(self, place):
        return self.page.evaluate(SPOT, list(place))

    def tool(self, name, flown='Mi-24P'):
        """Takes a tool. That of the flights asks for an aircraft the first time: `flown` says it, for the blue side."""
        self.page.locator('.mg-tool-row').get_by_role('radio', name=TEXTS[f'tool.{name}'], exact=True).click()
        types = self.page.locator('.mg-tool-options [name=tool-type]')
        if name == 'flight' and flown and not types.input_value():
            types.evaluate("""(list, value) => {
              list.value = value;
              list.dispatchEvent(new Event('change', { bubbles: true }));
            }""", flown)
            self.page.locator('.mg-tool-options').get_by_role('radio', name=TEXTS['side.blue']).click()

    def button(self, key):
        unfold_the_bar(self.page, TEXTS[key])
        return self.page.locator('.mg-tools').get_by_role('button', name=TEXTS[key], exact=True)

    def mark(self, grip):
        return self.page.locator(f'.mg-mark[data-grip="{grip}"]')

    def tap(self, place):
        self.tap_at(*self.spot(place))

    def tap_at(self, x, y):
        (self.page.touchscreen.tap if self.finger else self.page.mouse.click)(x, y)

    def tap_mark(self, grip):
        box = self.mark(grip).bounding_box()
        self.tap_at(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)

    def tool_in_hand(self):
        return self.page.evaluate('missionGenerator.session.tool.get().name')

    def chosen(self):
        """What is in hand: its kind, its id, and whether it is there without the rest of its site."""
        ref = self.page.evaluate('missionGenerator.session.selection.get()')
        return ref and (ref['kind'], ref['id'], ref['alone'])

    def press(self, x, y):
        if self.finger:
            self._touch('touchStart', [(x, y)])
        else:
            self.page.mouse.move(x, y)
            self.page.mouse.down()

    def move(self, x, y):
        self._touch('touchMove', [(x, y)]) if self.finger else self.page.mouse.move(x, y)
        self.page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')

    def release(self):
        self._touch('touchEnd', []) if self.finger else self.page.mouse.up()

    def _touch(self, kind, points):
        self.touches.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y} for x, y in points]})

    def hold(self, grip):
        """Puts the hand on a mark, and gives where."""
        box = self.mark(grip).bounding_box()
        x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        self.press(x, y)
        return x, y

    def drag(self, grip, place, steps=4):
        """Takes a mark and puts it on a place."""
        x, y = self.hold(grip)
        to_x, to_y = self.spot(place)
        for i in range(1, steps + 1):
            self.move(x + (to_x - x) * i / steps, y + (to_y - y) * i / steps)
        self.release()

    def message(self):
        return self.page.locator('#toast').text_content().removeprefix('⚠ ')

    def undo(self):
        self.page.keyboard.press('Control+z')

    def redo(self):
        self.page.keyboard.press('Control+y')
