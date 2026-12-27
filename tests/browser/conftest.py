"""The built page in Chromium. Nothing here goes to the network: the browser is offline, or believes that it is."""
import functools
import http.server
import threading
import zipfile

import pytest
from playwright.sync_api import sync_playwright

from checks import set_theme
from common import ROOT
import bundle

DIST = ROOT / 'dist'
PAGE = 'dcs_mission_generator.html'


@pytest.fixture(scope='session')
def browser():
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch()
        yield chromium
        chromium.close()


@pytest.fixture(scope='session')
def server():
    """The address of dist/ on a server of this machine."""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *_args):
            pass
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(DIST)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield 'http://127.0.0.1:%d/' % httpd.server_port
    httpd.shutdown()
    httpd.server_close()


@pytest.fixture
def open_page(browser):
    """open_page(width, height, language=…, theme=…, touch=…, address=…): the page, started. Any error in its console fails the test."""
    contexts, errors = [], []

    def run(width=1440, height=900, language='fr', theme=None, touch=False, address=None):
        context = browser.new_context(viewport={'width': width, 'height': height}, locale=language, has_touch=touch, is_mobile=touch)
        contexts.append(context)
        context.set_default_timeout(15000)
        if address:
            context.add_init_script("Object.defineProperty(navigator, 'onLine', { get: () => false })")
        else:
            context.set_offline(True)
        page = context.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type in ('error', 'warning') else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(address + PAGE if address else (DIST / PAGE).as_uri())
        page.wait_for_function('window.missionGenerator')
        if theme:
            set_theme(page, theme)
        return page

    yield run
    for context in contexts:
        context.close()
    assert errors == []


@pytest.fixture
def parts(open_page):
    """The page, with the exports of kit.js and rp.js in `parts`: a second copy of these modules, made by tests/browser/parts.js."""
    page = open_page()
    page.add_script_tag(content=bundle.bundle(ROOT, 'tests/browser/parts.js'))
    return page


@pytest.fixture(scope='session')
def small_miz(tmp_path_factory):
    """small_miz(name, theatre=…): the small mission of the tests of the core, as a .miz on the disk."""
    folder, sources = tmp_path_factory.mktemp('miz'), ROOT / 'tests' / 'fixtures' / 'mission'

    def make(name='Petite mission', theatre='Syria'):
        path = folder / f'{name}.miz'
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
            for source in sorted(sources.rglob('*.lua')):
                inside = source.relative_to(sources).as_posix()
                text = source.read_text(encoding='utf-8')
                if inside == 'mission.lua':
                    text = text.replace('["theatre"] = "Syria"', f'["theatre"] = "{theatre}"')
                archive.writestr(inside if inside.endswith('script.lua') else inside.removesuffix('.lua'), text)
            archive.writestr('theatre', theatre)
        return path
    return make
