/** Where Mission Plan is, from the address of this page. */

const PUBLIC = 'https://mirabellebenou.github.io/dcs-mission-plan/';
const [OURS, THEIRS] = ['mission-generator', 'mission-plan'];

/**
 * Mission Plan is next to this page, in the folder of the same name but for the tool. It listens to no page of a disk, and nothing says
 * where it is when no folder has our name: the public one then opens by itself, and the file is given by hand.
 * @param {{ protocol: string, origin: string, pathname: string }} here  as `location` has them
 * @returns {{ address: string, isNear: boolean }}
 */
export function missionPlanFrom({ protocol, origin, pathname }) {
  const folders = pathname.split('/').slice(0, -1), at = folders.findLastIndex(folder => folder.includes(OURS));
  if (protocol === 'file:' || at < 0) return { address: PUBLIC, isNear: false };
  return { address: `${origin}${[...folders.slice(0, at), folders[at].replace(OURS, THEIRS), ''].join('/')}`, isNear: true };
}
