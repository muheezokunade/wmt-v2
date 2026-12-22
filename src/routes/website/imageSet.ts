const phoneWidth = (name: string) => (name === 'wide' ? 1440 : name.startsWith('gsn-') ? 470 : 480);
const fullWidth = (name: string) => (name === 'wide' ? 1672 : 941);

/** By width, not 1x/2x: a 1440 px screen at 1x used to get the 480 px phone picture, stretched to three times its size (N-136). */
export const imageSet = (name: string) =>
  `/img/website/${name}-1x.webp ${phoneWidth(name)}w, /img/website/${name}-2x.webp ${fullWidth(name)}w`;

/** A portrait photo that covers the screen is at least as wide as the screen, or as 9/16 of its height. */
export const COVERS_SCREEN = 'max(100vw, 56.25vh)';
