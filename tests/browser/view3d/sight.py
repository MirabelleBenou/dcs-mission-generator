"""What the tests of the view in 3D share: a network made by hand, and the page as its user sees it."""
import base64
import json
import re
import struct
import zlib

from common import ROOT
import bundle

TERRAIN = ROOT / 'tests' / 'fixtures' / 'terrain' / 'jablah.mgt'
ANY_ORIGIN = {'Access-Control-Allow-Origin': '*'}
FIELD = (40400, 7600)
GROUND_M = 321.0                 # what the tiles say of the ground, everywhere: nothing else on the page says it

# counts what is drawn and the contexts that were asked for; those are held weakly, or they would hold their view
SPY = """
window.drawn = 0; window.asked = [];
window.contexts = () => asked.map(context => context.deref()).filter(Boolean);
const proto = WebGL2RenderingContext.prototype, draw = proto.drawArraysInstanced;
proto.drawArraysInstanced = function (...given) { window.drawn++; return draw.apply(this, given); };
const ask = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
  const context = ask.call(this, kind, ...options);
  if (kind === 'webgl2' && this.closest('.mg-3d') && !contexts().includes(context)) asked.push(new WeakRef(context));
  return context;
};
"""


def png(pixel):
    """A tile of one colour."""
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = (b'\0' + bytes(pixel) * 256) * 256
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 256, 256, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) \
        + chunk(b'IEND', b'')


STEPS = round((GROUND_M + 10000) / 0.1)
HEIGHT_TILE, MAP_TILE = png([STEPS >> 16, STEPS >> 8 & 255, STEPS & 255, 255]), png([190, 150, 90, 255])
BOUNDS = [[31.0, 32.1], [38.25, 41.15]]
RELIEF = {'format': 'dcs-relief-tiles-v1', 'theatre': 'Syria', 'tileSize': 256, 'minZoom': 6, 'maxNativeZoom': 11, 'bounds': BOUNDS,
          'layers': {'hillshade': {'path': 'hillshade/{z}/{x}/{y}.png'},
                     'elevation': {'path': 'elevation/{z}/{x}/{y}.png', 'encoding': 'terrain-rgb', 'base_m': -10000, 'step_m': 0.1}}}
MAP = {'format': 'dcs-tiles-layer-v1', 'edition': '20260101', 'ext': 'png',
       'passages': [{'minNativeZoom': 8, 'maxNativeZoom': 15, 'bounds': BOUNDS}]}


def answer(address):
    """What our network says."""
    if address.endswith('.mgt'):
        return {'status': 200, 'body': b''}
    for name, found in (('relief.json', RELIEF), ('tuiles.json', MAP)):
        if address.split('?')[0].endswith(name):
            return {'status': 200, 'body': json.dumps(found), 'content_type': 'application/json'}
    return {'status': 200, 'body': HEIGHT_TILE if '/elevation/' in address else MAP_TILE, 'content_type': 'image/png'}


