"""The bricks of src/ui/kit.js and the map of src/ui/rp.js, one by one."""
import io
import zipfile

import pytest

from checks import set_theme

HOSTILE = '<img src=x onerror="document.title=1"> & \\u003cb>'


def put(page, brick):
    """Puts a brick alone in the panel; what it says to `heard` is read by heard()."""
    page.evaluate('() => { const { kit, el, host, heard } = parts; heard.length = 0; host.replaceChildren(%s); }' % brick)
    return page.locator('#bricks')


def heard(page):
    return page.evaluate('parts.heard')


def test_a_text_is_never_html(parts):
    text = '`%s`' % HOSTILE
    bricks = put(parts, f'''kit.button({{ label: {text} }}), kit.section({{ id: 'x', title: {text}, summary: {text}, body: [{text}] }}),
      kit.textField({{ label: {text}, value: {text}, help: {text} }}),
      kit.segmented({{ label: {text}, options: [{{ value: 'a', label: {text} }}] }}),
      kit.select({{ label: {text}, options: [{{ value: 'a', label: {text} }}] }})''')
    parts.evaluate(f'() => {{ parts.kit.message({text}); parts.kit.openWindow({{ title: {text}, body: [{text}] }}); }}')
    assert bricks.locator('img, b').count() == 0 and parts.locator('.mg-window img, #toast img').count() == 0
    assert parts.title() == 'Mission Generator' and '<img src=x' in parts.locator('.mg-window').inner_text()


def test_a_refused_text_stays_in_its_field_with_the_reason(parts):
    bricks = put(parts, """kit.textField({ label: 'Nom', value: 'Alpha', onChange: v => heard.push(v),
      check: v => (v ? '' : 'Il faut un nom.') })""")
    field, why = bricks.get_by_label('Nom'), bricks.get_by_role('alert')
    field.fill('')
    field.press('Tab')
    assert why.inner_text().endswith('Il faut un nom.') and field.get_attribute('aria-invalid') == 'true' and heard(parts) == []
    field.press_sequentially('B')
    assert not why.is_visible() and field.get_attribute('aria-invalid') == 'false'
    field.press('Tab')
    assert heard(parts) == ['B']


def test_a_number_moves_by_its_step_between_its_bounds(parts):
    bricks = put(parts, """kit.numberField({ label: 'Écart', value: 45, min: 5, max: 50, step: 10, unit: 'm',
      onChange: v => heard.push(v) })""")
    field, less, more = bricks.get_by_label('Écart', exact=True), bricks.locator('button').first, bricks.locator('button').last
    more.click()
    assert field.input_value() == '50' and more.is_disabled()
    less.click()
    for typed in ('12,5', '51', 'abc', ''):
        field.fill(typed)
        field.press('Tab')
        assert field.input_value() == typed.replace(',', '.') and bricks.get_by_role('alert').is_visible() == (typed != '12,5')
    assert heard(parts) == [50, 40, 12.5]


def test_a_choice_answers_to_the_arrows(parts):
    bricks = put(parts, """kit.segmented({ label: 'Camp', value: 'blue', onChange: v => heard.push(v),
      options: ['blue', 'red', 'neutrals'].map(value => ({ value, label: value })) })""")
    bricks.get_by_role('radio', name='red').click()
    parts.keyboard.press('ArrowRight')
    parts.keyboard.press('ArrowRight')
    assert heard(parts) == ['red', 'neutrals', 'blue'] and bricks.locator('[aria-checked=true]').inner_text() == 'blue'
    assert bricks.locator('[tabindex="0"]').count() == 1


def test_a_list_wears_the_theme_and_says_what_is_chosen(parts):
    bricks = put(parts, """kit.select({ label: 'Type', value: 'b', onChange: v => heard.push(v),
      options: [{ group: 'Est', options: [{ value: 'a', label: 'T-55' }, { value: 'b', label: 'T-72' }] },
        { value: 'c', label: 'Autre' }] })""")
    trigger = bricks.locator('.tbm-trigger')
    assert 'T-72' in trigger.inner_text() and not bricks.locator('select').is_visible()
    trigger.click()
    parts.locator('.tbm-panel [role=option]', has_text='T-55').click()
    assert heard(parts) == ['a']


def test_a_confirmation_is_true_for_the_verb_alone(parts):
    ask = "() => { parts.kit.confirmLoss({ title: 'Retirer ?', text: 'Quatre chars.', verb: 'Retirer' }).then(v => parts.heard.push(v)); }"
    for gesture in ('Escape', 'Annuler', 'Retirer'):
        parts.evaluate(ask)
        if gesture == 'Escape':
            parts.keyboard.press(gesture)
        else:
            parts.locator('#ui-confirm').get_by_role('button', name=gesture, exact=True).click()
        parts.wait_for_function("document.getElementById('ui-confirm').hidden")
    assert heard(parts) == [False, False, True]


def test_a_message_can_carry_an_action(parts):
    parts.evaluate("() => parts.kit.message('Groupe retiré.', { action: { label: 'Annuler', run: () => parts.heard.push('undone') } })")
    parts.locator('#toast button').click()
    parts.evaluate("() => parts.kit.message('Fichier illisible.', { kind: 'error' })")
    assert heard(parts) == ['undone'] and parts.locator('#toast').text_content().strip() == '⚠ Fichier illisible.'


