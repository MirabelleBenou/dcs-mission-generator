/** The commands of the view, in a corner of it: undo, the mode, the relief, where one looks, the arrows. */
import { el, rewrite } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { isOpen, keepOpen, mode, setMode } from '../rp.js';
import { redo, stepName, undo } from '../undo.js';
import { padOf } from './pad.js';
import { createHint } from '../map/hint.js';

const PAD = 'view3d.pad';
const touch = matchMedia('(pointer: coarse)');                      // two fingers do better than the arrows: they wait for a button
const NAMED_MS = 2000;
let eyeNamed = false;                                              // once a session, the eye says its name to a finger

export class Commands {
  /** @param {import('./view.js').View} view */
  constructor(view) {
    this.view = view;
    this.element = el('div', { class: 'mg-3d-commands' });
    /** Looks from the unit, and back: the bar takes it while one edits. */
    this.fromUnit = button({ label: t('view3d.fromUnit'), icon: 'eye', iconOnly: true, name: 'view3d.unit', pressed: false,
      onClick: () => view.look(view.camera?.mode === 'unit' ? 'table' : 'unit') });
    this.fromUnit.addEventListener('pointerdown', event => this.nameEye(event));
  }

  /** A finger sees no title: the first time, the words of the eye stand above it for a moment. */
  nameEye({ pointerType, clientX, clientY }) {
    if (pointerType !== 'touch' || eyeNamed) return;
    eyeNamed = true;
    const say = createHint(this.view.element), { left, top } = this.view.element.getBoundingClientRect();
    say({ x: clientX - left, y: clientY - top, finger: true }, this.fromUnit.title);
    setTimeout(() => say(null), NAMED_MS);
  }

  write() {
    const { view } = this, { camera, stage, app } = view, stretched = camera?.wantedStretch > 1, disabled = !camera;
    const command = (id, icon, onClick) => button({ label: t(`view3d.${id}`), icon, iconOnly: true, name: `view3d.${id}`, disabled,
      onClick });
    const north = command('north', 'north', () => view.go(() => camera.faceNorth()));
    const all = command('all', 'overview', () => view.go(() => camera.seeAll()));
    const centre = command('centre', 'centre', () => view.recentre());
    const exaggerate = () => {
      camera.wantedStretch = stretched ? 1 : 2;
    };
    const stretch = button({ label: stretched ? '×2' : '×1', name: 'view3d.stretch', pressed: stretched,
      disabled: camera?.mode !== 'table', onClick: () => view.go(exaggerate, 450) });
    for (const name of ['title', 'aria-label']) stretch.setAttribute(name, t('view3d.stretch'));
    const close = button({ label: t('view3d.close'), icon: 'close', iconOnly: true, name: 'view3d.close', onClick: () => view.close() });
    const edits = mode() === 'edit', hasPad = isOpen(PAD, !touch.matches);
    const edit = button({ label: t('mode.edit'), icon: 'choose', iconOnly: true, name: 'view3d.edit', pressed: edits,
      onClick: () => setMode(edits ? 'read' : 'edit') });
    const arrows = button({ label: t('view3d.pad.show'), icon: 'arrows', iconOnly: true, name: 'view3d.pad', pressed: hasPad,
      onClick: () => {
        keepOpen(PAD, !hasPad);
        this.write();
      } });
    const step = (id, can, run) => button({ label: t(id), icon: id, iconOnly: true, name: `view3d.${id}`, disabled: !app.store?.[can],
      onClick: () => run(app) });
    this.steps = { undo: step('undo', 'canUndo', undo), redo: step('redo', 'canRedo', redo) };
    this.needle = north.querySelector('svg');
    rewrite(this.element, [close, this.steps.undo, this.steps.redo, edit, stretch, all, centre, north, arrows, !edits && this.fromUnit,
      hasPad && padOf(stage, disabled)]);
    this.writeSteps();
    this.writeFromUnit();
  }

  /** What « Undo » and « Redo » would do now. */
  writeSteps() {
    const { store } = this.view.app;
    for (const [id, step] of Object.entries(this.steps ?? {})) {
      const label = store[`${id}Label`], name = label ? t(`${id}.named`, { action: stepName(label) }) : t(id);
      step.disabled = !label;
      for (const attribute of ['title', 'aria-label']) step.setAttribute(attribute, name);
    }
  }

  writeFromUnit() {
    const { view: { camera, chosen }, fromUnit } = this, isThere = camera?.mode === 'unit';
    fromUnit.hidden = !chosen;
    fromUnit.setAttribute('aria-pressed', String(isThere));
    for (const name of ['title', 'aria-label']) fromUnit.setAttribute(name, t(isThere ? 'view3d.back' : 'view3d.fromUnit'));
  }
}
