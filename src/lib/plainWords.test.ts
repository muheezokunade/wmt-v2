import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ isSupabaseConfigured: true, supabase: () => ({ rpc }) }));

/** Every piece of text in the app's code that a person could read, without comments, names, addresses or made-up previews. */
function words(): Array<{ at: string; text: string }> {
  const found: Array<{ at: string; text: string }> = [];
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|dev\/|devRoutes|\.d\.ts/.test(f));
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(join('src', file), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      const piece = ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
      if (piece && !ts.isImportDeclaration(node.parent)) found.push({ at: file, text: node.text.replace(/\s+/g, ' ').trim() });
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe('plain words (UX audit M-04, M-05, N-04)', () => {
  const all = words();
  const saying = (word: RegExp, except: string[] = []) => all.filter((w) => word.test(w.text) && !except.some((f) => w.at.endsWith(f))).map((w) => `${w.at}: ${w.text}`);

  it('M-04: calls it a group, never a Space', () => {
    expect(all.length).toBeGreaterThan(1000);
    expect(saying(/(^|[^/\w])Spaces?\b(?!-)/)).toEqual([]);
  });

  it('N-04: calls it a family, never a Buddy Family', () => {
    expect(saying(/\bbuddy famil/i)).toEqual([]);
  });

  // Move me is only shown to someone still on the old app, and certificates.ts holds the stored wording it replaces.
  // The Join page says "new" only while sign-ups are closed, beside the link to today's sign-up (JOIN-SWITCH).
  it('M-05: never reminds a member of the old app', () => {
    expect(saying(/\b(new WMT|old app|new app|original look)\b|, as before/i, ['MoveMe.tsx', 'certificates.ts', 'history.ts', 'JoinSeason.tsx', 'Moved.tsx'])).toEqual([]);
  });

  it('M-05: a belt or streak from before says its year', async () => {
    const { verifyCertificate } = await import('./certificates');
    rpc.mockResolvedValue({ data: { code: 'ABC', detail: 'Reached in WMT before the new app', issued_at: '2026-03-01T12:00:00Z' }, error: null });
    expect((await verifyCertificate('ABC'))?.detail).toBe('Reached in 2026');
    rpc.mockResolvedValue({ data: { code: 'ABC', detail: '2,000 XP', issued_at: '2026-03-01T12:00:00Z' }, error: null });
    expect((await verifyCertificate('ABC'))?.detail).toBe('2,000 XP');
  });
});
