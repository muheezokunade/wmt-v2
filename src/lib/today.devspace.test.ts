import { describe, expect, it } from 'vitest';
import { isSpaceId } from './today';

// Reviewer 15 Dec: after #385, /dev/today asked space_settings for 'dev-space' and got a 400, which
// failed e2e/weekly-story.spec.ts (no console errors) on every pull request.
describe('MUST rule lookup on /dev previews', () => {
  it('asks the API only for a real Space id', () => {
    expect(isSpaceId('dev-space')).toBe(false);
    expect(isSpaceId('')).toBe(false);
    expect(isSpaceId('a0800000-0000-4000-8000-0000000000a1')).toBe(true);
  });
});
