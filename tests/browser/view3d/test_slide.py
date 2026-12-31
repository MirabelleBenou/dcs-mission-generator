"""The ground slides under the hand without a jump, the table goes along, and little lies over the view: at the size of a tablet."""
import math

import pytest

from sight import FIELD

TABLET = (1280, 650)
# what each picture is made from: the matrix of the eye, the middle of the table, and where the fingers were
WATCH = """
const names = new WeakMap(), gl = WebGL2RenderingContext.prototype, find = gl.getUniformLocation;
gl.getUniformLocation = function (program, name) {
  const place = find.call(this, program, name);
  if (place) names.set(place, name);
  return place;
};
let eye, table;
window.pictures = []; window.fingers = new Map();
const [setMatrix, setThree, setOne] = [gl.uniformMatrix4fv, gl.uniform3fv, gl.uniform1f];
gl.uniformMatrix4fv = function (place, turned, value) {
  if (names.get(place) === 'uView') eye = [...value];
  return setMatrix.call(this, place, turned, value);
};
gl.uniform3fv = function (place, value) {
  if (names.get(place) === 'uTable') table = [...value];
  return setThree.call(this, place, value);
};
gl.uniform1f = function (place, value) {
  if (names.get(place) === 'uFloor') pictures.push({ eye, table, hand: [...fingers.values()] });     // the board: one a picture
  return setOne.call(this, place, value);
};
for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  addEventListener(name, ({ pointerId, clientX, clientY }) => {
    if (name === 'pointerup' || name === 'pointercancel') fingers.delete(pointerId);
    else if (name === 'pointerdown' || fingers.has(pointerId)) fingers.set(pointerId, [clientX, clientY]);
  }, true);
}
"""


class Slide:
    """What the pictures say, on the flat ground of the tests: a point of it is x and z, and its height is 0."""

    def __init__(self, view):
        self.view, self.box = view, view.view.bounding_box()

    def pictures(self):
        return self.view.page.evaluate('pictures')

    def pixel(self, picture, x, z):
        m, box = picture['eye'], self.box
        across, down, ahead = (m[k] * x + m[k + 8] * z + m[k + 12] for k in (0, 1, 3))
        return box['x'] + (across / ahead + 1) * box['width'] / 2, box['y'] + (1 - down / ahead) * box['height'] / 2

    def spot(self, picture, x, y):
        """The ground under a pixel."""
        m, box = picture['eye'], self.box
        right, up = (x - box['x']) / box['width'] * 2 - 1, 1 - (y - box['y']) / box['height'] * 2
        a, b, c = (m[0] - right * m[3], m[8] - right * m[11], right * m[15] - m[12])
        d, e, f = (m[1] - up * m[3], m[9] - up * m[11], up * m[15] - m[13])
        return (c * e - b * f) / (a * e - b * d), (a * f - c * d) / (a * e - b * d)

    def middle(self):
        """Of what the bar leaves of the view."""
        bar = self.view.page.locator('.mg-tools').bounding_box()
        return self.box['x'] + self.box['width'] / 2, (self.box['y'] + bar['y']) / 2


def apart(a, b):
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]))


@pytest.mark.parametrize('closer', [0, 14])
def test_for_five_kilometres_the_ground_stays_under_two_fingers_and_the_table_around_what_one_sees(page_with, closer):
    view = page_with(*TABLET, touch=True, script=WATCH)
    view.select('group', view.truck)
    view.open().press('all')
    for _ in range(closer):
        view.page.keyboard.press('+')
    slide = Slide(view.still())
    middle, gone, way = slide.middle(), 0, 220
    while gone < 5000:
        view.page.evaluate('pictures.splice(0, pictures.length - 1)')
        [before] = slide.pictures()
        start = [(middle[0] + way / 2, middle[1] - 40), (middle[0] + way / 2, middle[1] + 40)]
        view.fingers('touchStart', start[0])
        view.fingers('touchStart', *start)
        held = slide.spot(before, middle[0] + way / 2, middle[1])
        for step in range(1, 16):
            view.fingers('touchMove', *[(x - way * step / 15, y) for x, y in start])
        view.fingers('touchEnd')
        view.still()
        pictures = slide.pictures()
        for picture in pictures:
            assert apart(slide.pixel(picture, *picture['table'][:2]), middle) < 2, 'the table is not in the middle'
            if len(picture['hand']) == 2:
                hand = [sum(finger[axis] for finger in picture['hand']) / 2 for axis in (0, 1)]
                assert apart(slide.pixel(picture, *held), hand) < 2, 'the ground went away from the fingers'
        gone += abs(pictures[-1]['table'][0] - before['table'][0]) + abs(pictures[-1]['table'][1] - before['table'][1])
    # the ground has come all the way: its map is there, and nothing is said to be lacking but what always is
    assert view.text('view3d.lack.map') not in view.notes() and view.text('view3d.lack.relief.coarse') not in view.notes()


