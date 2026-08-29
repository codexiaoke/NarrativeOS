import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  createNarrativeGetOverviewRequest,
  createNarrativeGetWorldStateRequest,
  createProjectOpenRequest,
  narrativeGetOverviewResponseSchema,
  narrativeGetWorldStateResponseSchema,
  projectOpenResponseSchema,
  type CharacterNarrativeProfile,
  type StoryEntityVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';

const LOOPBACK_HOST = '127.0.0.1';
const MCP_PATH = '/mcp';
const CAPABILITY_LIFETIME_MILLISECONDS = 24 * 60 * 60 * 1_000;
const MAX_CHARACTER_RESULTS = 50;

interface ProjectCapability {
  readonly expiresAt: number;
  readonly projectId: string | null;
}

export interface ProjectToolBinding {
  readonly authorization: string;
  readonly expiresAt: number;
  readonly url: string;
  release(): void;
}

export interface ProjectToolBindingProvider {
  issue(projectId: string | null): ProjectToolBinding;
}

interface CharacterListItem {
  readonly aliases: readonly string[];
  readonly arcDirection: string | null;
  readonly characterId: string;
  readonly description: string;
  readonly externalGoal: string | null;
  readonly internalNeed: string | null;
  readonly name: string;
  readonly storyFunction: string | null;
}

interface CharacterListResult {
  readonly contractVersion: 1;
  readonly initialized: boolean;
  readonly items: readonly CharacterListItem[];
  readonly narrativeTitle: string | null;
  readonly projectName: string;
  readonly total: number;
  readonly truncated: boolean;
}

/**
 * Routes project-scoped DSH Query Tools to the Production Kernel.
 * The server is loopback-only and a capability fixes project scope before model arguments exist.
 */
export class NarrativeToolGateway implements ProjectToolBindingProvider {
  readonly #capabilities = new Map<string, ProjectCapability>();
  readonly #kernel: KernelClient;
  readonly #logger: Logger;
  #server: Server | undefined;
  #url: string | undefined;

  public constructor(kernel: KernelClient, logger: Logger) {
    this.#kernel = kernel;
    this.#logger = logger;
  }

