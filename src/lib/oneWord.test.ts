import { describe, expect, it } from 'vitest';

const files = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** Terms and Privacy are legal wording: they change only when Muheez says so. */
const LEGAL = /routes\/public\/(Terms|Privacy)\.tsx$/;
/** Without the code's own comments, which nobody using the app sees. */
const shown = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('One word for a MUST action (Muheez, 23 Dec)', () => {
  it('no screen says "must do" or "non-negotiable"', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    const found = Object.entries(files).filter(([name, text]) => !LEGAL.test(name) && /must[- ]do\b|non-?negotiable/i.test(shown(text))).map(([name]) => name);
    expect(found).toEqual([]);
  });
});
