"""Real missions with more than a thousand groups, from the folder MG_PRIVATE_MISSIONS: nothing of them is written anywhere."""
import os
from pathlib import Path

import pytest

from user import open_miz

FOLDER = os.environ.get('MG_PRIVATE_MISSIONS')
MISSIONS = sorted(Path(FOLDER).glob('*.miz'), key=lambda path: -path.stat().st_size)[:2] if FOLDER else []

# milliseconds until what is asked is on the screen
UNTIL_SEEN = """async run => {
  const seen = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)));
  await seen();
  const start = performance.now();
  await (0, eval)(run)(missionGenerator);
  document.body.getBoundingClientRect();
  return performance.now() - start;
}"""
STEP = """app => {
  globalThis.gesture ??= app.session.gesture('op.move');
  globalThis.to = { x: (globalThis.to ?? spot).x + 10, y: spot.y };
  gesture.update('move_objects', { refs: [{ kind: 'group', id: spot.id }], to });
}"""


@pytest.mark.skipif(not MISSIONS, reason='MG_PRIVATE_MISSIONS gives no mission')
@pytest.mark.parametrize('index', range(len(MISSIONS)))
def test_a_thousand_groups_open_and_answer_at_once(online, index):
    mission = online()
    page = mission.page
    page.evaluate("""() => { globalThis.opened = new Promise(done => missionGenerator.onChange(what => {
      if (what === 'mission') requestAnimationFrame(() => setTimeout(() => done(performance.now())));
    })); }""")
    page.evaluate("document.addEventListener('change', () => { globalThis.chosenAt = performance.now(); }, true)")
    open_miz(mission, MISSIONS[index])
    total = mission.ask('list_objects', kind='group', limit=1)['total']
    times = {'open': page.evaluate('opened.then(at => at - (globalThis.chosenAt ?? 0))')}
    for tab in ('triggers', 'settings', 'briefing', 'mission'):
        times[tab] = page.evaluate(UNTIL_SEEN, f"app => app.show('{tab}')")
    page.evaluate("""() => {
      const item = missionGenerator.store.run('list_objects', { kind: 'group', category: 'vehicle', limit: 1 }).items[0];
      globalThis.spot = { id: item.id, x: item.x, y: item.y };
    }""")
    mission.edit()
    steps = [page.evaluate(UNTIL_SEEN, STEP) for _ in range(10)]
    times['drag'] = sorted(steps)[len(steps) // 2]
    page.evaluate('gesture.commit()')
    print(total, {name: round(ms) for name, ms in times.items()})
    assert times['open'] < 2000 and times['drag'] < 50 and max(times.values()) < 2000
