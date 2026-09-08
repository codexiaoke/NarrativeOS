import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { NarrativeToolGateway } from '../narrative-tool-gateway';

/** Evaluation only: seed the real output gateway before spending model tokens. */
export class SeededOutputReplay {
  #pending: { name: string; binding: ReturnType<NarrativeToolGateway['issueAgent']> } | undefined;
  constructor(private readonly gateway: NarrativeToolGateway) {}

  public issue(...args: Parameters<NarrativeToolGateway['issue']>) {
    return this.gateway.issue(...args);
  }

  public issueAgent(...args: Parameters<NarrativeToolGateway['issueAgent']>) {
    if (!this.#pending) return this.gateway.issueAgent(...args);
    if (this.#pending.name !== args[0].name) throw new Error('Seeded output tool mismatch.');
    const binding = this.#pending.binding;
    this.#pending = undefined;
    return binding;
  }

  public clear(): void {
    this.#pending?.binding.release();
    this.#pending = undefined;
  }

  public async prepare(
    tool: Parameters<NarrativeToolGateway['issueAgent']>[0],
    candidate: Record<string, unknown>,
  ) {
    this.clear();
    const binding = this.gateway.issueAgent(tool);
    const client = new Client({ name: 'seeded-output-evaluation', version: '1' });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(binding.url), {
          requestInit: { headers: { Authorization: binding.authorization } },
        }) as Transport,
      );
      const result = await client.callTool({ name: tool.name, arguments: candidate });
      const text = (result.content as { type: string; text?: string }[]).find(
        (item) => item.type === 'text',
      )?.text;
      const feedback = text ? JSON.parse(text) : undefined;
      if (!result.isError || !feedback?.repair || binding.readAgentOutput() !== undefined)
        throw new Error('Seed candidate did not produce a missing-field repair offer.');
      this.#pending = { name: tool.name, binding };
      return feedback as Record<string, unknown>;
    } catch (error) {
      binding.release();
      throw error;
    } finally {
      await client.close();
    }
  }
}