  public async start(): Promise<void> {
    if (this.#server !== undefined) return;
    const server = createServer((request, response) => {
      void this.#handleRequest(request, response).catch(() => {
        if (!response.headersSent) {
          response.writeHead(500, { 'Content-Type': 'application/json' });
        }
        response.end(JSON.stringify({ error: 'TOOL_GATEWAY_FAILED' }));
      });
    });
    let rejectListening: ((reason?: unknown) => void) | undefined;
    const listening = new Promise<void>((resolve, reject) => {
      rejectListening = reject;
      server.once('error', reject);
      server.listen(0, LOOPBACK_HOST, resolve);
    });
    await listening;
    if (rejectListening !== undefined) server.off('error', rejectListening);
    const address = server.address();
    if (address === null || typeof address === 'string') {
      server.close();
      throw new Error('Narrative Tool Gateway did not receive a loopback TCP address.');
    }
    this.#server = server;
    this.#url = `http://${LOOPBACK_HOST}:${String(address.port)}${MCP_PATH}`;
    this.#logger.info('narrative-tool-gateway.started');
  }

  public issue(projectId: string | null): ProjectToolBinding {
    if (this.#url === undefined) throw new Error('Narrative Tool Gateway is not running.');
    this.#pruneExpiredCapabilities();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + CAPABILITY_LIFETIME_MILLISECONDS;
    this.#capabilities.set(token, { expiresAt, projectId });
    let released = false;
    return {
      authorization: `Bearer ${token}`,
      expiresAt,
      release: () => {
        if (released) return;
        released = true;
        this.#capabilities.delete(token);
      },
      url: this.#url,
    };
  }

  public async close(): Promise<void> {
    this.#capabilities.clear();
    const server = this.#server;
    this.#server = undefined;
    this.#url = undefined;
    if (server === undefined) return;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error === undefined) resolve();
        else reject(error);
      });
    });
    this.#logger.info('narrative-tool-gateway.stopped');
  }

  async #handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://${LOOPBACK_HOST}`);
    if (url.pathname !== MCP_PATH) {
      response.writeHead(404).end();
      return;
    }
    const capability = this.#authenticate(request.headers.authorization);
    if (capability === undefined) {
      response.writeHead(401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'INVALID_CAPABILITY' }));
      return;
    }

    const mcp = this.#createMcpServer(capability.projectId);
    const transport = new StreamableHTTPServerTransport({});
    response.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport as Transport);
    await transport.handleRequest(request, response);
  }

  #authenticate(authorization: string | undefined): ProjectCapability | undefined {
    if (authorization === undefined || !authorization.startsWith('Bearer ')) return undefined;
    const token = authorization.slice('Bearer '.length);
    const capability = this.#capabilities.get(token);
    if (capability === undefined) return undefined;
    if (capability.expiresAt <= Date.now()) {
      this.#capabilities.delete(token);
      return undefined;
    }
    return capability;
  }

  #createMcpServer(projectId: string | null): McpServer {
    const server = new McpServer(
      { name: 'narrativeos-kernel-tools', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );
    server.registerTool(
      'narrative.list_characters',
      {
        description:
          '读取当前 NarrativeOS 项目的正式人物列表。用户询问当前项目的人物、角色或角色设定时必须先调用此工具；不要根据聊天记录猜测。',
        inputSchema: {},
      },
      async () => {
        try {
          const result = await this.#listCharacters(projectId);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
            structuredContent: { ...result },
          };
        } catch (error) {
          const failure = toToolFailure(error);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(failure) }],
            isError: true,
          };
        }
      },
    );
    return server;
  }

  async #listCharacters(projectId: string | null): Promise<CharacterListResult> {
    if (projectId === null) {
      throw new ToolGatewayError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const projectResponse = projectOpenResponseSchema.parse(
      await this.#kernel.request(createProjectOpenRequest(randomUUID(), projectId)),
    );
    if (!projectResponse.ok) {
      throw new ToolGatewayError(projectResponse.error.code, projectResponse.error.message);
    }
    if (projectResponse.result.deliveryClassification.privacy === 'local-only') {
      throw new ToolGatewayError(
        'PROJECT_DATA_CLOUD_RESTRICTED',
        '当前项目是仅本地模式，不能把人物内容发送给云端模型。',
      );
    }

    const overviewResponse = narrativeGetOverviewResponseSchema.parse(
      await this.#kernel.request(createNarrativeGetOverviewRequest(randomUUID(), projectId)),
    );
    if (!overviewResponse.ok) {
      throw new ToolGatewayError(overviewResponse.error.code, overviewResponse.error.message);
    }
    const overview = overviewResponse.result;
    if (overview === null) {
      return {
        contractVersion: 1,
        initialized: false,
        items: [],
        narrativeTitle: null,
        projectName: projectResponse.result.name,
        total: 0,
        truncated: false,
      };
    }

    const baseline = overview.currentStoryBaseline;
    const worldResponse = narrativeGetWorldStateResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetWorldStateRequest(randomUUID(), {
          branchId: baseline.mainBranchId,
          canonScopeId: overview.targetCanon.canonScopeId,
          entityIds: [],
          projectId,
          realityFrameId: baseline.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: baseline.storyBaselineId,
          worldOrdinal: 0,
        }),
      ),
    );
    if (!worldResponse.ok) {
      throw new ToolGatewayError(worldResponse.error.code, worldResponse.error.message);
    }
    const characters = worldResponse.result.entities
      .filter((entity) => entity.entityTypeId === 'nos.core.character')
      .toSorted(compareCharacters);
    return {
      contractVersion: 1,
      initialized: true,
      items: characters.slice(0, MAX_CHARACTER_RESULTS).map(toCharacterListItem),
      narrativeTitle: overview.currentStoryDesign.title,
      projectName: projectResponse.result.name,
      total: characters.length,
      truncated: characters.length > MAX_CHARACTER_RESULTS,
    };
  }

  #pruneExpiredCapabilities(): void {
    const now = Date.now();
    for (const [token, capability] of this.#capabilities) {
      if (capability.expiresAt <= now) this.#capabilities.delete(token);
    }
  }
}

class ToolGatewayError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ToolGatewayError';
  }
}

function compareCharacters(left: StoryEntityVersion, right: StoryEntityVersion): number {
  const byName = left.displayName.localeCompare(right.displayName, 'zh-CN');
  return byName === 0 ? left.storyEntityId.localeCompare(right.storyEntityId) : byName;
}

function toCharacterListItem(entity: StoryEntityVersion): CharacterListItem {
  const profile = characterProfile(entity);
  return {
    aliases: entity.aliases,
    arcDirection: profile?.arcDirection ?? null,
    characterId: entity.storyEntityId,
    description: entity.description,
    externalGoal: profile?.externalGoal ?? null,
    internalNeed: profile?.internalNeed ?? null,
    name: entity.displayName,
    storyFunction: profile?.storyFunction ?? null,
  };
}

function characterProfile(entity: StoryEntityVersion): CharacterNarrativeProfile | null {
  return entity.narrativeProfile?.profileKind === 'character' ? entity.narrativeProfile : null;
}

function toToolFailure(error: unknown): {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
} {
  if (error instanceof ToolGatewayError) {
    return { code: error.code, message: error.message, retryable: false };
  }
  return {
    code: 'TOOL_GATEWAY_FAILED',
    message: '读取项目人物失败，请稍后重试。',
    retryable: true,
  };
}
