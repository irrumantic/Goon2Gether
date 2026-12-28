import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRelease, isNewer } from '../../extension/shared/release.js';

const NAME = 'Goon2Gether';
const release = (over = {}, manifest = {}) => ({ version: '1.2.0', files: { 'manifest.json': JSON.stringify({ name: NAME, version: '1.2.0', ...manifest }), 'shared/a.js': 'a' }, ...over });

test('versions are compared as numbers', () => {
  assert.ok(isNewer('0.10.0', '0.9.9') && isNewer('1.0', '0.9.9') && isNewer('0.4.0.1', '0.4.0'));
  assert.ok(!isNewer('0.4.0', '0.4.0') && !isNewer('0.4', '0.4.0') && !isNewer('0.3.9', '0.4.0'));
});
test('a complete release is accepted', () => {
  assert.deepEqual(cleanRelease(release(), NAME).files.map(([f]) => f), ['manifest.json', 'shared/a.js']);
});
test('files can only go below the folder', () => {
  for (const bad of ['../x.js', 'a/../../x.js', '/etc/x', 'C:\\x', 'a\\b', '.git/config', 'a/.hidden', 'a//b', 'a/', ''])
    assert.equal(cleanRelease(release({ files: { ...release().files, [bad]: 'x' } }), NAME), null, bad);
});
test('anything incomplete, or another extension, is refused', () => {
  for (const bad of [null, 'x', [], {}, release({ version: 'latest' }), release({ version: '1.3.0' }), release({ files: null }), release({ files: { 'a.js': 'x' } }),
    release({ files: { ...release().files, 'b.js': 5 } }), release({}, { name: 'Other' }), release({ files: { 'manifest.json': 'not json' } })])
    assert.equal(cleanRelease(bad, NAME), null, JSON.stringify(bad)?.slice(0, 80));
});
