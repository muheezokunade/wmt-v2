import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changedOnPurpose, plainOk } from './changed-on-purpose.mjs';
import { areas } from './states/states.mjs';

const agreed = [{ pr: 7, states: ['photo: 1 in a post'], pages: ['member-community'] }];
describe('Plain, changed on purpose', () => {
  it('counts only in the pull request it was agreed for', () => {
    expect(changedOnPurpose('states', 'photo: 1 in a post', 'refs/pull/7/merge', agreed)).toBe(true);
    for (const ref of ['refs/pull/77/merge', 'refs/pull/8/merge', 'refs/heads/main', '']) expect(changedOnPurpose('states', 'photo: 1 in a post', ref, agreed)).toBe(false);
  });
  it('counts only for the screens named, in their own check', () => {
    expect(changedOnPurpose('pages', 'member-community', 'refs/pull/7/merge', agreed)).toBe(true);
    expect(changedOnPurpose('pages', 'member-today', 'refs/pull/7/merge', agreed)).toBe(false);
    expect(changedOnPurpose('states', 'member-community', 'refs/pull/7/merge', agreed)).toBe(false);
  });
  it('a named screen that is the same as main is wrong too, and so is any other that differs', () => {
    expect([plainOk(0, false), plainOk(1, false), plainOk(Infinity, true), plainOk(0, true)]).toEqual([true, false, true, false]);
  });
  it('a name can count at one width only, for a screen where the change is hidden at the others', () => {
    const wide = [{ pr: 7, states: ['820 a goal', '1440 a goal', 'a post'], pages: [] }];
    const at = (name, width) => changedOnPurpose('states', name, 'refs/pull/7/merge', wide, width);
    expect([at('a goal', 390), at('a goal', 820), at('a goal', 1440), at('a post', 390)]).toEqual([false, true, true, true]);
  });
  it('admin screens count by name alone or by name at one width (Reviewer, #830 26 Dec)', () => {
    const agreed = [{ pr: 7, admin: ['Members, one open', '1440 Members, no match'] }];
    const at = (name, width) => changedOnPurpose('admin', name, 'refs/pull/7/merge', agreed, width);
    expect([390, 820, 1440].map((w) => at('Members, one open', w))).toEqual([true, true, true]);
    expect([390, 820, 1440].map((w) => at('Members, no match', w))).toEqual([false, false, true]);
    expect(at('Members', 1440)).toBe(false);
    expect(changedOnPurpose('admin', 'Members, one open', 'refs/pull/8/merge', agreed, 390)).toBe(false);
  });
  it('states/admin.mjs gives the name and the width separately, as check.mjs and run.mjs do', () => {
    const src = readFileSync('scripts/looks/states/admin.mjs', 'utf8');
    expect(src).toContain("changedOnPurpose('admin', name, undefined, undefined, width)");
  });
  it('#636 names real states', () => {
    const names = new Set(Object.entries(areas).flatMap(([area, list]) => list.map(([name]) => `${area}: ${name}`)));
    const found = [...names].filter((name) => changedOnPurpose('states', name, 'refs/pull/636/merge'));
    expect(found).toHaveLength(12);
  });
  it('#746 names real states', () => {
    const names = Object.entries(areas).flatMap(([area, list]) => list.map(([name]) => `${area}: ${name}`));
    expect(names.filter((name) => changedOnPurpose('states', name, 'refs/pull/746/merge'))).toHaveLength(17);
  });
  it('#669 names the Pause page only', () => {
    expect(changedOnPurpose('pages', 'member-pause', 'refs/pull/669/merge')).toBe(true);
    expect(changedOnPurpose('pages', 'member-today', 'refs/pull/669/merge')).toBe(false);
  });
});
