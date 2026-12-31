/** The list of the maps, in families. */

const offOption = (label, value) => Object.assign(new Option(label, value), { disabled: true });

/**
 * The maps whose ground we have, those without it, and those of DCS on which nobody can place a point yet, which cannot be taken. With a
 * mission open, the list has its map only, and a line that cannot be taken says why. An offline page has no families.
 * @param {HTMLSelectElement} list  as the Route Planner filled it
 * @param {{ locked: boolean, bare: string[], unplaced: { id: string, name: string }[], textOf: (key: string) => string }} maps
 */
export function sortTheatres(list, { locked, bare, unplaced, textOf }) {
  const offered = [...list.options], isBare = ({ value }) => bare.includes(value);
  if (locked) return list.add(offOption(textOf('locked'), ''));
  if (offered.length < 2 || !offered.some(isBare)) return;
  const families = { withGround: offered.filter(option => !isBare(option)), withoutGround: offered.filter(isBare),
    unplaced: unplaced.map(({ id, name }) => offOption(name, id)) };
  list.replaceChildren(...Object.entries(families).filter(([, options]) => options.length).map(([family, options]) => {
    const group = Object.assign(document.createElement('optgroup'), { label: textOf(family) });
    group.append(...options);
    return group;
  }));
}
