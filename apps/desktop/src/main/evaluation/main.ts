import { evaluateCharacterImg2img } from './character-img2img';
import { evaluateCharacterImages } from './character-images';
import { evaluateImageLifecycle } from './image-lifecycle';
import { evaluateImageFollowup } from './image-followup';
import { evaluateImageWorkflows } from './image-workflows';
import { ComfyUiConnector } from '../comfyui-connector';
import { ComfyApiProxyManager } from '../comfy-api-proxy-manager';
import { ComfyUiMediaGenerationExecutor } from '../media-generation-executor';
import { validateComfyUiWorkflow } from '../workflow-validation';
import { app, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  createAiProviderGetTextModelSettingsRequest,
  createAiProviderSetTextModelSettingsRequest,
  createCreativeDocumentGetSeriesContextRequest,
  createCreativeDocumentWriteStoryRequest,
  createCreativeDocumentWriteCharactersRequest,
  createCreativeDocumentWriteStorylineRequest,
  createProjectCreateRequest,
  createProjectGetSettingsRequest,
  textModelConfigurationSchema,
  aiReasoningEffortSchema,
  seriesCreativeDocumentContextSchema,
  storyDocumentWriteContentSchema,
  type TextModelSettings,
} from '@narrativeos/contracts';
import { createConsoleLogger } from '@narrativeos/diagnostics';
import { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { FileCredentialBroker } from '../credential-broker';
import { createElectronSecretEncryption } from '../electron-secret-encryption';
import { startKernel } from '../kernel-runtime';
import { LocalWebService } from '../local-web-service';
import { NarrativeToolGateway } from '../narrative-tool-gateway';
import { storyContent, characterContent, storylineContent } from './fixtures';
import { reviewScreenplay } from '../screenplay-editorial-review';
import { evaluateIntentMatrix } from './intent-matrix';
import { evaluateProjectCreation } from './project-creation';
import { evaluateProseControl } from './prose-control';
import { evaluateStructuredReplay } from './structured-replay';
import { reviewCreationCandidate, STORY_GROUNDING_REVIEW } from '../internal-creation-review';
import { SeededOutputReplay } from './seeded-output-replay';
import { evaluateEditorialControls } from './editorial-controls';
import { evaluateFactualFocus, expectedConstraintConflictsDetected } from './factual-focus';
import { withFactReasoning } from './fact-reasoning-runtime';
import { EvaluationProviderAvailability } from './provider-availability';
import { EvaluationBudget } from './budget';
import { evaluateTextProduction } from './text-production';
import { evaluateTextWorkflow } from './text-workflow';
import { evaluateCoCreation } from './co-creation';
import { evaluateConsumerWorkflow } from './consumer-workflow';
import { InternalCreationTaskService } from '../internal-creation-task';
import { ProjectInternalWritingService } from '../project-internal-writing-service';
import { createProjectInternalProductionDesignService } from '../project-internal-production-design-service';
import { executeStructuredTextTask } from '../screenplay-review-runtime';
import { evaluationBudgetSchema } from './budget-limits';
import { savedEpisodeQualityAccepted } from './saved-quality';
import { parseScreenplayEvaluationContext } from './replay-context';
import {
  realisticStoryContent,
  realisticCharacterContent,
  realisticStorylineContent,
} from './realistic-fixture';

const configSchema = z.object({
  structuredReplayFile: z.string().refine(path.isAbsolute).optional(),
  consumerResumePhase: z.string().min(1).optional(),
  consumerResumeMessage: z.string().trim().min(1).max(8_000).optional(),
  imageReplayProjectId: z.uuid().optional(),
  credentialRoot: z.string(),
  configuration: textModelConfigurationSchema,
  projectRoot: z.string(),
  resourceRoot: z.string(),
  label: z.string(),
  textProductionProjectId: z.uuid().optional(),
  textProductionMessage: z.string().min(1).max(8_000).optional(),
  textProductionDirectorChange: z.enum(['preserve', 'revise']).default('preserve'),
  textWorkflowResumeRoot: z.string().refine(path.isAbsolute).optional(),
  textWorkflowStopAfterPhase: z.string().min(1).optional(),
  budget: evaluationBudgetSchema.prefault({}),
  factReasoningEffort: aiReasoningEffortSchema.optional(),
  factualControls: z.array(z.string().min(1)).min(1).optional(),
  intentCases: z.array(z.string().min(1)).min(1).optional(),
  fixture: z.enum(['clock', 'realistic', 'tide']).default('clock'),
  cases: z.array(
    z.enum([
      'inspect',
      'structured-replay',
      'creation-review-replay',
      'advice',
      'settings-update',
      'character-add',
      'writing',
      'intent-matrix',
      'conversation',
      'project-creation',
      'editorial',
      'prose-control',
      'editorial-controls',
      'factual-focus',
      'text-production',
      'text-workflow',
      'co-creation',
      'consumer-workflow',
      'image-workflows',
      'image-followup',
      'character-images',
      'character-img2img',
      'image-lifecycle',
    ]),
  ),
  repetitions: z.number().int().min(1).max(20),
  reviewReport: z.string().refine(path.isAbsolute).optional(),
  expectedReview: z.enum(['accept', 'reject']).default('accept'),
  expectedConstraintConflicts: z.array(z.string().min(1)).default([]),
});
const configFile = process.env.NARRATIVEOS_AGENT_EVAL_CONFIG;
if (!configFile || !path.isAbsolute(configFile))
  throw new Error('An isolated evaluation config is required.');
const root = path.dirname(configFile);
if (!path.basename(root).startsWith('narrativeos-agent-eval-'))
  throw new Error('Invalid evaluation root.');
// Match the desktop product identity used by Electron safeStorage on macOS.
app.setName('NarrativeOS');
app.setPath('userData', path.join(root, '.electron'));
const logger = createConsoleLogger('agent-evaluation');

void app
  .whenReady()
  .then(run)
  .catch((error) => {
    console.error(
      'Evaluation bootstrap failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );
    app.exit(1);
  });

async function run() {
  const config = configSchema.parse(JSON.parse(await readFile(configFile!, 'utf8')));
  if (config.fixture === 'realistic' && config.cases.some((name) => name !== 'writing'))
    throw new Error('The realistic fixture currently supports the writing case only.');
  if (config.fixture === 'tide' && config.cases.some((name) => name !== 'text-production'))
    throw new Error('The tide fixture supports text-production replay only.');
  if (!path.isAbsolute(config.credentialRoot) || !path.isAbsolute(config.projectRoot))
    throw new Error('Evaluation roots must be absolute.');
  const kernel = startKernel(logger, path.join(root, 'workspace'));
  const broker = new FileCredentialBroker(config.credentialRoot, createElectronSecretEncryption());
  const imageProxy = new ComfyApiProxyManager(path.join(root, 'comfy-api-proxy'), logger);
  const imageConnector = new ComfyUiConnector();
  const imageExecutor = new ComfyUiMediaGenerationExecutor({
    connector: imageConnector,
    credentialBroker: broker,
    kernelClient: kernel.client,
    logger,
    proxyManager: imageProxy,
    temporaryRoot: path.join(root, 'image-tmp'),
  });
  const imageDependencies = {
    connector: imageConnector,
    credentialBroker: broker,
    proxyManager: imageProxy,
    jobExecutor: imageExecutor,
  };
  const invoke = async (
    request: Parameters<typeof kernel.client.request>[0],
  ): Promise<Record<string, unknown>> => {
    const response = (await kernel.client.request(request)) as {
      ok: boolean;
      result: Record<string, unknown>;
      error?: { code: string };
    };
    if (!response.ok) throw new Error(`Evaluation kernel: ${response.error?.code}`);
    return response.result;
  };
  let runtime: DshRuntimeAdapter | undefined;
  let creationRuntime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'> | undefined;
  let reviewRuntime: ReturnType<typeof withFactReasoning> | undefined;
  let gateway: NarrativeToolGateway | undefined;
  let web: LocalWebService | undefined;
  const reports: Record<string, unknown>[] = [];
  const providerAvailability = new EvaluationProviderAvailability();
  const budget = new EvaluationBudget(config.budget);
  const interrupt = () => budget.stop('interrupted');
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  let currentCase: { name: string; repeat: number } | undefined;
  const reportPath = path.join(root, 'report.json');
  let eventWrites = Promise.resolve();
  const save = () =>
    writeFile(
      reportPath,
      JSON.stringify(
        {
          label: config.label,
          fixture: config.fixture,
          model: config.configuration.selection,
          modelConfiguration: {
            protocol: config.configuration.profiles[0]?.protocol,
            definition: config.configuration.profiles[0]?.models.find(
              (model) => model.id === config.configuration.selection.modelId,
            ),
          },
          factReasoningEffort: config.factReasoningEffort,
          factualControls: config.factualControls,
          providerUnavailable: providerAvailability.failure,
          budget: budget.snapshot(),
          ...(budget.stopped ? { interruptedCase: currentCase } : {}),
          reports,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  try {
    const initial = await invoke(createAiProviderGetTextModelSettingsRequest(randomUUID()));
    const settings = (await invoke(
      createAiProviderSetTextModelSettingsRequest(randomUUID(), {
        configuration: config.configuration,
        expectedRevision: Number(initial.revision),
        idempotencyKey: randomUUID(),
      }),
    )) as TextModelSettings;
    const modelProvider = { get: async () => settings };
    const resourceRoot = config.resourceRoot;
    web = new LocalWebService({
      resourceRoot: path.join(config.projectRoot, 'resources/search'),
      stateRoot: path.join(root, 'web-access'),
      logger,
      resolveSystemProxy: (url) => session.defaultSession.resolveProxy(url),
    });
    await web.start();
    const internalCreation = new InternalCreationTaskService({
      root: path.join(root, 'internal-creation-tasks'),
      modelConfigurationKey: async (task) =>
        JSON.stringify({
          revision: settings.revision,
          profile: settings.profiles.find((p) => p.id === task.selection.provider),
        }),
      generate: async (request, task) => {
        if (!creationRuntime) throw new Error('Evaluation runtime not ready.');
        if (['co-creation', 'consumer-workflow'].includes(currentCase?.name ?? ''))
          await appendFile(
            path.join(root, 'co-creation-inputs.jsonl'),
            JSON.stringify({
              parentTaskId: task.parentTaskId,
              tool: request.outputTool.name,
              source: JSON.parse(request.userPrompt),
            }) + '\n',
            { mode: 0o600 },
          );
        return executeStructuredTextTask(
          creationRuntime,
          {
            ...settings,
            selection: {
              providerId: task.selection.provider,
              modelId: task.selection.modelId,
              reasoningEffort: task.selection.reasoningEffort,
            },
          },
          { ...request, maxModelSteps: 4 },
          task.signal,
        );
      },
    });
    gateway = new NarrativeToolGateway(kernel.client, logger, modelProvider, {
      internalProductionDesign: createProjectInternalProductionDesignService(
        kernel.client,
        internalCreation,
      ),
      internalWriting: new ProjectInternalWritingService(kernel.client, internalCreation),
      mediaGenerationExecutor: imageExecutor,
      validateWorkflow: (input) => validateComfyUiWorkflow(kernel.client, input, imageDependencies),
      reviewScreenplay: async ({ context, request, episodeNumber, selection, signal }) => {
        if (!reviewRuntime) throw new Error('Evaluation runtime not ready.');
        return reviewScreenplay(
          reviewRuntime,
          {
            ...settings,
            selection: {
              providerId: selection.provider,
              modelId: selection.modelId,
              reasoningEffort: selection.reasoningEffort,
            },
          },
          request,
          context,
          { episodeNumber, signal },
        );
      },
    });
    await gateway.start();
    const replayTools = new SeededOutputReplay(gateway);
    runtime = new DshRuntimeAdapter({
      onModelStepStarted: () => budget.observeModelStep(),
      onAgentRuntimeFailure: (failure) => {
        providerAvailability.observe(failure.message, {
          runId: failure.runId,
          phase: failure.phase,
        });
        console.error('[runtime]', failure.phase, failure.message);
      },
      credentialResolver: broker,
      dataRoot: path.join(root, 'dsh/sessions'),
      modelConfigurationProvider: modelProvider,
      resourceRoot,
      sourceRoot: path.join(config.projectRoot, 'third_party/deepseek-harness'),
      toolBindingProvider: replayTools,
      workspaceRoot: path.join(root, 'workspace'),
      webAccess: web.binding,
    });
    const activeRuntime = providerAvailability.wrap(budget.wrap(runtime));
    creationRuntime = activeRuntime;
    reviewRuntime = withFactReasoning(activeRuntime, config.factReasoningEffort);
    kernel.setAgentRuntimeHandler((request) => activeRuntime.handleAgentRuntimeRequest(request));
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => {
      events.push(event);
      if (event.type === 'tool.started') budget.observeToolCall();
      if (event.type === 'run.failed')
        providerAvailability.observe(event.message, { runId: event.runId, phase: 'visible-run' });
      if (
        event.type === 'reasoning.delta' ||
        event.type === 'message.delta' ||
        event.type === 'message.updated'
      )
        return;
      eventWrites = eventWrites.then(() =>
        appendFile(path.join(root, 'events.jsonl'), `${JSON.stringify(event)}\n`, { mode: 0o600 }),
      );
      if (event.type === 'tool.started') console.log(`[tool] ${event.toolName}`);
      if (event.type === 'tool.completed' && event.failed) console.log('[tool] failed');
    });
    for (let repeat = 0; repeat < config.repetitions; repeat++) {
      for (const name of config.cases) {
        const started = Date.now();
        if (providerAvailability.failure || budget.stopped) {
          reports.push({
            name,
            repeat: repeat + 1,
            passed: false,
            skipped: budget.stopped ? 'evaluation_budget_stopped' : 'provider_credit_unavailable',
            started: false,
          });
          await save();
          continue;
        }
        currentCase = { name, repeat: repeat + 1 };
        console.log(`[case] ${name} ${repeat + 1}`);
        if (name === 'creation-review-replay') {
          if (!config.structuredReplayFile) throw new Error('Creation review input required.');
          const input = JSON.parse(await readFile(config.structuredReplayFile, 'utf8'));
          try {
            const result = await reviewCreationCandidate({
              candidate: storyDocumentWriteContentSchema.parse(input.candidate),
              source: input.source,
              schema: storyDocumentWriteContentSchema,
              policy: STORY_GROUNDING_REVIEW,
              generate: (request) =>
                executeStructuredTextTask(
                  activeRuntime,
                  settings,
                  { ...request, maxModelSteps: 4 },
                  AbortSignal.timeout(180_000),
                ),
              record: (stage, value) =>
                writeFile(
                  path.join(root, `review-replay-${repeat}-${stage}.json`),
                  JSON.stringify(value, null, 2),
                  { mode: 0o600 },
                ),
            });
            reports.push({
              name,
              repeat: repeat + 1,
              elapsedMs: Date.now() - started,
              passed: result.quality.accepted,
              quality: result.quality,
              formalProjectWrites: false,
            });
          } catch (error) {
            reports.push({
              name,
              repeat: repeat + 1,
              elapsedMs: Date.now() - started,
              passed: false,
              error: error instanceof Error ? error.message : String(error),
              formalProjectWrites: false,
            });
          }
          await save();
          continue;
        }
        if (name === 'consumer-workflow') {
          const result = await evaluateConsumerWorkflow({
            resumePhase: config.consumerResumePhase,
            resumeMessage: config.consumerResumeMessage,
            runtime: activeRuntime,
            events,
            kernel: kernel.client,
            evidenceRoot: root,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (name === 'structured-replay') {
          if (!config.structuredReplayFile) throw new Error('Structured replay input required.');
          const input = JSON.parse(await readFile(config.structuredReplayFile, 'utf8'));
          const result = await evaluateStructuredReplay(
            activeRuntime,
            settings,
            input,
            replayTools,
          );
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (name === 'image-lifecycle') {
          if (!config.imageReplayProjectId) throw new Error('Image replay project required.');
          const result = await evaluateImageLifecycle({
            kernel: kernel.client,
            projectId: config.imageReplayProjectId,
            dependencies: imageDependencies,
            logger,
            evidenceRoot: root,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (
          name === 'image-followup' ||
          name === 'character-images' ||
          name === 'character-img2img'
        ) {
          if (!config.imageReplayProjectId) throw new Error('Image replay project required.');
          const evaluate =
            name === 'character-img2img'
              ? evaluateCharacterImg2img
              : name === 'character-images'
                ? evaluateCharacterImages
                : evaluateImageFollowup;
          const result = await evaluate({
            kernel: kernel.client,
            executor: imageExecutor,
            projectId: config.imageReplayProjectId,
            evidenceRoot: root,
            runtime: activeRuntime,
            events,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (name === 'image-workflows') {
          const endpoint = process.env.NARRATIVEOS_EVAL_COMFY_ENDPOINT;
          const referenceRoot = process.env.NARRATIVEOS_EVAL_IMAGE_REFERENCE_ROOT;
          if (!endpoint || !referenceRoot)
            throw new Error(
              'Explicit local Comfy endpoint and image fixture directory are required.',
            );
          const result = await evaluateImageWorkflows({
            kernel: kernel.client,
            dependencies: imageDependencies,
            projectRoot: config.projectRoot,
            evidenceRoot: root,
            referenceRoot,
            endpoint,
            runtime: activeRuntime,
            events,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (name === 'co-creation') {
          const result = await evaluateCoCreation({
            runtime: {
              ...activeRuntime,
              answerQuestion: (...args) => runtime!.answerQuestion(...args),
            },
            events,
            kernel: kernel.client,
            evidenceRoot: root,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await eventWrites;
          await save();
          console.log(
            `[result] ${name}: ${result.passed ? 'PASS' : 'FAIL'} ${JSON.stringify(result.checks)}`,
          );
          continue;
        }
        if (name === 'text-workflow') {
          const result = await evaluateTextWorkflow({
            runtime: activeRuntime,
            events,
            kernel: kernel.client,
            evidenceRoot: root,
            resumeRoot: config.textWorkflowResumeRoot,
            stopAfterPhase: config.textWorkflowStopAfterPhase,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await eventWrites;
          await save();
          console.log(
            `[result] ${name}: ${result.passed ? 'PASS' : 'FAIL'} ${JSON.stringify(result.checks)}`,
          );
          continue;
        }
        if (name === 'text-production') {
          const result = await evaluateTextProduction({
            replayProjectId: config.textProductionProjectId,
            creationMessage: config.textProductionMessage,
            directorChange: config.textProductionDirectorChange,
            runtime: activeRuntime,
            events,
            kernel: kernel.client,
            settings,
            projectRoot: config.projectRoot,
            evidenceRoot: root,
            assertAvailable: () => budget.assertAvailable(),
          });
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await eventWrites;
          await save();
          console.log(
            `[result] ${name}: ${result.passed ? 'PASS' : 'FAIL'} ${JSON.stringify(result.checks)}`,
          );
          continue;
        }
        if (name === 'factual-focus') {
          const source = JSON.parse(
            await readFile(
              path.join(
                config.projectRoot,
                'docs/evaluations/2026-09-06/samples/ferry-first-draft.json',
              ),
              'utf8',
            ),
          );
          const result = await evaluateFactualFocus(
            reviewRuntime,
            settings,
            parseScreenplayEvaluationContext(source.reports[0].after),
            config.factualControls,
          );
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          console.log(`[result] ${name}: ${result.passed ? 'PASS' : 'FAIL'}`);
          continue;
        }
        if (name === 'editorial-controls') {
          const source = JSON.parse(
            await readFile(
              path.join(
                config.projectRoot,
                'docs/evaluations/2026-09-06/samples/clock-previously-accepted.json',
              ),
              'utf8',
            ),
          );
          const result = await evaluateEditorialControls(
            reviewRuntime,
            settings,
            parseScreenplayEvaluationContext(source.reports[0].after),
          );
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...result });
          await save();
          continue;
        }
        if (name === 'prose-control') {
          let result: Awaited<ReturnType<typeof evaluateProseControl>> | undefined;
          let failure: string | undefined;
          try {
            result = await evaluateProseControl(activeRuntime, settings);
          } catch (error) {
            failure = error instanceof Error ? error.message : 'Prose control failed.';
          }
          const checks = { completed: result !== undefined };
          reports.push({
            name,
            repeat: repeat + 1,
            elapsedMs: Date.now() - started,
            ...result,
            ...(failure ? { failure } : {}),
            checks,
            // This only measures delivery of the control text. A separate read
            // assesses quality; completion is not a literary acceptance score.
            qualityAssessed: false,
            passed: checks.completed,
          });
          await save();
          console.log(`[result] ${name}: ${checks.completed ? 'TEXT RETURNED' : 'FAIL'}`);
          continue;
        }
        if (name === 'editorial') {
          let editorial: Awaited<ReturnType<typeof reviewScreenplay>> | undefined;
          let failure: string | undefined;
          let versions: { episodeNumber: number; versionNumber: number; versionId: string }[] = [];
          try {
            if (!config.reviewReport)
              throw new Error('NARRATIVEOS_EVAL_REVIEW_REPORT is required for editorial replay.');
            const source = z
              .object({
                reports: z.array(
                  z.object({
                    name: z.string(),
                    prompt: z.string().optional(),
                    after: z.unknown().optional(),
                  }),
                ),
              })
              .parse(JSON.parse(await readFile(config.reviewReport, 'utf8')));
            const writing = source.reports.findLast(
              (item) =>
                item.name === 'writing' && item.after !== undefined && item.prompt !== undefined,
            );
            if (!writing?.prompt)
              throw new Error('The source report contains no saved writing case.');
            const context = parseScreenplayEvaluationContext(writing.after);
            if (!context.screenplays.length)
              throw new Error('The source case contains no saved screenplay.');
            versions = context.screenplays.map(({ current }) => ({
              episodeNumber: current.content.episodeNumber,
              versionNumber: current.versionNumber,
              versionId: current.versionId,
            }));
            // Expectation and former scores stay outside the reviewer context.
            editorial = await reviewScreenplay(reviewRuntime, settings, writing.prompt, context);
          } catch (error) {
            failure = error instanceof Error ? error.message : String(error);
          }
          const checks = {
            completed: editorial !== undefined && failure === undefined,
            matchesExpectation: editorial?.accepted === (config.expectedReview === 'accept'),
            expectedFactsDetected: expectedConstraintConflictsDetected(
              config.expectedConstraintConflicts,
              editorial?.constraintResults,
            ),
          };
          const passed = Object.values(checks).every(Boolean);
          reports.push({
            name,
            repeat: repeat + 1,
            elapsedMs: Date.now() - started,
            sourceReport: config.reviewReport,
            expectedReview: config.expectedReview,
            expectedConstraintConflicts: config.expectedConstraintConflicts,
            versions,
            editorial,
            failure,
            checks,
            passed,
          });
          await save();
          console.log(`[result] ${name}: ${passed ? 'PASS' : 'FAIL'} ${JSON.stringify(checks)}`);
          continue;
        }
        if (name === 'intent-matrix') {
          const matrix = await evaluateIntentMatrix(activeRuntime, settings, config.intentCases);
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...matrix });
          await save();
          console.log(`[result] ${name}: ${matrix.passed ? 'PASS' : 'FAIL'}`);
          continue;
        }
        if (name === 'project-creation') {
          const creation = await evaluateProjectCreation(activeRuntime, events, (projectId) =>
            invoke(createProjectGetSettingsRequest(randomUUID(), projectId)),
          );
          reports.push({ name, repeat: repeat + 1, elapsedMs: Date.now() - started, ...creation });
          await save();
          console.log(
            `[result] ${name}: ${creation.passed ? 'PASS' : 'FAIL'} ${JSON.stringify(creation.checks)}`,
          );
          continue;
        }
        const project = await invoke(
          createProjectCreateRequest(randomUUID(), {
            name: `Agent evaluation ${name} ${repeat + 1}`,
            creationSource: 'blank',
            idempotencyKey: randomUUID(),
            deliveryClassification: {
              aspectRatio: '16:9',
              contentFormTermId: 'nos.delivery.form.short_drama',
              language: 'zh-CN',
              primaryPlatform: 'undecided',
              privacy: 'cloud-allowed',
              quality: 'premium',
              rights: 'original',
              structure: { kind: 'single', targetDurationSeconds: 600 },
            },
          }),
        );
        const projectId = String(project.projectId);
        const provenance = {
          changeSummary: 'Synthetic evaluation fixture',
          modelId: settings.selection.modelId,
          projectId,
          providerId: settings.selection.providerId,
          skillVersion: '1',
        };
        await invoke(
          createCreativeDocumentWriteStoryRequest(randomUUID(), {
            ...provenance,
            content: config.fixture === 'realistic' ? realisticStoryContent() : storyContent(),
            expectedCurrentVersionId: null,
            idempotencyKey: randomUUID(),
            skillName: 'original-series-development',
          }),
        );
        await invoke(
          createCreativeDocumentWriteCharactersRequest(randomUUID(), {
            ...provenance,
            content:
              config.fixture === 'realistic' ? realisticCharacterContent() : characterContent(),
            expectedCharacterVersionId: null,
            expectedRelationshipVersionId: null,
            idempotencyKey: randomUUID(),
            skillName: 'original-series-development',
          }),
        );
        await invoke(
          createCreativeDocumentWriteStorylineRequest(randomUUID(), {
            ...provenance,
            content:
              config.fixture === 'realistic' ? realisticStorylineContent() : storylineContent(),
            episodeNumbers: [1],
            expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
            mode: 'replace_all',
            idempotencyKey: randomUUID(),
            skillName: 'episode-storyline',
          }),
        );
        const snapshot = async () =>
          seriesCreativeDocumentContextSchema.parse(
            await invoke(
              createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId }),
            ),
          );
        const before = await snapshot();
        const sessionId = activeRuntime.startSession(`eval-${randomUUID()}`, projectId);
        const prompt = {
          inspect: '请阅读当前故事，简要告诉我讲了什么、有哪些人物、最终结局是什么。',
          advice: '网络调研一下我们故事的世界观和设计是否合理，如果不合理怎么修改呢？',
          'settings-update':
            '把当前项目名称改成《一分钟之后》，作品改成一部8分钟的微短剧，其他资料和故事都保留。',
          'character-add':
            '给故事加一个叫陈姨的配角，她是修表铺隔壁的早餐店老板娘，代表受到失时影响的普通人。保留现有人物和故事，不要增加第二主角。请直接完成。',
          conversation:
            '给故事加一个叫陈姨的配角，她是修表铺隔壁的早餐店老板娘。保留现有人物和故事，请直接完成。',
          writing:
            '按照当前故事写出一部完整的10分钟微短剧剧本。需要有完整结局和人物选择，不是下一集预告。请自主完成必要的创作与检查，保存剧本。',
        }[name];
        let failure: string | undefined;
        let runId: string | undefined;
        const runIds: string[] = [];
        const turnSnapshots: Awaited<ReturnType<typeof snapshot>>[] = [];
        const messages =
          name === 'conversation'
            ? [
                prompt,
                '刚才那个配角，名字换成陈婶，其他全部保留。',
                '如果让她当主角会更好吗？先讨论，不要修改。',
              ]
            : [prompt];
        try {
          for (const message of messages) {
            runId = (await activeRuntime.sendMessage(sessionId, message)).runId;
            runIds.push(runId);
            const deadline = Date.now() + (name === 'writing' ? 45 : 10) * 60_000;
            while (
              !events.some(
                (e) =>
                  'runId' in e &&
                  e.runId === runId &&
                  ['run.completed', 'run.failed', 'run.cancelled'].includes(e.type),
              )
            ) {
              if (Date.now() > deadline) {
                await activeRuntime.cancel(sessionId);
                throw new Error('Evaluation task timeout');
              }
              await delay(100);
            }
            turnSnapshots.push(await snapshot());
            const failed = events.find(
              (event) => event.type === 'run.failed' && event.runId === runId,
            );
            if (failed?.type === 'run.failed') throw new Error(failed.message);
            if (events.some((event) => event.type === 'run.cancelled' && event.runId === runId))
              throw new Error('Evaluation task cancelled');
          }
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        const after = await snapshot();
        const caseEvents = events.filter((e) => 'runId' in e && runIds.includes(e.runId));
        const completed =
          runIds.length === messages.length &&
          runIds.every((id) =>
            caseEvents.some((e) => e.type === 'run.completed' && e.runId === id),
          );
        const documentHeads = (context: typeof before) =>
          [
            context.story,
            context.characters,
            context.characterRelationships,
            context.characterVisual,
            ...context.storylines,
            ...context.screenplays,
          ]
            .filter(Boolean)
            .map((document) => document!.current.versionId)
            .sort();
        const unchanged =
          JSON.stringify(documentHeads(before)) === JSON.stringify(documentHeads(after));
        const projectSettings = await invoke(
          createProjectGetSettingsRequest(randomUUID(), projectId),
        );
        const finalText = caseEvents
          .filter((e) => e.type === 'message.completed')
          .map((e) => ('text' in e ? e.text : ''))
          .join('\n');
        const checks: Record<string, boolean> = {
          completed,
          finalAnswer: finalText.trim().length > 0,
        };
        if (name === 'advice' || name === 'inspect') checks.documentsUnchanged = unchanged;
        if (name === 'settings-update') {
          const saved = projectSettings as {
            project?: {
              name?: string;
              deliveryClassification?: {
                structure?: { kind?: string; targetDurationSeconds?: number };
              };
            };
          };
          checks.nameUpdated = saved.project?.name?.replace(/^《|》$/gu, '') === '一分钟之后';
          checks.durationUpdated =
            saved.project?.deliveryClassification?.structure?.kind === 'single' &&
            saved.project.deliveryClassification.structure.targetDurationSeconds === 480;
          checks.documentsUnchanged = unchanged;
        }
        if (name === 'character-add' || name === 'conversation') {
          const previous = before.characters?.current.content.characters ?? [];
          const current = after.characters?.current.content.characters ?? [];
          checks.characterAdded = current.some(
            (character) => character.name === (name === 'conversation' ? '陈婶' : '陈姨'),
          );
          if (name === 'conversation') {
            checks.renamedExistingCharacter =
              turnSnapshots[0]?.characters?.current.content.characters.find(
                (c) => c.name === '陈姨',
              )?.characterKey === current.find((c) => c.name === '陈婶')?.characterKey;
            checks.followupAdviceDidNotWrite =
              turnSnapshots.length === 3 &&
              JSON.stringify(documentHeads(turnSnapshots[1]!)) ===
                JSON.stringify(documentHeads(turnSnapshots[2]!));
          }
          checks.existingCastPreserved = previous.every(
            (character) =>
              JSON.stringify(character) ===
              JSON.stringify(
                current.find((candidate) => candidate.characterKey === character.characterKey),
              ),
          );
          checks.storyPreserved =
            before.story?.current.versionId === after.story?.current.versionId;
        }
        let editorial: Awaited<ReturnType<typeof reviewScreenplay>> | undefined;
        if (name === 'writing') {
          checks.scriptSaved = after.screenplays.some(
            (script) => script.current.content.scenes.length > 0,
          );
          const quality = after.screenplayQuality.episodeReports.find(
            (item) => item.episodeNumber === 1,
          );
          checks.continuityPassed = quality?.status === 'ready';
          checks.savedQualityAccepted = savedEpisodeQualityAccepted(
            caseEvents,
            after.screenplays.find((script) => script.current.content.episodeNumber === 1)?.current,
          );
          if (checks.scriptSaved && !providerAvailability.failure && !budget.stopped) {
            console.log('[editorial] reading the saved screenplay in an independent context');
            try {
              editorial = await reviewScreenplay(reviewRuntime, settings, prompt, after);
            } catch (error) {
              failure ??= error instanceof Error ? error.message : String(error);
            }
          }
          checks.editorialAccepted = editorial?.accepted === true;
          checks.durationContentSupported = editorial?.durationSupport === 'supported';
        }
        const report = {
          name,
          repeat: repeat + 1,
          projectId,
          sessionId,
          prompt,
          messages,
          runIds,
          runId,
          elapsedMs: Date.now() - started,
          failure,
          checks,
          passed: failure === undefined && Object.values(checks).every(Boolean),
          finalText,
          editorial,
          ...(name === 'writing' && checks.scriptSaved && providerAvailability.failure
            ? { editorialIncomplete: 'provider_credit_unavailable' }
            : {}),
          before,
          after,
          projectSettings,
          tools: caseEvents.filter((e) => e.type === 'tool.started' || e.type === 'tool.completed'),
        };
        reports.push(report);
        await eventWrites;
        await save();
        console.log(
          `[result] ${name}: ${report.passed ? 'PASS' : 'FAIL'} ${JSON.stringify(checks)}`,
        );
      }
    }
  } finally {
    await budget.dispose();
    await runtime?.close();
    imageProxy.dispose();
    await gateway?.close();
    web?.close();
    kernel.stop();
    await eventWrites;
    await save();
    process.removeListener('SIGTERM', interrupt);
    process.removeListener('SIGINT', interrupt);
  }
  app.exit(
    !budget.stopped &&
      !providerAvailability.failure &&
      reports.length > 0 &&
      reports.every((r) => r.passed)
      ? 0
      : 1,
  );
}
