import type { Plugin } from 'vite';

/**
 * OFFLINE-SIZE (Reviewer, #830 26 Dec 02:56; study: docs/engineering/offline-size.md). The phone stores, for offline use,
 * what a member needs: the first load and every member page with what it opens later. Admin pages and the public
 * website aren't stored; they load when opened online, and offline they show "This page didn't load" (RouteError).
 * Sign-in stays stored: a signed-out phone with no connection should still see it.
 *
 * A page's file is left out only if nothing stored reaches it: a part an admin page shares with a member page stays.
 */
export type Away = 'admin' | 'website' | 'dev';

/** Which of the pages that aren't stored a route module belongs to, if any. Paths are relative to the project. */
export function awayGroup(module: string): Away | null {
  const path = module.replace(/\\/g, '/').replace(/^.*?\/src\//, 'src/');
  if (path.startsWith('src/routes/admin/')) return 'admin';
  // The /dev preview pages, in preview and staging builds only: never needed offline, and some show admin screens
  // (PaymentsPreview imports the Payments page), which would otherwise be stored through them.
  if (path.startsWith('src/routes/dev/') || path.startsWith('src/app/devRoutes')) return 'dev';
  if (/^src\/routes\/(website|public|store)\//.test(path) || path.startsWith('src/routes/certificates/Verify')) return 'website';
  return null;
}

export type ChunkLike = {
  fileName: string;
  isEntry: boolean;
  isDynamicEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  dynamicImports: string[];
  css: string[];
  assets: string[];
};

/** The files of the build that the phone doesn't store, from its chunks. */
export function filesLeftOut(chunks: ChunkLike[]): Set<string> {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const away = (chunk: ChunkLike) => chunk.isDynamicEntry && chunk.facadeModuleId !== null && awayGroup(chunk.facadeModuleId) !== null;
  // Kept: everything the first load and the stored pages reach, static or opened later, except a dynamic step into
  // a page that isn't stored. A static import is always followed: if a stored file needs it, it's stored.
  const kept = new Set<string>();
  const queue = chunks.filter((chunk) => chunk.isEntry || (chunk.isDynamicEntry && !away(chunk))).map((chunk) => chunk.fileName);
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (kept.has(file)) continue;
    kept.add(file);
    const chunk = byFile.get(file);
    if (!chunk) continue;
    queue.push(...chunk.imports, ...chunk.dynamicImports.filter((next) => { const to = byFile.get(next); return !to || !away(to); }));
  }
  const keptFiles = new Set<string>();
  for (const file of kept) {
    const chunk = byFile.get(file);
    if (chunk) for (const part of [chunk.fileName, ...chunk.css, ...chunk.assets]) keptFiles.add(part);
  }
  const out = new Set<string>();
  for (const chunk of chunks) {
    if (kept.has(chunk.fileName)) continue;
    for (const part of [chunk.fileName, ...chunk.css, ...chunk.assets]) if (!keptFiles.has(part)) out.add(part);
  }
  return out;
}

/** Fills `leftOut` with the build's files the service worker won't store (read by vite.config.ts's manifestTransforms). */
export function offlineGroups(leftOut: Set<string>): Plugin {
  return {
    name: 'wmt-offline-groups',
    apply: 'build',
    generateBundle(_, bundle) {
      leftOut.clear();
      const chunks: ChunkLike[] = [];
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        const meta = (item as { viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> } }).viteMetadata;
        chunks.push({
          fileName: item.fileName, isEntry: item.isEntry, isDynamicEntry: item.isDynamicEntry, facadeModuleId: item.facadeModuleId,
          imports: item.imports, dynamicImports: item.dynamicImports,
          css: [...(meta?.importedCss ?? [])], assets: [...(meta?.importedAssets ?? [])],
        });
      }
      for (const file of filesLeftOut(chunks)) leftOut.add(file);
    },
  };
}