class Page:
    def __init__(self, page, language):
        self.page, self.view = page, page.locator('.mg-3d')
        self.texts = json.loads((ROOT / 'src' / 'i18n' / f'{language}.json').read_text(encoding='utf-8'))

    def start(self, narrow):
        """An empty map, its terrain, a company of tanks and a lone truck 300 m to the east of it."""
        self.page.get_by_role('button', name=self.texts['start.blank.title']).click()
        self.page.add_script_tag(content=bundle.bundle(ROOT, 'tests/browser/map/parts.js'))
        x, y = FIELD
        self.tanks = self.run('add_group', side='red', country='USSR', name='Tanks', pos={'x': x, 'y': y},
                              units=[{'type': 'T-72B', 'count': 3}])['groupId']
        self.truck = self.run('add_group', side='red', country='USSR', name='Truck', pos={'x': x, 'y': y + 300},
                              units=[{'type': 'Ural-375'}])['groupId']
        self.page.evaluate("""async text => {
          missionGenerator.setTerrain(await openTerrain(Uint8Array.from(atob(text), c => c.charCodeAt(0))));
        }""", base64.b64encode(TERRAIN.read_bytes()).decode())
        if narrow:
            self.page.locator('[data-tab=map]:visible').click()
        self.look(FIELD)
        return self

    # ---- the mission

    def run(self, op, **given):
        result = self.page.evaluate("""([op, input]) => {
          const { state, changed, ...rest } = missionGenerator.store.run(op, input, 'op.move');
          return rest;
        }""", [op, given])
        assert result['ok'], result
        return result

    def units(self, group):
        return self.run('get_object', ref={'kind': 'group', 'id': group}, parts=['units'])['object']['units']

    def select(self, kind=None, id=None):
        self.page.evaluate('ref => missionGenerator.session.selection.set(ref)', kind and {'kind': kind, 'id': id})

    def chosen(self):
        return self.page.evaluate('missionGenerator.session.selection.get()')

    def look(self, place):
        self.page.evaluate("""([x, y]) => {
          const { lat, lon } = RPMM.dcsToLl('Syria', x, y);
          RPMM.map().setView([lat, lon], 14, { animate: false });
        }""", list(place))

    # ---- the view

    def open(self):
        self.page.locator('.mg-commands [name=view3d]').click()
        return self.ready()

    def ready(self):
        """Waits for the ground, then for the last picture. The answer is not the button: Playwright would hold it, and its view."""
        self.page.wait_for_function("document.querySelector('.mg-3d-commands [name=\"view3d.all\"]:enabled') !== null")
        return self.still()

    def still(self):
        self.page.evaluate("""async () => {
          for (let last = -1; last !== window.drawn;) {
            last = window.drawn;
            await new Promise(done => setTimeout(done, 250));
          }
        }""")
        return self

    def press(self, name):
        """A command of the view; the bar has the one that looks from the unit while one edits."""
        self.page.locator(f'[name="view3d.{name}"]').click()
        return self.still()

    def card(self):
        """What is said of what is chosen: its line in the view, unfolded, or what the panel has when it is beside the view."""
        line = self.view.locator('.mg-3d-line')
        if not line.is_visible():
            return self.page.locator('#mg-panel').inner_text() if self.chosen() else ''
        if line.get_attribute('aria-expanded') == 'false':
            line.click()
        return self.view.locator('.mg-3d-card').inner_text()

    def forget(self):
        """Nothing is chosen any more, by the button that is there for it."""
        if self.card() and self.view.locator('.mg-3d-line').is_visible():
            self.view.locator('[name="view3d.forget"]').click()
        else:
            self.page.locator('#mg-panel .mg-back button').first.click()
        return self.still()

    def in_hand(self):
        """What the editing bar says is in hand."""
        return self.page.locator('.mg-tool-name').inner_text()

    def notes(self):
        """What is to be known of the view, folded under its « i » or not."""
        notes = self.view.locator('.mg-3d-notes')
        if not notes.is_visible() and self.view.locator('[name="view3d.notes"]').is_visible():
            self.view.locator('[name="view3d.notes"]').click()
        return notes.inner_text()

    def sight(self):
        return self.view.locator('.mg-3d-sight').inner_text()

    def text(self, key, **values):
        return re.sub(r'\{(\w+)\}', lambda m: str(values[m[1]]), self.texts[key])

    def click(self, dx=0, dy=None):
        """A tap at some pixels from the middle of the view; without `dy`, in the middle of what the editing bar leaves of it."""
        box, bar = self.view.bounding_box(), self.page.locator('.mg-tools').bounding_box()
        dy = dy if dy is not None else (bar['y'] - box['y'] - box['height']) / 2 if bar else 0
        self.page.mouse.click(box['x'] + box['width'] / 2 + dx, box['y'] + box['height'] / 2 + dy)
        return self.still()

    # ---- by hand

    def foot(self):
        """Where the chosen thing stands on the page: its handle starts there."""
        box, at = self.view.bounding_box(), self.view.locator('.mg-3d-stem').get_attribute('style')
        x, y = map(float, re.search(r'translate\((-?[\d.]+)px, (-?[\d.]+)px\)', at).groups())
        return box['x'] + x, box['y'] + y

    def handle(self):
        box = self.view.locator('.mg-3d-turn').bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    def press_at(self, x, y, button='left'):
        self.page.mouse.move(x, y)
        self.page.mouse.down(button=button)

    def move(self, x, y, steps=8):
        self.page.mouse.move(x, y, steps=steps)

    def release(self, button='left'):
        self.page.mouse.up(button=button)
        return self.still()

    def fingers(self, kind, *points):
        """'touchStart', 'touchMove' or 'touchEnd', with where the fingers are."""
        self.touches = getattr(self, 'touches', None) or self.page.context.new_cdp_session(self.page)
        self.touches.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y} for x, y in points]})

    def message(self):
        return self.page.locator('#toast').inner_text()

    def places(self, group):
        return [(unit['x'], unit['y']) for unit in self.units(group)]

    def groups(self):
        return self.run('list_objects', kind='group', limit=50)['items']
