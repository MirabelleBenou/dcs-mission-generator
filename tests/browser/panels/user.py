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
        self.page.evaluate("document.querySelectorAll('.mg-panel .ui-fold-head[aria-expanded=false]').forEach(head => head.click())")

    def run(self, op, given):
        result = self.page.evaluate("""([op, input]) => {
          const { state, changed, ...rest } = missionGenerator.store.run(op, input, 'op.move');
          return rest;
        }""", [op, given])
        assert result['ok'], result
        return result

    def select(self, kind, id):
        self.page.evaluate('ref => missionGenerator.session.selection.set(ref)', {'kind': kind, 'id': id})

    def edit(self):
        self.page.locator('#tapmode [data-tap=wp]').click()

    def with_terrain(self):
        self.page.wait_for_function('missionGenerator.terrain')
        return self


def open_miz(mission, path):
    """Opens a file as a user does, with the button of the bar."""
    with mission.page.expect_file_chooser() as chooser:
        mission.page.locator('#btn-open').click()
    chooser.value.set_files(path)
    mission.page.wait_for_function('missionGenerator.store?.state.archive')
