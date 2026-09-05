import { expect, test } from 'vitest';

const pluginUrl = new URL('../../../resources/dsh/plugins/task-control.mjs', import.meta.url);
const { createCompletionTracker } = await import(pluginUrl.href);
const config = {
  objective: '写完单部剧本，保留结局',
  completionTools: ['save_script'],
  qualityTool: 'check',
  maxRecoveries: 3,
};

test('read-only tasks never receive a save reminder', () => {
  const tracker = createCompletionTracker({ ...config, completionTools: [] });
  expect(tracker.reminder()).toBeUndefined();
});

test('recovery is bounded and preserves plugin provenance and the original objective', () => {
  const tracker = createCompletionTracker(config);
  const first = tracker.reminder();
  expect(first.source).toMatchObject({ kind: 'plugin', plugin: 'narrativeos-task-control' });
  expect(first.content[0].text).toContain(config.objective);
  expect(first.content[0].text).toContain('不是新的用户要求');
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeUndefined();
});

test('an unrelated save or a rejected commit cannot satisfy the requested deliverable', () => {
  const tracker = createCompletionTracker(config);
  tracker.observe('save_visual', { isError: false });
  tracker.observe('save_script', { isError: true });
  expect(tracker.reminder().content[0].text).toContain('保存失败');
});

test('every script revision invalidates the previous quality acceptance', () => {
  const tracker = createCompletionTracker(config);
  const passed = { isError: false, value: { structuredContent: { episodeAccepted: true } } };
  tracker.observe('check', passed);
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('check', passed);
  expect(tracker.reminder()).toBeUndefined();
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
});

test('ordinary structured tasks finish only after their exact output tool succeeds', () => {
  const tracker = createCompletionTracker({
    ...config,
    completionTools: ['submit_output'],
    qualityTool: undefined,
  });
  tracker.observe('submit_output', { isError: false });
  expect(tracker.reminder()).toBeUndefined();
});
