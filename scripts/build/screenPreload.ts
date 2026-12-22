import type { Plugin } from 'vite';

const APP = '/src/App.tsx';
/**
 * The screens worth the lines, and what each is made of. Measured on slow 4G with a slow phone (SLOW-PHONE, #27, 22 Dec):
 * naming every file, styles and small ones too, shows sign-in and Join about 0.2 s sooner. It made Today, Goals and Close your
 * day no faster, so Today keeps its larger files only and the others name none.
 */
const SCREENS: Record<string, { parts: string[]; largerOnly?: boolean }> = {
  '/today': { parts: [APP, '/src/app/AppGate.tsx', '/src/routes/tabs/Today.tsx'], largerOnly: true },
  '/signin': { parts: [APP, '/src/routes/auth/SignIn.tsx'] },
  '/join/2027': { parts: [APP, '/src/routes/website/JoinSeason.tsx'] },
};
/** On Today, smaller files aren't worth a line in the page; they come with the import itself. */
const LARGER = 3000;

type Chunk = {
  type: 'chunk'; fileName: string; facadeModuleId: string | null; moduleIds: string[]; imports: string[]; code: string;
  viteMetadata?: { importedCss: Set<string> };
};

/** The files these parts need, without the page's own script and what that brings: styles first, then JavaScript, largest first. */
export function filesFor(parts: string[], bundle: Record<string, { type: string }>, smallest = 0): string[] {
  const chunks = Object.values(bundle).filter((file): file is Chunk => file.type === 'chunk');
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const reach = (from: Chunk[]) => {
    const seen = new Set<Chunk>();
    const visit = (chunk: Chunk | undefined) => {
      if (!chunk || seen.has(chunk)) return;
      seen.add(chunk);
      chunk.imports.forEach((name) => visit(byName.get(name)));
    };
    from.forEach(visit);
    return [...seen];
  };
  const wanted = parts.map((part) => {
    const chunk = chunks.find((c) => c.moduleIds.some((id) => id.replace(/\\/g, '/').endsWith(part)));
    if (!chunk) throw new Error(`Screen preload: ${part} is in no file of the build. Has it moved?`);
    return chunk;
  });
  const already = reach(chunks.filter((chunk) => chunk.facadeModuleId?.endsWith('/index.html')));
  const needed = reach(wanted).filter((chunk) => !already.includes(chunk));
  const styles = (of: Chunk[]) => of.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])]);
  const loaded = styles(already);
  return [
    ...(smallest ? [] : new Set(styles(needed).filter((name) => !loaded.includes(name)))),
    ...needed.filter((chunk) => chunk.code.length >= smallest).sort((a, b) => b.code.length - a.code.length).map((chunk) => chunk.fileName),
  ];
}

/**
 * Puts a small script before the page's own files. After the stylesheet it would wait for the styles, and the rest of
 * the page with it: nothing could be shown while they were late, not even the recovery screen.
 */
export function placeFirst(html: string, script: string): string {
  const at = html.search(/<script\b[^>]*\bsrc=|<link\b[^>]*\brel="stylesheet"/);
  if (at < 0) throw new Error('Screen preload: the built page names no files of its own.');
  return `${html.slice(0, at)}<script>${script}</script>\n    ${html.slice(at)}`;
}

/**
 * Opened on one of these screens, the page itself asks for the screen's files, instead of the first script finding them
 * once it has loaded and run. Every other address, the home page first of all, asks for nothing extra.
 * The Content-Security-Policy plugin runs after this one and allows the script by its fingerprint.
 */
export function screenPreload(): Plugin {
  return {
    name: 'wmt-screen-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return html;
        const lists = Object.entries(SCREENS).map(([path, { parts, largerOnly }]) => [path, filesFor(parts, bundle, largerOnly ? LARGER : 0)] as const);
        // Each name is written once; a screen is a list of their numbers.
        const files = [...new Set(lists.flatMap(([, names]) => names))];
        const byPath = Object.fromEntries(lists.map(([path, names]) => [path, names.map((name) => files.indexOf(name))]));
        return placeFirst(html, `{const f=${JSON.stringify(files.map((name) => `/${name}`))};for(const i of ${JSON.stringify(byPath)}[location.pathname]||[]){const l=document.createElement('link');if(f[i].endsWith('.css')){l.rel='preload';l.as='style'}else l.rel='modulepreload';l.href=f[i];l.crossOrigin='';document.head.append(l)}}`);
      },
    },
  };
}
