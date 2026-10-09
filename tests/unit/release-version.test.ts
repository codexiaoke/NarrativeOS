import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareReleaseVersions, parseReleaseVersion, packageArchiveName } from '../../apps/cli/src/runtime/release-version.js';

test('正式版本可以接续旧开发版，跨版本升级与降级按 SemVer 判断', () => {
  const ordered = ['0.1.0-dev.1791555656654', '0.1.0', '0.1.1-beta.2', '0.1.1-beta.11', '0.1.1', '0.2.0', '1.0.0'];
  for (let i = 1; i < ordered.length; i++) {
    assert.equal(compareReleaseVersions(ordered[i]!, ordered[i - 1]!), 1);
    assert.equal(compareReleaseVersions(ordered[i - 1]!, ordered[i]!), -1);
  }
  assert.equal(compareReleaseVersions('0.1.0+build.1', '0.1.0+build.2'), 0);
  assert.equal(compareReleaseVersions('0.1.1-beta', '0.1.1-beta.1'), -1);
});
test('拒绝异常发行版本，归档文件名与 npm scoped 包名一致', () => {
  for (const version of ['01.0.0', '0.1', '0.1.0-beta.01', 'latest', '0.1.0/../../x']) assert.throws(() => parseReleaseVersion(version));
  assert.equal(packageArchiveName('@codexiaoke/narrativeos', '0.1.0'), 'codexiaoke-narrativeos-0.1.0.tgz');
});