@pytest.mark.parametrize('both', [False, True])
def test_two_fingers_on_names_slide_and_zoom_as_anywhere(page_with, both):
    view = page_with(*TABLET, touch=True, script=WATCH)
    view.open().press('all')
    slide = Slide(view.still())

    def on(name):
        box = view.view.locator('.mg-3d-label', has_text=name).bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    def length(picture, x, z):
        return math.dist(slide.pixel(picture, x, z), slide.pixel(picture, x + 100, z))

    first = on('Truck')
    second = on('Tanks') if both else (first[0] - 200, first[1])
    middle, aside = [(a + b) / 2 for a, b in zip(first, second)], [(a - b) / 2 for a, b in zip(first, second)]
    view.page.evaluate('pictures.splice(0, pictures.length - 1)')
    [before] = slide.pictures()
    held = slide.spot(before, *middle)
    view.fingers('touchStart', first)
    view.fingers('touchStart', first, second)
    for step in range(1, 11):
        wide, gone = 1 + 0.4 * step / 10, 120 * step / 10
        end = [[middle[axis] + side * wide * aside[axis] - (gone if axis == 0 else 0) for axis in (0, 1)] for side in (1, -1)]
        view.fingers('touchMove', *end)
    view.fingers('touchEnd')
    after = view.still() and slide.pictures()[-1]
    assert apart(slide.pixel(after, *held), (middle[0] - 120, middle[1])) <= 2, 'the ground went away from the fingers'
    assert length(after, *held) / length(before, *held) == pytest.approx(1.4, abs=0.06)     # seen at a slant: as on the bare ground
    assert view.chosen() is None


def test_a_finger_on_a_name_turns_the_view_and_a_tap_on_it_chooses(page_with):
    view = page_with(*TABLET, touch=True)
    view.open().press('all')
    needle, name = view.view.locator('[name="view3d.north"] svg'), view.view.locator('.mg-3d-label', has_text='Truck')
    before, box = needle.get_attribute('style'), name.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    view.fingers('touchStart', (x, y))
    for step in range(1, 6):
        view.fingers('touchMove', (x - 30 * step, y))
    view.fingers('touchEnd')
    assert view.still() and needle.get_attribute('style') != before and view.chosen() is None
    box = name.bounding_box()
    name.tap(position={'x': box['width'] / 2, 'y': box['height'] / 2})
    assert view.still().chosen()['id'] == view.truck


def test_a_key_that_is_held_slides_the_ground_without_a_step_back(page_with):
    view = page_with(*TABLET, script=WATCH)
    view.select('group', view.truck)
    view.open().press('all')
    slide = Slide(view)
    middle = slide.middle()
    view.page.evaluate('pictures.length = 0')
    for _ in range(12):
        view.page.keyboard.down('ArrowRight')
        view.page.wait_for_timeout(60)
    view.page.keyboard.up('ArrowRight')
    pictures = slide.pictures()
    ways = [slide.pixel(one, 0, 0)[0] for one in pictures]
    assert ways == sorted(ways, reverse=True) and ways[0] - ways[-1] > 150
    assert all(apart(slide.pixel(one, *one['table'][:2]), middle) < 2 for one in pictures)


def test_one_finger_left_of_two_turns_nothing(page_with):
    view = page_with(*TABLET, touch=True)
    view.open()
    (x, y), needle = Slide(view).middle(), view.view.locator('[name="view3d.north"] svg')
    before = needle.get_attribute('style')
    view.fingers('touchStart', (x, y))
    view.fingers('touchStart', (x, y), (x, y + 80))
    view.fingers('touchMove', (x - 30, y), (x - 30, y + 80))
    view.fingers('touchEnd', (x - 30, y))
    view.fingers('touchMove', (x - 90, y))
    view.fingers('touchEnd')
    assert view.still() and needle.get_attribute('style') == before


def test_centre_again_goes_to_what_is_chosen_else_to_the_largest_group(page_with):
    view = page_with(*TABLET, script=WATCH)
    view.select('group', view.truck)
    view.open().press('all')
    slide = Slide(view)
    middle = slide.middle()
    for chosen, east in ((view.truck, 0), (None, -300)):
        view.select('group' if chosen else None, chosen)
        for _ in range(4):
            view.still().page.keyboard.press('ArrowLeft')
        assert apart(slide.pixel(view.still() and slide.pictures()[-1], east, 0), middle) > 100
        view.press('centre')
        view.page.wait_for_timeout(300)
        assert apart(slide.pixel(view.still() and slide.pictures()[-1], east, 0), Slide(view).middle()) < 8


# the share of the view that is under words and buttons, a pixel out of four each way
COVERED = """() => {
  const view = document.querySelector('.mg-3d'), canvas = view.querySelector('canvas'), box = view.getBoundingClientRect();
  let [all, over] = [0, 0];
  for (let x = box.left + 2; x < box.right; x += 4) {
    for (let y = box.top + 2; y < box.bottom; y += 4) {
      const top = document.elementFromPoint(x, y);
      all++;
      over += top !== canvas && !top?.closest('.mg-3d-labels, .mg-3d-marks') ? 1 : 0;
    }
  }
  return over / all;
}"""


@pytest.mark.parametrize('width, height, most', [(*TABLET, 0.28), (1024, 768, 0.25), (390, 844, 0.38)])
def test_little_lies_over_the_view_with_a_group_in_hand(page_with, width, height, most):
    view = page_with(width, height, touch=True)
    view.select('group', view.tanks)
    view.open()
    card, notes, arrows = (view.view.locator(name) for name in ('.mg-3d-card', '.mg-3d-notes', '.mg-3d-pad'))
    assert card.is_visible() == (width < 1024), 'the panel has it already'
    assert view.view.locator('.mg-3d-ruler').bounding_box()['height'] < 36, 'the scale is on one line'
    assert not arrows.is_visible()
    assert view.page.evaluate(COVERED) < most
    view.press('pad')
    assert arrows.is_visible()
    view.press('pad')
    view.forget()
    assert view.text('view3d.touch') in notes.inner_text()
    view.page.wait_for_timeout(6500)
    assert not notes.is_visible() and view.text('view3d.touch') in view.notes()
