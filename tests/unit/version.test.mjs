import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, isVersion } from '../../extension/shared/version.js';

test('versions are compared as numbers', () => {
  assert.ok(isNewer('0.10.0', '0.9.9') && isNewer('1.0', '0.9.9') && isNewer('0.4.0.1', '0.4.0'));
  assert.ok(!isNewer('0.4.0', '0.4.0') && !isNewer('0.4', '0.4.0') && !isNewer('0.3.9', '0.4.0'));
});
test('only version numbers are taken for one', () => {
  assert.ok(['0.4.0', '1.0', '1.2.3.4'].every(isVersion));
  assert.ok(![undefined, null, 5, '', '1', 'latest', '1.0.0-beta', '1.0.0\n', '<b>1.0</b>', ['1.0']].some(isVersion));
});
