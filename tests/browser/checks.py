"""What is measured on a screen: each script returns the list of what is wrong, empty when all is well."""

THEMES = ['cw-nato', 'cw-soviet', 'modern-nato', 'modern-east', 'cartes-jour', 'cartes-nuit', 'archives-jour', 'archives-nuit']


def set_theme(page, theme):
    """Chooses a theme in the list of the bar, and waits for its fonts: a text measured before is not the one that is read."""
    page.evaluate("""async id => {
      const list = document.getElementById('theme');
      list.value = id;
      list.dispatchEvent(new Event('change', { bubbles: true }));
      document.body.getBoundingClientRect();
      await document.fonts.ready;
    }""", theme)


# our elements that are in sight, and a short name for each
OURS = """
const PLACES = ['#mg', '.mg-bottom', '.mg-tools', '.mg-commands', '.mg-window', '.mg-helper', '.mg-card-map', '.mg-folded-list',
  '.mg-pick', '.mg-3d', '#rp-prof'];
const shown = [...document.querySelectorAll(PLACES.map(place => `${place} *`).join())]
  .filter(e => e.checkVisibility({ visibilityProperty: true }) && !e.closest('svg'));
const name = e => `${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 30)}"`;
"""

# an element wider than its place, or a page that scrolls sideways
OVERFLOW = '() => {' + OURS + """
  const cut = e => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline';
  const out = shown.filter(cut).map(name);
  for (const e of shown) {
    const { left, right } = e.getBoundingClientRect();
    if (left < -1 || right > innerWidth + 1) out.push('outside: ' + name(e));
  }
  if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide`);
  return out;
}"""

# what two measures below share: a colour as the eye gets it, over all that is behind it
SEEN = OURS + """
  const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const mixed = colours => {
    brush.clearRect(0, 0, 1, 1);
    for (const colour of ['#fff', ...colours]) { brush.fillStyle = colour; brush.fillRect(0, 0, 1, 1); }
    return [...brush.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const layers = e => (e ? [...layers(e.parentElement), getComputedStyle(e).backgroundColor] : []);
  const shine = colour => colour.map(v => v / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const between = (one, other) => {
    const [low, high] = [shine(one), shine(other)].sort((a, b) => a - b);
    return (high + .05) / (low + .05);
  };
"""

# a command or a field whose edge is under 3:1 against what is around it; one without an edge says what it is in another way
EDGES = '() => {' + SEEN + """
  const out = [];
  for (const e of shown) {
    if (!e.matches('button, input:not([type=checkbox], [type=range]), textarea') || e.disabled) continue;
    const style = getComputedStyle(e), around = layers(e.parentElement);
    if (style.borderBottomStyle === 'none' || !parseFloat(style.borderBottomWidth)) continue;
    if (mixed([...around, style.borderBottomColor]).join() === mixed(around).join()) continue;
    const ratio = between(mixed([...around, style.borderBottomColor]), mixed(around));
    if (ratio < 3) out.push(`${ratio.toFixed(2)}:1 ${name(e)}`);
  }
  return out;
}"""

# what is chosen, without its tint or without its bar of three pixels
CHOSEN = '() => {' + SEEN + """
  const out = [], on = '[aria-selected=true], [aria-checked=true], [aria-pressed=true]:not(.mg-quiet), [aria-current]';
  for (const e of shown.filter(e => e.matches(on) && e.closest('#mg, .mg-tools, .mg-bottom, .mg-window, .mg-helper'))) {
    const style = getComputedStyle(e), around = layers(e.parentElement);
    const tint = between(mixed([...around, style.backgroundColor]), mixed(around));
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(side => style[`border${side}Width`] === '3px'
      && !/, 0\\)$/.test(style[`border${side}Color`]));
    if (tint < 1.12) out.push(`tint ${tint.toFixed(2)}:1 ${name(e)}`);
    if (!sides.length && !/ (3px 0px|0px -3px) 0px 0px inset/.test(style.boxShadow)) out.push(`no bar ${name(e)}`);
  }
  return out;
}"""

# a button or a field under 44 pixels; a box to tick counts with its line, which ticks it as well
SMALL_TARGETS = '() => {' + OURS + """
  return shown.filter(e => e.matches('button, input, select, textarea')).filter(e => {
    const { width, height } = (e.type === 'checkbox' && e.closest('label') || e).getBoundingClientRect();
    return width < 43.5 || height < 43.5;
  }).map(name);
}"""

# a text under 4.5:1 against what is really behind it, or under 12 pixels; the signs that a style puts before a text count as well
CONTRAST = '() => {' + OURS + """
  const rgba = text => { const [r, g, b, a = 1] = text.match(/[\\d.]+/g).map(Number); return { r, g, b, a }; };
  const over = (top, under) => {
    const mix = c => top[c] * top.a + under[c] * (1 - top.a);
    return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
  };
  const behind = e => {
    const own = rgba(getComputedStyle(e).backgroundColor);
    return own.a === 1 ? own : over(own, e.parentElement ? behind(e.parentElement) : { r: 255, g: 255, b: 255, a: 1 });
  };
  const light = c => [c.r, c.g, c.b].map(v => v / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const out = [];
  for (const e of shown) {
    if (e.closest(':disabled')) continue;
    const writes = [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()), sign = getComputedStyle(e, '::before');
    const isSeen = /^"[^"]*\\S[^"]*"$/.test(sign.content);
    for (const [style, what] of [[writes && getComputedStyle(e), ''], [isSeen && sign, `${sign.content} `]]) {
      if (!style) continue;
      const back = behind(e), [low, high] = [light(over(rgba(style.color), back)), light(back)].sort((a, b) => a - b);
      const ratio = (high + .05) / (low + .05);
      if (ratio < 4.5) out.push(`${ratio.toFixed(2)}:1 ${what}${name(e)}`);
      if (parseFloat(style.fontSize) < 12) out.push(`${style.fontSize} ${what}${name(e)}`);
    }
  }
  return out;
}"""


def unfold_the_bar(page, label):
    """From 1024 px on, the buttons that have no room in the editing bar are under « … »: one opens it first."""
    more = page.locator('[name="tools.more"][aria-expanded=false]')
    folded = "(menu, label) => [...menu.children].some(one => one.textContent.trim() === label)"
    if more.count() and page.locator('.mg-tool-menu').evaluate(folded, label):
        more.click()
