import { otherSpaceUrl, rememberSpace, type MySpace } from './spaces';

/** Opens another of their groups, on Today. */
export function openGroup(group: MySpace) {
  rememberSpace(group.id);
  window.location.assign(otherSpaceUrl(group));
}
