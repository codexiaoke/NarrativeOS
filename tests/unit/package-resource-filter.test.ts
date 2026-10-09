import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { COMFY_COMPANION_FILES, packageResourceFilter } from '../../scripts/package-resource-filter.js';

test('发行资源只复制六个companion源码文件，Python缓存和额外文件留在源目录', async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-release-filter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'integrations'), destination = join(root, 'resources');
  const prefix = 'comfyui/narrativeos-h3-continuation';
  const companion = join(source, prefix);
  await mkdir(join(companion, '__pycache__'), { recursive: true });
  await mkdir(join(companion, 'extra'), { recursive: true });
  for (const file of COMFY_COMPANION_FILES) await writeFile(join(companion, file), `source:${file}`);
  await writeFile(join(companion, '__pycache__/nodes.cpython-313.pyc'), 'compiled cache');
  await writeFile(join(companion, 'nodes.pyc'), 'compiled cache');
  await writeFile(join(companion, 'nodes.pyo'), 'compiled cache');
  await writeFile(join(companion, 'user-note.txt'), 'retain user source');
  await writeFile(join(companion, 'extra/not-shipped.py'), 'extra');
  await mkdir(join(source, 'codex'), { recursive: true });
  await writeFile(join(source, 'codex/integration.json'), '{"transport":"stdio"}');
  await cp(source, destination, { recursive: true, filter: path => packageResourceFilter(source, path) });
  assert.deepEqual((await readdir(join(destination, prefix))).sort(), [...COMFY_COMPANION_FILES].sort());
  for (const file of COMFY_COMPANION_FILES)
    assert.equal(await readFile(join(destination, prefix, file), 'utf8'), `source:${file}`);
  assert.equal(await readFile(join(destination, 'codex/integration.json'), 'utf8'), '{"transport":"stdio"}');
  assert.equal(await readFile(join(companion, 'user-note.txt'), 'utf8'), 'retain user source');
  assert.equal(await readFile(join(companion, '__pycache__/nodes.cpython-313.pyc'), 'utf8'), 'compiled cache');
});
