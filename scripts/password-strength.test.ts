import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordStrengthLevel } from '../webapp/src/lib/password-strength';

test('strength grows with length and variety, not repetition', () => {
  assert.equal(passwordStrengthLevel(''), 0);
  assert.equal(passwordStrengthLevel('abc123'), 1);
  assert.equal(passwordStrengthLevel('a'.repeat(40)), 1);
  assert.equal(passwordStrengthLevel('P@ssw0rd'), 2);
  assert.equal(passwordStrengthLevel('Tr0ub4dor&3'), 3);
  assert.equal(passwordStrengthLevel('correct-horse-battery-staple'), 4);
});
