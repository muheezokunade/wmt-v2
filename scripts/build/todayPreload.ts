import type { Plugin } from 'vite';

/** What Today is made of: the app, its gate and the screen (src/main.tsx imports the same three). */
const PARTS = ['/src/App.tsx', '/src/app/AppGate.tsx', '/src/routes/tabs/Today.tsx'];
/** Smaller files aren't worth a line in the page; they come with the import itself. */
const WORTH_IT = 3000;

type Chunk = { type: 'chunk'; fileName: string; facadeModuleId: string | null; moduleIds: string[]; imports: string[]; code: string };

/** The JavaScript files these parts need, largest first, without the page's own script and what that brings. */
export function filesFor(parts: string[], bundle: Record<string, { type: string }>, smallest = WORTH_IT): string[] {
  const chunks = Object.values(bundle).filter((file): file is Chunk => file.type === 'chunk');
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const reach = (from: Chunk[]) => {
    const seen = new Set<string>();
    const visit = (chunk: Chunk | undefined) => {
      if (!chunk || seen.has(chunk.fileName)) return;
      seen.add(chunk.fileName);
      chunk.imports.forEach((name) => visit(byName.get(name)));
    };
    from.forEach(visit);
    return seen;
  };
  const wanted = parts.map((part) => {
    const chunk = chunks.find((c) => c.moduleIds.some((id) => id.replace(/\\/g, '/').endsWith(part)));
    if (!chunk) throw new Error(`Today's preload: ${part} is in no file of the build. Has it moved?`);
    return chunk;
  });
  const already = reach(chunks.filter((chunk) => chunk.facadeModuleId?.endsWith('/index.html')));
  return [...reach(wanted)].filter((name) => !already.has(name) && (byName.get(name)?.code.length ?? 0) >= smallest)
    .sort((a, b) => (byName.get(b)?.code.length ?? 0) - (byName.get(a)?.code.length ?? 0));
}

/**
 * Puts a small script before the page's own files. After the stylesheet it would wait for the styles, and the rest of
 * the page with it: nothing could be shown while they were late, not even the recovery screen.
 */
export function placeFirst(html: string, script: string): string {
  const at = html.search(/<script\b[^>]*\bsrc=|<link\b[^>]*\brel="stylesheet"/);
  if (at < 0) throw new Error("Today's preload: the built page names no files of its own.");
  return `${html.slice(0, at)}<script>${script}</script>\n    ${html.slice(at)}`;
}

/**
 * TODAY-FAST (#27, 22 Dec): opened on Today, the page itself asks for the member app's files, instead of the first
 * script finding them once it has loaded and run. Every other address, the public website first of all, gets nothing extra.
 * The Content-Security-Policy plugin runs after this one and allows the script by its fingerprint.
 */
export function todayPreload(): Plugin {
  return {
    name: 'wmt-today-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return html;
        const files = JSON.stringify(filesFor(PARTS, bundle).map((name) => `/${name}`));
        return placeFirst(html, `if(location.pathname==='/today')for(const f of ${files}){const l=document.createElement('link');l.rel='modulepreload';l.href=f;l.crossOrigin='';document.head.append(l)}`);
      },
    },
  };
}
