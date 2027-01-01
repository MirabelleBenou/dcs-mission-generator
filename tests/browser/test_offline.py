"""The offline page: the page of dist/ with its terrain inside, opened from the disk without a network."""
import json

import pytest

from common import ROOT
import build_mission_generator as builder
import bundle

AIRFIELDS = {'Caucasus': 21, 'GermanyCW': 247, 'MarianaIslands': 8, 'MarianaIslandsWWII': 11, 'Nevada': 17, 'Normandy': 89,
             'PersianGulf': 29, 'Syria': 224}
INDEX = json.loads((ROOT / 'data' / 'terrain' / 'index.json').read_text(encoding='utf-8'))
WORDS = json.loads((ROOT / 'src' / 'i18n' / 'fr.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize('theatre', INDEX)
def test_it_has_its_terrain_without_a_network_and_without_the_device(open_page, tmp_path, theatre):
    offline_page = tmp_path / 'offline.html'
    offline_page.write_bytes(builder.with_terrain(builder.DIST.read_bytes(), theatre))
    page, asked = open_page(), []
    page.on('request', lambda request: asked.append(request.url))
    page.goto(offline_page.as_uri())
    page.wait_for_function('window.missionGenerator?.terrain')
    assert page.evaluate('[missionGenerator.terrain.theatre, missionGenerator.terrain.airfields.length]') == [theatre, AIRFIELDS[theatre]]
    assert page.locator('#theatre option').evaluate_all('all => all.map(one => one.value)') == [theatre]
    assert asked == [offline_page.as_uri()]
    page.wait_for_timeout(300)
    # nothing is missing; where the relief was read on contour lines, or is that of the real world, that alone is said
    said = WORDS['terrain.worldHeights' if theatre.startswith('Mariana') else 'terrain.drawnHeights']
    about = [said] if page.evaluate('missionGenerator.terrain.heightsWithinM') else []
    assert [text for text in page.locator('.mg-status').all_inner_texts() if text] == about


def test_the_page_keeps_answering_while_it_reads_a_file_that_it_carries(open_page):
    page = open_page()
    page.add_script_tag(content=bundle.bundle(ROOT, 'tests/browser/parts.js'))
    seen = page.evaluate("""async () => {
      const slice = 'AAEC'.repeat(1 << 18), element = Object.assign(document.createElement('script'), { type: 'text/plain' });
      element.dataset.file = 'a "file".mgt';
      element.textContent = slice.repeat(6) + '/w==';
      document.body.append(element);
      let turns = 0, reading = true;
      const turn = () => { if (reading) { turns++; setTimeout(turn); } };
      setTimeout(turn);
      const bytes = await parts.embeddedFile('a "file".mgt');
      reading = false;
      return [bytes.length, [...bytes.slice(0, 4)], bytes.at(-1), bytes.every((v, i) => i === bytes.length - 1 || v === i % 3), turns >= 5,
        await parts.embeddedFile('another')];
    }""")
    assert seen == [6 * 3 * (1 << 18) + 1, [0, 1, 2, 0], 255, True, True, None]
