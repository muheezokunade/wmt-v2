import { describe, expect, it } from 'vitest';
import { filesFor, placeFirst, screenPreload } from './screenPreload';

const chunk = (fileName, imports = [], moduleIds = [], size = 10, facadeModuleId = null, css = []) =>
  [fileName, { type: 'chunk', fileName, imports, moduleIds, facadeModuleId, code: 'x'.repeat(size), viteMetadata: { importedCss: new Set(css) } }];
const bundle = Object.fromEntries([
  chunk('index.js', ['react.js'], [], 50, '/app/index.html', ['index.css']),
  chunk('react.js', [], [], 500),
  chunk('app.js', ['react.js', 'router.js'], ['/app/src/App.tsx'], 40, null, ['index.css', 'app.css']),
  chunk('router.js', ['app.js'], [], 300),
  chunk('today.js', ['tiny.js'], ['/app/src/routes/tabs/Today.tsx'], 100, null, ['today.css']),
  chunk('tiny.js', [], [], 1),
  chunk('gate.js', [], ['/app/src/app/AppGate.tsx'], 4000),
  chunk('signin.js', ['tiny.js'], ['/app/src/routes/auth/SignIn.tsx'], 90, null, ['auth.css']),
  chunk('join.js', [], ['/app/src/routes/website/JoinSeason.tsx'], 80),
  chunk('admin.js', [], ['/app/src/routes/admin/Admin.tsx'], 900),
]);

describe('the page names the files of the screen it opens on', () => {
  it('all they need, styles first, then largest first; not what the page already loads, or other screens', () => {
    expect(filesFor(['/src/App.tsx', '/src/routes/tabs/Today.tsx'], bundle)).toEqual(['app.css', 'today.css', 'router.js', 'today.js', 'app.js', 'tiny.js']);
  });
  it('only the larger scripts, when asked (TODAY-FAST)', () => {
    expect(filesFor(['/src/App.tsx', '/src/routes/tabs/Today.tsx'], bundle, 40)).toEqual(['router.js', 'today.js', 'app.js']);
  });
  it('fails the build when a part has moved, instead of quietly going slow', () => {
    expect(() => filesFor(['/src/routes/tabs/Gone.tsx'], bundle)).toThrow(/Has it moved/);
  });
  it('adds them on that screen only', () => {
    const html = screenPreload().transformIndexHtml.handler('<head><link rel="stylesheet" href="/a.css"></head>', { bundle });
    const script = html.match(/<script>(.*?)<\/script>/)[1];
    const run = (pathname) => {
      const added = [];
      new Function('location', 'document', script)({ pathname }, { createElement: () => ({}), head: { append: (l) => added.push(l) } });
      return added;
    };
    expect(run('/today').map((l) => l.href)).toEqual(['/gate.js']);
    expect(run('/signin').map((l) => [l.rel, l.as, l.href])).toEqual([
      ['preload', 'style', '/app.css'], ['preload', 'style', '/auth.css'], ['modulepreload', undefined, '/router.js'],
      ['modulepreload', undefined, '/signin.js'], ['modulepreload', undefined, '/app.js'], ['modulepreload', undefined, '/tiny.js'],
    ]);
    expect(run('/join/2027').map((l) => l.href)).toContain('/join.js');
    for (const other of ['/', '/you', '/goals']) expect(run(other)).toEqual([]);
  });
  it("comes before the page's own files, so late styles can't hold it or the rest of the page", () => {
    const head = '<meta charset="UTF-8"><script>1</script>\n    <script type="module" src="/a.js"></script>\n    <link rel="stylesheet" href="/a.css">';
    const at = (text) => placeFirst(head, 'mine()').indexOf(text);
    expect(at('charset')).toBeLessThan(at('mine()'));
    expect(at('mine()')).toBeLessThan(at('/a.js'));
    expect(at('mine()')).toBeLessThan(at('/a.css'));
    expect(() => placeFirst('<head></head>', 'mine()')).toThrow(/names no files/);
  });
});
