"""A setting of the Display menu, or another theme, is seen at once on all that it touches: a generated mission, the panel open."""
import pytest

from checks import set_theme

# what the user sees: the texts and the drawings of the map, of the card and of the panel, and their colours
SEEN = """() => {
  const all = at => [...document.querySelectorAll(at)], drawing = e => e.innerHTML, words = e => e.innerText;
  const colours = e => ['color', 'backgroundColor', 'fontFamily'].map(name => getComputedStyle(e)[name]).join();
  return {
    symbols: all('.mg-mark[data-grip]').map(e => [e.dataset.grip, e.innerHTML]).sort(),
    names: all('.mg-tag').map(words).sort(),
    circles: all('.leaflet-mg-threats-pane path').map(e => e.getAttribute('d')),
    pictures: all('.mg-panel :is(.mg-item-picture, .mg-card-look), .mg-card-map .mg-card-look').map(drawing),
    panel: all('.mg-panel, .mg-card-map').map(words),
    look: all('.mg-panel, .mg-panel b, .mg-card-map, .mg-tools, .mg-commands button, .rp-search-btn').map(colours),
  };
}"""
# every part is drawn again, as after any other change
DRAW_ALL_AGAIN = "() => { missionGenerator.setTerrain(missionGenerator.terrain); RPMM.map().fire('moveend'); }"


def choose(at):
    return lambda page: page.locator(f'.dsp-panel {at}').click()


# the setting, how to choose it and to come back, and what it changes
SETTINGS = {
    'symbols': (choose('[data-ss=sil]'), choose('[data-ss=nato]'), ('symbols', 'pictures')),
    'miles': (choose('[data-un=nm]'), choose('[data-un=km]'), ('panel',)),
    'feet': (choose('[data-un=ft]'), choose('[data-un=m]'), ()),
    'threats': (choose('[data-k=threats]'), choose('[data-k=threats]'), ('names',)),
    'theme': (lambda page: set_theme(page, 'cartes-jour'), lambda page: set_theme(page, 'cw-nato'), ('look',)),
}


@pytest.mark.parametrize('name', SETTINGS)
def test_a_setting_is_seen_at_once_everywhere(online, name):
    mission = online().with_terrain().draw('TIR-1')
    page, (there, back, changed) = mission.page, SETTINGS[name]
    flight = next(group for group in mission.ask('list_objects', kind='group', limit=200)['items'] if group['category'] == 'helicopter')
    mission.select('group', flight['id'])                                                 # its card on the map, the list beside

    def change(to):
        before = page.evaluate(SEEN)
        page.locator('#btn-display').click() if name != 'theme' else None
        to(page)
        at_once = page.evaluate(SEEN)
        page.keyboard.press('Escape') if name != 'theme' else None
        page.evaluate(DRAW_ALL_AGAIN)
        assert page.evaluate(SEEN) == at_once, 'something waited for another change'
        return {part for part in before if before[part] != at_once[part]}
    assert page.locator('.mg-card-map').is_visible()
    assert set(changed) <= change(there)
    mission.edit()                                                                        # the settings of the flight, and its handles
    change(back)


@pytest.mark.parametrize('height', [600, 900])
def test_the_drawing_of_the_symbols_is_never_to_be_scrolled_for(online, height):
    page = online(1440, height).page
    page.locator('#btn-display').click()
    for name in ('nato', 'sil'):
        assert page.evaluate("""name => {
          const choice = document.querySelector(`#dsp-panel [data-ss=${name}]`), { x, y, width, height } = choice.getBoundingClientRect();
          return choice.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }""", name), name


def test_every_symbol_of_the_map_and_of_the_list_is_a_silhouette_as_soon_as_it_is_asked_for(online):
    # a mission with more than three symbols: some have an objective, a flight and little else
    page = online().with_terrain().draw_until(lambda mission: len(mission.page.evaluate(SEEN)['symbols']) > 3).page
    seen = lambda: page.evaluate(SEEN)
    before = seen()
    page.locator('#btn-display').click()
    page.locator('.dsp-panel [data-ss=sil]').click()
    after = seen()
    kept = [grip for (grip, old), (_, new) in zip(before['symbols'], after['symbols']) if old == new and 'rect x="4"' not in old]
    assert len(before['symbols']) > 3 and [grip for grip in kept if grip.startswith('group')] == []
    assert len(before['pictures']) == len(after['pictures']) and all(
        old != new for old, new in zip(before['pictures'], after['pictures']) if 'circle cx="16"' not in old and 'rect x="4"' not in old)
