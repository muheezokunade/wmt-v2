// OFFLINE-SIZE: which files the phone doesn't store.
import { describe, expect, it } from 'vitest';
import { awayGroup, filesLeftOut } from './offlineGroups.ts';

const chunk = (fileName, more = {}) => ({ fileName, isEntry: false, isDynamicEntry: false, facadeModuleId: null, imports: [], dynamicImports: [], css: [], assets: [], ...more });

describe('OFFLINE-SIZE', () => {
  it('names admin and website route modules, and nothing else', () => {
    expect(awayGroup('/home/runner/work/wmt-v2/wmt-v2/src/routes/admin/Members.tsx')).toBe('admin');
    expect(awayGroup('src/routes/website/JoinSeason.tsx')).toBe('website');
    expect(awayGroup('src/routes/public/Privacy.tsx')).toBe('website');
    expect(awayGroup('src/routes/certificates/Verify.tsx')).toBe('website');
    expect(awayGroup('src/routes/certificates/Certificate.tsx')).toBeNull();
    expect(awayGroup('src/routes/auth/SignIn.tsx')).toBeNull();
    // Previews (preview and staging builds): not stored, so an admin page a preview shows isn't stored through it.
    expect(awayGroup('src/routes/dev/PaymentsPreview.tsx')).toBe('dev');
    expect(awayGroup('src/routes/tabs/Today.tsx')).toBeNull();
  });

  it('leaves out an admin page and what only it uses; keeps what a member page shares with it, and sign-in', () => {
    const chunks = [
      chunk('assets/index.js', { isEntry: true, imports: ['assets/App.js'] }),
      chunk('assets/App.js', { dynamicImports: ['assets/Today.js', 'assets/Members.js', 'assets/Privacy.js', 'assets/SignIn.js'] }),
      chunk('assets/Today.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/tabs/Today.tsx', imports: ['assets/shared.js'], dynamicImports: ['assets/TickSheet.js'], css: ['assets/Today.css'] }),
      chunk('assets/TickSheet.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/today/TickSheet.tsx' }),
      chunk('assets/Members.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/admin/Members.tsx', imports: ['assets/shared.js', 'assets/adminOnly.js'], css: ['assets/Members.css', 'assets/Today.css'] }),
      chunk('assets/adminOnly.js'),
      chunk('assets/shared.js'),
      chunk('assets/Privacy.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/public/Privacy.tsx', assets: ['assets/legal.svg'] }),
      chunk('assets/SignIn.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/auth/SignIn.tsx' }),
    ];
    expect([...filesLeftOut(chunks)].sort()).toEqual(['assets/Members.css', 'assets/Members.js', 'assets/Privacy.js', 'assets/adminOnly.js', 'assets/legal.svg']);
  });

  it('keeps an admin page that a stored file imports directly', () => {
    const chunks = [
      chunk('assets/index.js', { isEntry: true, imports: ['assets/Members.js'] }),
      chunk('assets/Members.js', { isDynamicEntry: true, facadeModuleId: 'src/routes/admin/Members.tsx' }),
    ];
    expect([...filesLeftOut(chunks)]).toEqual([]);
  });
});
