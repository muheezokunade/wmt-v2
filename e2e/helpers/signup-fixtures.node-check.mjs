import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSignupFixtures } from './signup-fixtures.mjs';

const tag = 'r12345a2';
const rec = (suffix, i) => ({email: `qa-signup+${tag}${suffix}-abc123@example.test`,userId:`123e4567-e89b-12d3-a456-42661417400${i}`});
const sample = () => ({...rec('',0),invite:`qa-signup-${tag}-bbbbbbbbbbbb`,moved:rec('m',1),family:{member:rec('f',2),quiet:rec('q',3)}});

test('returns only the four exact fixture IDs in this run', () => {
  const m=sample();
  assert.deepEqual(selectSignupFixtures(tag,m).map(x=>x.userId),
    [m.userId,m.moved.userId,m.family.member.userId,m.family.quiet.userId]);
});
test('rejects an earlier attempt even when all addresses are synthetic', () => {
  const m=sample(); m.family.quiet.email=m.family.quiet.email.replace('a2','a1');
  assert.throws(() => selectSignupFixtures(tag,m), /Invalid signup fixture/);
});
test('rejects a different run’s invite', () => {
  const m=sample(); m.invite=m.invite.replace('12345','99999');
  assert.throws(() => selectSignupFixtures(tag,m), /Invalid signup run marker or invite/);
});
test('rejects missing and malformed markers before choosing any target', () => {
  for (const marker of [undefined,'pr12','r123a2.*']) assert.throws(() => selectSignupFixtures(marker,sample()));
});
test('rejects duplicate IDs and non-test email addresses', () => {
  let m=sample(); m.moved.userId=m.userId; assert.throws(() => selectSignupFixtures(tag,m));
  m=sample(); m.family.member.email='member@example.com'; assert.throws(() => selectSignupFixtures(tag,m));
});
