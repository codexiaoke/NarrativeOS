import { builtinModules, createRequire } from 'node:module';
import { cp, mkdtemp, mkdir, symlink, writeFile, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'vite';
import { prepareBailianEvaluationProfile } from '../../../packages/runtime-dsh/src/bailian-models.ts';
import { evaluationBudgetFromEnvironment } from '../src/main/evaluation/budget-limits.ts';
import { superviseEvaluationProcess } from '../src/main/evaluation/process-supervisor.ts';

const desktopRoot = path.resolve(import.meta.dirname, '..');
const projectRoot = path.resolve(desktopRoot, '../..');
const budget = evaluationBudgetFromEnvironment(process.env);
const sourceRoot =
  process.env.NARRATIVEOS_EVAL_CREDENTIAL_ROOT ??
  path.join(
    homedir(),
    process.platform === 'darwin' ? 'Library/Application Support' : '.config',
    'NarrativeOS',
  );
const source = new DatabaseSync(path.join(sourceRoot, 'workspace/workspace.sqlite'), {
  readOnly: true,
});
let configuration;
try {
  const row = source
    .prepare('SELECT configuration_json FROM workspace_ai_model_settings LIMIT 1')
    .get();
  if (!row) throw new Error('No configured model profile found.');
  configuration = JSON.parse(row.configuration_json);
} finally {
  source.close();
}
const configuredProfile = configuration.profiles.find(
  (p) => p.id === (process.env.NARRATIVEOS_EVAL_PROVIDER ?? configuration.selection.providerId),
);
const modelId = process.env.NARRATIVEOS_EVAL_MODEL ?? configuration.selection.modelId;
const profile = configuredProfile && prepareBailianEvaluationProfile(configuredProfile, modelId);
const model = profile?.models.find((m) => m.id === modelId);
if (!model) throw new Error('Configured evaluation model not found.');
const reasoningEffort =
  process.env.NARRATIVEOS_EVAL_REASONING ??
  (model.reasoningEfforts.includes(configuration.selection.reasoningEffort)
    ? configuration.selection.reasoningEffort
    : model.reasoningEfforts.at(-1));
if (!model.reasoningEfforts.includes(reasoningEffort))
  throw new Error('The evaluation model does not support the requested reasoning effort.');
const factReasoningEffort = process.env.NARRATIVEOS_EVAL_FACT_REASONING;
if (factReasoningEffort && !model.reasoningEfforts.includes(factReasoningEffort))
  throw new Error('The evaluation model does not support the requested fact reasoning effort.');
const consumerResumeRoot = process.env.NARRATIVEOS_EVAL_CONSUMER_RESUME_ROOT;
const consumerResumeMessage =
  process.env.NARRATIVEOS_EVAL_CONSUMER_MESSAGE_FILE === undefined
    ? undefined
    : await readFile(process.env.NARRATIVEOS_EVAL_CONSUMER_MESSAGE_FILE, 'utf8');
if (
  consumerResumeRoot &&
  (!path.isAbsolute(consumerResumeRoot) ||
    !path.basename(consumerResumeRoot).startsWith('narrativeos-agent-eval-') ||
    !process.env.NARRATIVEOS_EVAL_CONSUMER_RESUME_PHASE ||
    process.env.NARRATIVEOS_EVAL_CASES !== 'consumer-workflow')
)
  throw new Error('Consumer resume requires an isolated consumer evaluation root.');
if (consumerResumeMessage !== undefined && !consumerResumeRoot)
  throw new Error('A custom consumer message is only valid for an isolated resumed evaluation.');
const root = consumerResumeRoot ?? (await mkdtemp(path.join(tmpdir(), 'narrativeos-agent-eval-')));
if (consumerResumeRoot) {
  const checkpoint = JSON.parse(await readFile(path.join(root, 'consumer-workflow.json'), 'utf8'));
  if (!checkpoint.projectId || !checkpoint.sessionId || !checkpoint.turns?.length)
    throw new Error('No saved consumer conversation to resume.');
  const archive = path.join(root, 'attempts', String(Date.now()));
  await mkdir(archive, { recursive: true });
  for (const file of ['consumer-workflow.json', 'report.json'])
    await cp(path.join(root, file), path.join(archive, file));
}
let textProductionProjectId;
const replayRoot = process.env.NARRATIVEOS_EVAL_TEXT_REPLAY_ROOT;
const textWorkflowResumeRoot = process.env.NARRATIVEOS_EVAL_WORKFLOW_REPLAY_ROOT;
if (textWorkflowResumeRoot !== undefined) {
  if (
    replayRoot !== undefined ||
    !path.isAbsolute(textWorkflowResumeRoot) ||
    !path.basename(textWorkflowResumeRoot).startsWith('narrativeos-agent-eval-')
  )
    throw new Error('Workflow replay requires its own isolated evaluation root.');
  const checkpoint = JSON.parse(
    await readFile(path.join(textWorkflowResumeRoot, 'text-workflow-checkpoint.json'), 'utf8'),
  );
  if (typeof checkpoint.projectId !== 'string')
    throw new Error('Workflow has no saved project to resume.');
  await cp(path.join(textWorkflowResumeRoot, 'workspace'), path.join(root, 'workspace'), {
    recursive: true,
  });
}
if (replayRoot !== undefined) {
  if (
    !path.isAbsolute(replayRoot) ||
    !path.basename(replayRoot).startsWith('narrativeos-agent-eval-')
  )
    throw new Error('Text replay must use an isolated evaluation root.');
  const checkpoint = JSON.parse(
    await readFile(path.join(replayRoot, 'text-production-checkpoint.json'), 'utf8'),
  );
  if (
    checkpoint.phases?.at(-1)?.run?.status !== 'completed' ||
    typeof checkpoint.projectId !== 'string'
  )
    throw new Error('Text revision replay requires a completed, saved production checkpoint.');
  await cp(path.join(replayRoot, 'workspace'), path.join(root, 'workspace'), { recursive: true });
  textProductionProjectId = checkpoint.projectId;
}
const textProductionMessage =
  process.env.NARRATIVEOS_EVAL_TEXT_MESSAGE_FILE === undefined
    ? undefined
    : await readFile(process.env.NARRATIVEOS_EVAL_TEXT_MESSAGE_FILE, 'utf8');
let imageReplayProjectId;
const imageReplayRoot = process.env.NARRATIVEOS_EVAL_IMAGE_REPLAY_ROOT;
if (imageReplayRoot !== undefined) {
  if (
    !path.isAbsolute(imageReplayRoot) ||
    !path.basename(imageReplayRoot).startsWith('narrativeos-agent-eval-')
  )
    throw new Error('Image replay requires an isolated evaluation root.');
  const checkpoint = JSON.parse(
    await readFile(path.join(imageReplayRoot, 'image-workflows.json'), 'utf8'),
  );
  imageReplayProjectId = checkpoint.projectId;
  await cp(path.join(imageReplayRoot, 'workspace'), path.join(root, 'workspace'), {
    recursive: true,
  });
}
const resourceRoot = path.join(root, 'resources/dsh');
await cp(path.join(projectRoot, 'resources/dsh'), resourceRoot, {
  recursive: true,
  filter: (source) => path.basename(source) !== 'bin',
});
if (!consumerResumeRoot)
  await symlink(path.join(projectRoot, 'resources/dsh/bin'), path.join(resourceRoot, 'bin'), 'dir');
const configPath = path.join(root, 'evaluation.json');
await writeFile(
  configPath,
  JSON.stringify({
    credentialRoot: sourceRoot,
    structuredReplayFile: process.env.NARRATIVEOS_EVAL_STRUCTURED_REPLAY_FILE,
    configuration: {
      profiles: [profile],
      selection: { providerId: profile.id, modelId, reasoningEffort },
    },
    cases: (
      process.env.NARRATIVEOS_EVAL_CASES ?? 'inspect,advice,settings-update,character-add'
    ).split(','),
    label: process.env.NARRATIVEOS_EVAL_LABEL ?? 'working-tree',
    budget,
    factReasoningEffort,
    intentCases: process.env.NARRATIVEOS_EVAL_INTENT_CASES?.split(',').map((name) => name.trim()),
    factualControls: process.env.NARRATIVEOS_EVAL_FACT_CONTROLS?.split(',').map((name) =>
      name.trim(),
    ),
    fixture: process.env.NARRATIVEOS_EVAL_FIXTURE ?? 'clock',
    repetitions: Number(process.env.NARRATIVEOS_EVAL_REPETITIONS ?? '1'),
    reviewReport: process.env.NARRATIVEOS_EVAL_REVIEW_REPORT,
    expectedReview: process.env.NARRATIVEOS_EVAL_EXPECT_REVIEW ?? 'accept',
    expectedConstraintConflicts: (process.env.NARRATIVEOS_EVAL_EXPECT_CONSTRAINT_CONFLICTS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    projectRoot,
    resourceRoot,
    imageReplayProjectId,
    textProductionProjectId,
    textProductionMessage,
    textProductionDirectorChange: process.env.NARRATIVEOS_EVAL_TEXT_DIRECTOR_CHANGE ?? 'preserve',
    textWorkflowResumeRoot,
    textWorkflowStopAfterPhase: process.env.NARRATIVEOS_EVAL_WORKFLOW_STOP_AFTER,
    consumerResumePhase: consumerResumeRoot
      ? process.env.NARRATIVEOS_EVAL_CONSUMER_RESUME_PHASE
      : undefined,
    consumerResumeMessage,
  }),
  { mode: 0o600 },
);
const buildRoot = path.join(desktopRoot, '.vite/agent-eval/build');
await mkdir(buildRoot, { recursive: true });
for (const [entry, filename] of [
  ['src/main/evaluation/main.ts', 'main.cjs'],
  ['../kernel/src/kernel.ts', 'kernel.js'],
]) {
  await build({
    configFile: false,
    root: desktopRoot,
    logLevel: 'warn',
    ssr: { noExternal: true, external: ['electron', 'better-sqlite3'] },
    build: {
      ssr: path.resolve(desktopRoot, entry),
      outDir: buildRoot,
      emptyOutDir: false,
      minify: false,
      rollupOptions: {
        external: [
          'electron',
          'better-sqlite3',
          ...builtinModules,
          ...builtinModules.map((n) => `node:${n}`),
        ],
        output: { format: 'cjs', entryFileNames: filename },
      },
    },
  });
}
console.log(`Evaluation workspace: ${root}`);
const electron = createRequire(import.meta.url)('electron');
const child = spawn(electron, [path.join(buildRoot, 'main.cjs')], {
  cwd: projectRoot,
  env: { ...process.env, NARRATIVEOS_AGENT_EVAL_CONFIG: configPath },
  stdio: 'inherit',
  detached: process.platform !== 'win32',
});
// Main-process limits start after startup. This outer deadline also covers a
// stuck Electron event loop or cancellation, and targets only this process group.
process.exitCode = await superviseEvaluationProcess(child, (budget.maxSeconds + 60) * 1000);
console.log(`Reports retained at ${path.join(root, 'report.json')}`);
try {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const report = JSON.parse(await readFile(path.join(root, 'report.json'), 'utf8'));
  if (
    report.reports.length !== config.cases.length * config.repetitions ||
    report.budget?.stopped ||
    !report.reports.every((item) => item.passed)
  ) {
    process.exitCode = 1;
    console.error('Evaluation incomplete or failed; inspect the retained report.');
  }
} catch {
  process.exitCode = 1;
  console.error('Evaluation did not produce a complete report.');
}
