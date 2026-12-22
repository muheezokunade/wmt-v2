import { describe, expect, it } from 'vitest';
import { filesFor, placeFirst, todayPreload } from './todayPreload';

const chunk = (fileName, imports = [], moduleIds = [], size = 10, facadeModuleId = null) =>
  [fileName, { type: 'chunk', fileName, imports, moduleIds, facadeModuleId, code: 'x'.repeat(size) }];
const bundle = Object.fromEntries([
  chunk('index.js', ['react.js'], [], 50, '/app/index.html'),
  chunk('react.js', [], [], 500),
  chunk('app.js', ['react.js', 'router.js'], ['/app/src/App.tsx'], 40),
  chunk('router.js', ['app.js'], [], 300),
  chunk('today.js', ['tiny.js'], ['/app/src/routes/tabs/Today.tsx'], 100),
  chunk('tiny.js', [], [], 1),
  chunk('admin.js', [], ['/app/src/routes/admin/Admin.tsx'], 900),
  ['today.css', { type: 'asset', fileName: 'today.css' }],
]);

describe("TODAY-FAST: the page names Today's files", () => {
  it('all they need, largest first; not what the page already loads, tiny files or other screens', () => {
    expect(filesFor(['/src/App.tsx', '/src/routes/tabs/Today.tsx'], bundle, 10)).toEqual(['router.js', 'today.js', 'app.js']);
  });
  it('fails the build when a part has moved, instead of quietly going slow', () => {
    expect(() => filesFor(['/src/routes/tabs/Gone.tsx'], bundle)).toThrow(/Has it moved/);
  });
  it('adds them on /today only', () => {
    const gate = Object.fromEntries([chunk('gate.js', [], ['/app/src/app/AppGate.tsx'], 4000)]);
    const html = todayPreload().transformIndexHtml.handler('<head><link rel="stylesheet" href="/a.css"></head>', { bundle: { ...bundle, ...gate } });
    const script = html.match(/<script>(.*?)<\/script>/)[1];
    const run = (pathname) => {
      const added = [];
      new Function('location', 'document', script)({ pathname }, { createElement: () => ({}), head: { append: (l) => added.push(l.href) } });
      return added;
    };
    expect(run('/today')).toEqual(['/gate.js']);
    expect(run('/')).toEqual([]);
    expect(run('/you')).toEqual([]);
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
