import { expect, it } from 'vitest';
import { pdfFromJpegs } from './pdf';

it('MY-PROGRESS: the PDF writer: one page per picture, and every object where the index says it is', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const bytes = pdfFromJpegs([{ jpeg, width: 960, height: 1760 }, { jpeg, width: 960, height: 1500 }], 'My progress, January 2027 (test)');
  const text = new TextDecoder('latin1').decode(bytes);
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text.match(/\/Type \/Page /g)).toHaveLength(2);
  expect(text).toContain('/MediaBox [0 0 360 660]');
  expect(text).toContain('/Title (My progress, January 2027 test)'.replace('test', '\\(test\\)'));
  const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
  expect(text.slice(xref, xref + 4)).toBe('xref');
  const rows = text.slice(xref).split('\n').slice(3).filter((l) => / 00000 n $/.test(l)).map((l) => Number(l.slice(0, 10)));
  rows.forEach((at, i) => expect(text.slice(at, at + String(i + 1).length + 6)).toBe(`${i + 1} 0 obj`));
});