def test_positions_are_those_of_dcs(parts):
    origin = parts.evaluate('parts.rp.toLatLng({ x: 0, y: 0 })')
    assert origin == {'lat': pytest.approx(35.02, abs=.01), 'lng': pytest.approx(35.90, abs=.01)}
    north, east = parts.evaluate('[{ x: 10000, y: 0 }, { x: 0, y: 10000 }].map(p => parts.rp.toLatLng(p))')
    assert north['lat'] > origin['lat'] + .08 and east['lng'] > origin['lng'] + .1
    for point in ({'x': -150123.4, 'y': 210987.6}, {'x': 220000, 'y': -90000}):
        assert parts.evaluate('p => parts.rp.toDcs(parts.rp.toLatLng(p))', point) == pytest.approx(point, abs=.01)
    assert parts.evaluate('parts.rp.toMgrs({ x: 0, y: 0 })').replace(' ', '').startswith('36SY')


def test_a_tap_in_edit_mode_gives_its_point_and_nothing_else(parts):
    parts.evaluate("""() => {
      const { rp, heard } = parts;
      rp.prepare();
      rp.onTap((...tap) => heard.push(tap));
      rp.onMode(m => heard.push(m));
    }""")
    parts.mouse.click(1000, 450)
    parts.evaluate("""() => {
      parts.rp.setMode('edit');                                            // which opens an empty mission, and shows it
      parts.rp.map().setView([34.6, 34.6], 10, { animate: false });        // at sea, far from any airfield
    }""")
    parts.mouse.click(1000, 300)
    (mode, (point, place)), box = heard(parts), parts.locator('#map').bounding_box()
    expected = parts.evaluate('at => parts.rp.toDcs(parts.rp.map().containerPointToLatLng(at))', [1000 - box['x'], 300 - box['y']])
    assert mode == 'edit' and place == '' and point == pytest.approx(expected, abs=1)
    parts.evaluate("addFromAirfield(35.4, 35.95, 'Bassel Al-Assad')")          # what the Route Planner does for a tap on an airfield
    point, place = heard(parts)[-1]
    assert place == 'Bassel Al-Assad' and point == pytest.approx(parts.evaluate('parts.rp.toDcs({ lat: 35.4, lng: 35.95 })'))
    assert parts.evaluate("['draw', 'ruler', 'read'].map(m => (parts.rp.setMode(m), parts.rp.mode()))") == ['draw', 'ruler', 'read']


def test_every_symbol_is_drawn_in_both_styles_and_the_side_changes_it(parts):
    draw = """() => parts.rp.symbolKinds().map(kind => ['blue', 'red', 'neutrals'].map(side => parts.rp.symbol({ kind, side })))
      .map(sides => new Set(sides.map(s => s.svg)).size === 3 && sides.every(s => s.svg.startsWith('<svg') && s.anchorX > 0))"""
    assert all(parts.evaluate(draw))
    nato = parts.evaluate("parts.rp.symbol({ kind: 'tank', side: 'red' }).svg")
    parts.locator('#btn-display').click()
    parts.locator('[data-ss=sil]').click()
    assert all(parts.evaluate(draw)) and parts.evaluate("parts.rp.symbol({ kind: 'tank', side: 'red' }).svg") != nato


def test_an_overlay_has_its_own_height_and_the_map_can_show_points(parts):
    seen = parts.evaluate("""() => {
      const { rp } = parts, group = rp.overlay('of a test', 620), at = { x: 50000, y: 20000 };
      rp.leaflet().circleMarker(rp.toLatLng(at), { pane: group.options.pane }).addTo(group);
      rp.showOnMap([at, { x: 60000, y: 30000 }]);
      const zoom = rp.map().getZoom(), inside = rp.map().getBounds().contains(rp.toLatLng(at));
      rp.showOnMap();
      return [rp.map().getPane(group.options.pane).style.zIndex, inside, zoom > rp.map().getZoom()];
    }""")
    assert seen == ['620', True, True]


def test_a_layer_file_adds_to_the_layers_of_the_map(parts):
    drawing = io.BytesIO()
    with zipfile.ZipFile(drawing, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('mission.xml', """<Mission><Theater>Syria</Theater><Airspace><Tag>a1</Tag><Name>Zones</Name><Circles><Circle>
          <Tag>c1</Tag><Name>SA-8</Name><Enabled>True</Enabled><Lat>35.4</Lat><Lon>35.9</Lon><Radius>5</Radius>
          </Circle></Circles></Airspace></Mission>""")
    add = """async bytes => [await parts.rp.addLayerFile(new Uint8Array(bytes), 'zones.cf'),
      parts.rp.layers().map(l => [l.name, l.items.length])]"""
    assert parts.evaluate(add, list(drawing.getvalue())) == [1, [['Zones', 1]]]


def test_the_theatre_and_the_theme_can_be_read_and_heard(parts):
    parts.evaluate('() => { parts.rp.onTheme(() => parts.heard.push(parts.rp.theme())); parts.rp.setTheatre("Syria"); }')
    set_theme(parts, 'archives-nuit')
    parts.wait_for_function('parts.heard.length')
    assert heard(parts) == ['archives-nuit']
    theatre, offered = parts.evaluate('[parts.rp.theatre(), parts.rp.theatres()]')
    assert theatre == 'Syria' and offered[:4] == ['Caucasus', 'GermanyCW', 'Syria', 'PersianGulf'] and len(offered) == 14
