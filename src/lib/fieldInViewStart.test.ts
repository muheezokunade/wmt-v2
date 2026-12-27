import { describe, expect, it } from 'vitest';
import { typedIn } from './fieldInViewStart';

describe('FIELD-IN-VIEW: the keeper loads on typing, not on choosing', () => {
  it('a text box, a text area and an editable block are typed in', () => {
    const area = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true }); // jsdom doesn't work it out
    expect([typedIn(Object.assign(document.createElement('input'), { type: 'text' })), typedIn(Object.assign(document.createElement('input'), { type: 'email' })), typedIn(area), typedIn(editable)])
      .toEqual([true, true, true, true]);
  });
  it('a photo, a tick box, a choice and a slider are not, so choosing a photo loads nothing', () => {
    expect(['file', 'checkbox', 'radio', 'range'].map((type) => typedIn(Object.assign(document.createElement('input'), { type })))).toEqual([false, false, false, false]);
    expect(typedIn(document.createElement('div'))).toBe(false);
    expect(typedIn(null)).toBe(false);
  });
});
