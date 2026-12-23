/** While the app finds out who's signed in and where: a blank page in the app's colour. Its own small file, so the
 *  signed-in first screen doesn't load the sign-in screens with it (Today's size, #27, 23 Dec). */
export function Waiting() {
  return <div aria-busy="true" style={{ minHeight: '100vh', background: 'var(--surface)' }} />;
}
