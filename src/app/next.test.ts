import { describe, expect, it } from 'vitest';
import { safePath } from './next';

// F-19 (#304): the page to return to after sign-in comes from a link, so it must stay on this site.
// Browsers drop tabs and newlines inside a URL and read a backslash as a slash, so "/\t/evil.example"
// and "/\\evil.example" both turn into "//evil.example", another site.
describe('F-19: where to go after sign-in stays on this site', () => {
  it.each([
    ['a tab after the first slash', '/\t/evil.example'],
    ['a newline after the first slash', '/\n/evil.example'],
    ['a carriage return', '/\r/evil.example'],
    ['a backslash after the first slash', '/\\evil.example'],
    ['a backslash further in', '/invite/\\\\evil.example'],
    ['a null character', '/today\u0000'],
    ['a delete character', '/today\u007f'],
  ])('refuses %s', (_name, path) => {
    expect(safePath(path)).toBeNull();
  });

  it('keeps the paths the app really uses', () => {
    expect(safePath('/invite/abc')).toBe('/invite/abc');
    expect(safePath('/s/wmt/today?from=push#plan')).toBe('/s/wmt/today?from=push#plan');
    expect(safePath('/quran/2:255')).toBe('/quran/2:255');
  });

  it('still refuses other sites and the sign-in pages', () => {
    expect(safePath('//evil.example')).toBeNull();
    expect(safePath('https://evil.example')).toBeNull();
    expect(safePath('/signin')).toBeNull();
    expect(safePath('/auth/callback')).toBeNull();
  });
});
