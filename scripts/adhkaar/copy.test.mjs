// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { digest, entriesOf, findAyat, letters, nameSpellings, noteOf, sheet, spellings, takeOut, timesOf, versions } from './copy.mjs';

// Made-up words: no Qur'an here.
const quran = { '9:1': [['قال'], ['شجره', 'شجرة'], ['كبيره'], ['خضراء']], '9:2': [['وماء'], ['بارد'], ['عذب'], ['زلال']] };
const set = { id: 'everyday', ayat: {}, quoted: {} };
const row = (more = {}) => ({ title: ' A title ', arabic: ' كِتَابٌ وَقَلَمٌ ', latin: 'kitab', translation: 'A book', notes: 'Read 3x', source: 'HR. Someone', benefits: 'REWARD', fawaid: 'REWARD', ...more });

describe('copying a text', () => {
  it('changes nothing but the spaces around it, and leaves out what’s said about rewards', () => {
    const [entry] = entriesOf(set, [row()], quran);
    expect(entry).toEqual({ id: 'everyday-1', title: 'A title', times: 3, note: '', source: 'HR. Someone', checked: false, arabic: 'كِتَابٌ وَقَلَمٌ', latin: 'kitab', meaning: 'A book' });
    expect(JSON.stringify(entry)).not.toContain('REWARD');
  });
  it('reads how many times, and keeps a note that says more', () => {
    expect([timesOf('Recite 33x'), timesOf('Read 100x daily'), timesOf(null)]).toEqual([33, 100, 1]);
    expect([noteOf('Recite 33x'), noteOf('Read 100x daily'), noteOf(null)]).toEqual(['', 'Read 100x daily', '']);
  });
  it('sets the marks aside to compare, and nothing else', () => {
    expect(letters('شَجَرَةٌ')).toBe(letters('شجرة'));
    expect(letters('أَحَدٌ')).toBe('احد');
    expect(letters('قلم')).not.toBe(letters('علم'));
  });
});

describe('an ayah inside a text', () => {
  const text = 'كِتَابٌ، شَجَرَةٌ كَبِيرَةٌ خَضْرَاءُ وَمَاءٌ بَارِدٌ عَذْبٌ زُلَالٌ، وَقَلَمٌ';
  it('becomes a marker that says which words, and the text’s own words stay as they were', () => {
    const place = findAyat(text, ['9:1', '9:2'], quran);
    expect(text.slice(0, place.from) + place.marker + text.slice(place.to)).toBe('كِتَابٌ، {9:1:2-4/4 9:2:1-4/4}، وَقَلَمٌ');
  });
  it('stops the script if one word differs, one is missing, or it’s there twice', () => {
    expect(() => findAyat(text.replace('بَارِدٌ', 'حَارٌّ'), ['9:1', '9:2'], quran)).toThrow(/not once/);
    expect(() => findAyat(text.replace(' زُلَالٌ', ''), ['9:1', '9:2'], quran)).toThrow(/not once/);
    expect(() => findAyat(`${text} ${text}`, ['9:1', '9:2'], quran)).toThrow(/not once/);
  });
  it('is taken out of the other two by its clauses', () => {
    expect(takeOut('one, two, three four. five six', [2, 3], '.,')).toBe('one, {ayah}. five six');
    expect(takeOut('One. Two. Three.', [1, 1], '.')).toBe('{ayah}. Two. Three.');
    expect(() => takeOut('One.', [2, 2], '.')).toThrow();
  });
  it('alone has no text of its own, and stops the script if there are words beside it', () => {
    const whole = { ...set, ayat: { 1: ['9:2'] } };
    expect(entriesOf(whole, [row({ arabic: 'وماء بارد عذب زلال' })], quran)[0]).toEqual({ id: 'everyday-1', title: 'A title', times: 3, note: '', source: 'HR. Someone', checked: false, ayat: ['9:2'] });
    expect(() => entriesOf(whole, [row({ arabic: 'وماء بارد عذب زلال قلم' })], quran)).toThrow(/words of its own/);
  });
});

describe('the checking sheet', () => {
  const words = 'واحد اثنان ثلاثه اربعه خمسه سته';
  const entry = (id, more) => ({ id, title: id, times: 1, note: '', source: 'S', checked: false, arabic: words, latin: 'a b', meaning: 'M', ...more });
  const sets = [{ id: 'morning', entries: [entry('morning-1'), entry('morning-2', { ayat: ['9:2'], arabic: undefined, latin: undefined, meaning: undefined })] }, { id: 'evening', entries: [entry('evening-1', { arabic: words.replace('سته', 'سبعه') })] }];
  it('puts two versions side by side, and one that’s the same nowhere', () => {
    expect(versions(sets).map(({ a, b, differs }) => [a.id, b.id, differs])).toEqual([['morning-1', 'evening-1', ['arabic']]]);
    expect(versions([sets[0], { id: 'evening', entries: [entry('evening-1')] }])).toEqual([]);
    const page = sheet({ sets, licence: 'MIT <License>' });
    expect(page).toContain('<mark>سبعه</mark>');
    expect(page).toContain('MIT &lt;License&gt;');
    expect(page).toContain('Qur’an 9:2.');
  });
  it('shows a word or a name written more than one way, as copied, with where each is', () => {
    const two = [{ id: 'morning', entries: [entry('morning-1', { arabic: 'واحد قَدِيْرُ.', source: 'HR. Bukhari 1' }), entry('morning-2', { arabic: 'قَدِيْرُ', source: 'Bukhari 2' })] }, { id: 'evening', entries: [entry('evening-1', { arabic: 'قَدِيرٌ', source: 'Bukari 3' })] }];
    expect(spellings(two, 'قدير').map((way) => [way.said, way.in.map((e) => e.id)])).toEqual([['واحد قَدِيْرُ', ['morning-1', 'morning-2']], ['قَدِيرٌ', ['evening-1']]]);
    expect(nameSpellings(two).map((ways) => ways.map(([name, where]) => [name, where.length]))).toEqual([[['Bukhari', 2], ['Bukari', 1]]]);
    expect(sheet({ sets: two, licence: '' })).toContain('version 2');
  });
  it('leaves the tick out of the digest, and nothing else', () => {
    const ticked = [{ ...sets[0], entries: [{ ...sets[0].entries[0], checked: true }, sets[0].entries[1]] }, sets[1]];
    expect(digest(ticked)).toBe(digest(sets));
    expect(digest([{ ...sets[0], entries: [{ ...sets[0].entries[0], source: 'T' }, sets[0].entries[1]] }, sets[1]])).not.toBe(digest(sets));
  });
});
